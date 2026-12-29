/**
 * Cầu nối với app máy POS chạy trên Windows ("ChumChum POS", Tauri — mã nguồn `desktop/pos/`).
 * App mở chính trang web này trong cửa sổ riêng và cho trang gọi lệnh máy thật qua `window.__TAURI__`:
 * in bill / tem thẳng ra máy (không hộp thoại), mở két, cửa sổ màn hình phụ ở màn 2, lưu dữ liệu để bán offline.
 * Chạy bằng trình duyệt thường → mọi hàm trả về "không phải app" và trang dùng cách cũ.
 */

type TauriGlobal = {
  core: { invoke: <T = unknown>(cmd: string, args?: Record<string, unknown>) => Promise<T> };
  event: {
    emit: (event: string, payload?: unknown) => Promise<void>;
    listen: <T = unknown>(event: string, cb: (e: { payload: T }) => void) => Promise<() => void>;
  };
};

function tauri(): TauriGlobal | null {
  if (typeof window === 'undefined') return null;
  const t = (window as unknown as { __TAURI__?: TauriGlobal }).__TAURI__;
  return t && t.core && typeof t.core.invoke === 'function' ? t : null;
}

/** Đang chạy trong app máy POS */
export function isDesktopApp(): boolean {
  return !!tauri();
}

export async function desktopInvoke<T = unknown>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const t = tauri();
  if (!t) throw new Error('Không chạy trong app máy POS');
  try {
    return await t.core.invoke<T>(cmd, args);
  } catch (e) {
    // Lệnh Rust trả lỗi dạng chuỗi
    throw new Error(typeof e === 'string' ? e : (e as Error)?.message || String(e));
  }
}

export function desktopEmit(event: string, payload?: unknown): void {
  const t = tauri();
  if (t) void t.event.emit(event, payload).catch(() => undefined);
}

/** Đăng ký nghe sự kiện từ app; trả hàm huỷ (gọi được ngay cả khi listen chưa xong) */
export function desktopListen<T = unknown>(event: string, cb: (payload: T) => void): () => void {
  const t = tauri();
  if (!t) return () => undefined;
  let off: (() => void) | null = null;
  let cancelled = false;
  void t.event
    .listen<T>(event, (e) => cb(e.payload))
    .then((u) => {
      if (cancelled) u();
      else off = u;
    })
    .catch(() => undefined);
  return () => {
    cancelled = true;
    off?.();
  };
}

// ───────────────────────── In ─────────────────────────

/** Đổi đường dẫn tương đối trong bản sao → tuyệt đối; ảnh cùng tên miền → data URL (cửa sổ in của app khác tên miền, không có cookie) */
async function absolutize(root: HTMLElement): Promise<void> {
  const imgs = Array.from(root.querySelectorAll('img'));
  await Promise.all(
    imgs.map(async (img) => {
      const src = img.getAttribute('src');
      if (!src || src.startsWith('data:')) return;
      const abs = new URL(src, window.location.href);
      if (abs.origin !== window.location.origin) {
        img.setAttribute('src', abs.href);
        return;
      }
      try {
        const res = await fetch(abs.href, { credentials: 'include' });
        if (!res.ok) throw new Error();
        const blob = await res.blob();
        const url = await new Promise<string>((resolve, reject) => {
          const r = new FileReader();
          r.onload = () => resolve(String(r.result));
          r.onerror = () => reject(r.error);
          r.readAsDataURL(blob);
        });
        img.setAttribute('src', url);
      } catch {
        img.setAttribute('src', abs.href);
      }
    })
  );
}

/** CSS của trang (link tuyệt đối + style nội tuyến) để bản in giữ nguyên định dạng Tailwind */
function pageStyles(): string {
  return Array.from(document.querySelectorAll('link[rel="stylesheet"], style'))
    .map((n) => {
      if (n instanceof HTMLLinkElement) return `<link rel="stylesheet" href="${n.href}">`;
      return n.outerHTML;
    })
    .join('');
}

/** In bill bằng máy in bill đã chọn trong app (không hộp thoại). widthMm = khổ giấy 80 / 58 */
export async function desktopPrintReceipt(el: HTMLElement, paperWidthMm: number): Promise<void> {
  const printableMm = paperWidthMm >= 80 ? 72 : 48;
  const clone = el.cloneNode(true) as HTMLElement;
  clone.removeAttribute('id');
  clone.classList.add('receipt-root');
  await absolutize(clone);
  // globals.css ép @page A4 cho trang in → phải trả về khổ bill của app, không thì bill bị thu nhỏ theo A4
  const css = `<style>
    html, body { margin: 0 !important; padding: 0 !important; background: #fff !important; }
    .receipt-root { width: ${printableMm}mm !important; max-width: none !important; margin: 0 !important;
      padding: 1mm 0 !important; box-sizing: border-box !important; box-shadow: none !important; border: 0 !important; border-radius: 0 !important; }
    .receipt-root, .receipt-root * { color: #000 !important; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  </style>
  <style>@page { size: auto !important; margin: 0 !important; }</style>`;
  await desktopInvoke('print_html', {
    job: { kind: 'receipt', styles: pageStyles() + css, body: clone.outerHTML, widthMm: paperWidthMm },
  });
}

/** In các trang HTML khổ cố định (tem qua driver) — mỗi trang = 1 phần tử có class "cc-page" */
export async function desktopPrintPages(styles: string, body: string, widthMm: number, heightMm: number): Promise<void> {
  await desktopInvoke('print_html', { job: { kind: 'label', styles, body, widthMm, heightMm } });
}

/** Mở két tiền (lệnh qua máy in bill). Không có app / chưa bật → bỏ qua */
export async function desktopOpenDrawer(reason: 'cash' | 'manual' = 'cash'): Promise<void> {
  if (!isDesktopApp()) return;
  await desktopInvoke('drawer_open', { reason }).catch((e) => console.warn('[desktop] mở két lỗi', e));
}
