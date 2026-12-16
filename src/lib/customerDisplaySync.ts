import { PosOrder } from '@/types';
import { desktopEmit, desktopInvoke, desktopListen, isDesktopApp } from '@/lib/desktop';

/**
 * Màn hình phụ (khách nhìn):
 *  idle  — không mở bàn nào → hình nền
 *  order — thu ngân đang mở bàn / đơn → danh sách món + tổng tiền (KHÔNG hiện QR)
 *  cash  — đang thu tiền mặt → cần trả / khách đưa / tiền thừa
 *  qr    — khách chọn chuyển khoản → mã VietQR
 *  paid  — thanh toán xong → cảm ơn (giữ vài giây rồi về hình nền)
 */
export type CustomerDisplayMode = 'idle' | 'order' | 'cash' | 'qr' | 'paid';

export interface CustomerDisplayPayload {
  mode?: CustomerDisplayMode;
  /** Tiền mặt khách đưa / tiền thừa (mode cash, paid) */
  cash?: { received: number; change: number };
  order: PosOrder | null;
  showQr: boolean;
  paymentMethod?: 'cash' | 'qr_transfer' | 'none';
  qrInfo?: {
    vietQrUrl: string;
    bankName: string;
    accountNumber: string;
    accountHolder: string;
    transferContent: string;
    amount: number;
  };
  isPaidSuccess?: boolean;
  timestamp: number;
}

const STORAGE_KEY = 'ccb_pos_customer_display_payload';
const CHANNEL_NAME = 'ccb_pos_customer_display_channel';
export const SECONDARY_DISPLAY_ENABLED_KEY = 'ccb_pos_secondary_display_enabled';

// Singleton reference to the secondary window instance
let customerDisplayWindowRef: Window | null = null;

// Get a safe BroadcastChannel instance if supported in browser
function getChannel(): BroadcastChannel | null {
  if (typeof window !== 'undefined' && 'BroadcastChannel' in window) {
    try {
      return new BroadcastChannel(CHANNEL_NAME);
    } catch (e) {
      return null;
    }
  }
  return null;
}

/**
 * Check if secondary display option is enabled for this machine
 */
export function isSecondaryDisplayEnabled(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return localStorage.getItem(SECONDARY_DISPLAY_ENABLED_KEY) === 'true';
  } catch (e) {
    return false;
  }
}

/**
 * Toggle or set secondary display option
 */
export function setSecondaryDisplayEnabled(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(SECONDARY_DISPLAY_ENABLED_KEY, enabled ? 'true' : 'false');
    window.dispatchEvent(new CustomEvent('secondary_display_toggle', { detail: { enabled } }));
  } catch (e) {}
}

/**
 * Broadcast current active order and optional QR info to customer display
 */
export function broadcastCustomerOrder(
  order: PosOrder | null,
  showQr: boolean = false,
  qrInfo?: CustomerDisplayPayload['qrInfo'],
  paymentMethod: 'cash' | 'qr_transfer' | 'none' = 'none'
) {
  if (typeof window === 'undefined') return;

  const mode: CustomerDisplayMode = !order
    ? 'idle'
    : paymentMethod === 'qr_transfer' && showQr
    ? 'qr'
    : paymentMethod === 'cash'
    ? 'cash'
    : 'order';
  const payload: CustomerDisplayPayload = {
    mode,
    order,
    showQr: mode === 'qr',
    paymentMethod,
    qrInfo,
    isPaidSuccess: false,
    timestamp: Date.now(),
  };
  if (mode === 'cash' && order) payload.cash = { received: 0, change: 0 };
  post('SYNC_ORDER', payload);
}

/** Đang thu tiền mặt: cần trả / khách đưa / tiền thừa (gọi lại mỗi khi thu ngân đổi số tiền khách đưa) */
export function broadcastCashPayment(order: PosOrder, received: number, change: number) {
  if (typeof window === 'undefined') return;
  post('SYNC_ORDER', {
    mode: 'cash',
    cash: { received: Math.max(0, received || 0), change: Math.max(0, change || 0) },
    order,
    showQr: false,
    paymentMethod: 'cash',
    isPaidSuccess: false,
    timestamp: Date.now(),
  });
}

function post(type: string, payload: CustomerDisplayPayload) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
  } catch (e) {}
  const channel = getChannel();
  if (channel) {
    try {
      channel.postMessage({ type, payload });
      channel.close();
    } catch (e) {}
  }
  // App máy POS: gửi thêm qua sự kiện của app (cửa sổ màn hình phụ là cửa sổ riêng của app)
  desktopEmit('cc-display', { type, payload });
}

/**
 * Màn hình phụ vừa mở / tải lại xin dữ liệu: phát lại ĐÚNG trạng thái gửi gần nhất (QR, tiền mặt...)
 * thay vì dựng lại hóa đơn — nếu không, mở popup Chuyển khoản sẽ bị đè thành màn hóa đơn.
 * Trả false nếu không có trạng thái đơn để phát lại.
 */
export function rebroadcastLatestCustomerDisplay(): boolean {
  if (typeof window === 'undefined') return false;
  const p = getActiveOrderFromStorage();
  if (!p || !p.order || p.mode === 'idle' || p.mode === 'paid' || p.isPaidSuccess) return false;
  post('SYNC_ORDER', { ...p, timestamp: Date.now() });
  return true;
}

/**
 * Broadcast payment success event
 */
export function broadcastPaymentSuccess(order: PosOrder) {
  if (typeof window === 'undefined') return;

  const method = order.PaymentMethod === 'qr_transfer' ? 'qr_transfer' : 'cash';
  const payload: CustomerDisplayPayload = {
    mode: 'paid',
    order,
    showQr: false,
    paymentMethod: method,
    cash: method === 'cash' && Number(order.CashReceived) > 0
      ? { received: Number(order.CashReceived) || 0, change: Number(order.CashChange) || 0 }
      : undefined,
    isPaidSuccess: true,
    timestamp: Date.now(),
  };
  post('PAYMENT_SUCCESS', payload);
}

/**
 * Broadcast order clear / reset
 */
export function broadcastClearCustomerDisplay() {
  if (typeof window === 'undefined') return;

  post('CLEAR_ORDER', {
    mode: 'idle',
    order: null,
    showQr: false,
    paymentMethod: 'none',
    isPaidSuccess: false,
    timestamp: Date.now(),
  });
}

/**
 * Broadcast request to enter fullscreen on customer display
 */
export function broadcastRequestFullscreen() {
  if (typeof window === 'undefined') return;
  const channel = getChannel();
  if (channel) {
    try {
      channel.postMessage({ type: 'REQUEST_FULLSCREEN', timestamp: Date.now() });
      channel.close();
    } catch (e) {}
  }
}

/**
 * Open or focus secondary customer display window positioned on second monitor in fullscreen
 */
export async function openCustomerDisplayWindow(orderId?: number): Promise<Window | null> {
  if (typeof window === 'undefined') return null;

  // App máy POS: app tự đặt cửa sổ khách toàn màn hình ở màn 2 (không cần quyền "quản lý cửa sổ" của trình duyệt)
  if (isDesktopApp()) {
    await desktopInvoke('display_open').catch((e) => alert(`Không mở được màn hình phụ: ${(e as Error).message}`));
    setTimeout(() => rebroadcastLatestCustomerDisplay(), 800);
    return null;
  }

  const targetUrl = orderId && orderId > 0
    ? `/customer-display?orderId=${orderId}&autoFullscreen=1`
    : `/customer-display?autoFullscreen=1`;

  // Đang mở sẵn: chỉ focus, KHÔNG tải lại trang (tải lại làm mất QR / nháy màn — dữ liệu đã đi qua BroadcastChannel)
  if (customerDisplayWindowRef && !customerDisplayWindowRef.closed) {
    try {
      customerDisplayWindowRef.focus();
      broadcastRequestFullscreen();
      return customerDisplayWindowRef;
    } catch (e) {
      // If inaccessible, will recreate below
    }
  }

  // Calculate coordinates for secondary display
  let left = window.screen.availWidth || 1920;
  let top = 0;
  let width = window.screen.availWidth || 1920;
  let height = window.screen.availHeight || 1080;

  // Window Management API (Chrome/Edge multi-screen API)
  if ('getScreenDetails' in window) {
    try {
      const screenDetails = await (window as any).getScreenDetails();
      const secondaryScreen = screenDetails.screens.find(
        (s: any) => s !== screenDetails.currentScreen
      );
      if (secondaryScreen) {
        left = secondaryScreen.availLeft;
        top = secondaryScreen.availTop;
        width = secondaryScreen.availWidth;
        height = secondaryScreen.availHeight;
      }
    } catch (err) {
      // Permission prompt was not accepted or not available, use fallback dual-screen placement
    }
  }

  const features = `left=${left},top=${top},width=${width},height=${height},menubar=no,toolbar=no,location=no,status=no,resizable=yes,scrollbars=no`;

  try {
    customerDisplayWindowRef = window.open(targetUrl, 'CustomerDisplayWindow', features);
    if (customerDisplayWindowRef) {
      customerDisplayWindowRef.focus();
    }
  } catch (err) {
    console.error('Failed to open customer display window:', err);
  }

  // Give the new window a moment to initialize then signal fullscreen
  setTimeout(() => {
    broadcastRequestFullscreen();
  }, 500);

  return customerDisplayWindowRef;
}

/**
 * Close secondary window if open
 */
export function closeCustomerDisplayWindow(): void {
  if (isDesktopApp()) {
    void desktopInvoke('display_close').catch(() => undefined);
    return;
  }
  if (customerDisplayWindowRef && !customerDisplayWindowRef.closed) {
    try {
      customerDisplayWindowRef.close();
    } catch (e) {}
    customerDisplayWindowRef = null;
  }
}

/**
 * Read latest order payload from localStorage
 */
export function getActiveOrderFromStorage(): CustomerDisplayPayload | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch (e) {
    return null;
  }
}

/**
 * Subscribe to customer display updates across tabs/windows
 */
export function subscribeCustomerDisplay(
  onUpdate: (payload: CustomerDisplayPayload) => void,
  onRequestSync?: () => void,
  onRequestFullscreen?: () => void
): () => void {
  if (typeof window === 'undefined') return () => {};

  const channel = getChannel();

  // Cùng 1 tin có thể tới qua nhiều đường (BroadcastChannel, localStorage, sự kiện app máy POS) → bỏ bản trùng theo timestamp
  let lastKey = '';
  const deliver = (type: string, payload: CustomerDisplayPayload) => {
    const key = `${payload?.mode ?? type}:${payload?.timestamp ?? ''}`;
    if (payload?.timestamp && key === lastKey) return;
    lastKey = key;
    onUpdate(payload);
  };
  const offDesktop = desktopListen<{ type: string; payload: CustomerDisplayPayload }>('cc-display', (m) => {
    if (m && (m.type === 'SYNC_ORDER' || m.type === 'PAYMENT_SUCCESS' || m.type === 'CLEAR_ORDER')) deliver(m.type, m.payload);
  });

  const handleMessage = (event: MessageEvent) => {
    if (!event.data) return;
    if (event.data.type === 'SYNC_ORDER' || event.data.type === 'PAYMENT_SUCCESS' || event.data.type === 'CLEAR_ORDER') {
      deliver(event.data.type, event.data.payload);
    } else if (event.data.type === 'REQUEST_LATEST_ORDER' && onRequestSync) {
      onRequestSync();
    } else if (event.data.type === 'REQUEST_FULLSCREEN' && onRequestFullscreen) {
      onRequestFullscreen();
    }
  };

  if (channel) {
    channel.addEventListener('message', handleMessage);
  }

  const handleStorage = (e: StorageEvent) => {
    if (e.key === STORAGE_KEY && e.newValue) {
      try {
        const payload: CustomerDisplayPayload = JSON.parse(e.newValue);
        deliver('storage', payload);
      } catch (err) {}
    }
  };

  window.addEventListener('storage', handleStorage);

  // Request latest order from any active POS window
  if (channel) {
    try {
      channel.postMessage({ type: 'REQUEST_LATEST_ORDER' });
    } catch (e) {}
  }

  return () => {
    offDesktop();
    if (channel) {
      channel.removeEventListener('message', handleMessage);
      channel.close();
    }
    window.removeEventListener('storage', handleStorage);
  };
}
