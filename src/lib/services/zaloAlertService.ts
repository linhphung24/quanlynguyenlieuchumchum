import { executeQuery, executeScalar, executeNonQuery, sql } from '@/lib/db';
import { getAllProducts } from '@/lib/services/productService';
import { logAudit } from '@/lib/audit';
import { ZaloNotificationConfig, LowStockProductItem } from '@/types';

/** Giờ gửi hợp lệ dạng HH:mm (24h) */
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
/** Tối đa số lần gửi trong ngày */
export const MAX_SEND_TIMES = 12;
/** Bỏ qua mốc giờ đã trễ quá số phút này (vd server khởi động lại lúc 15:00 thì không gửi bù mốc 08:00) */
const SCHEDULE_GRACE_MINUTES = 30;

/** Chuẩn hoá danh sách giờ gửi: lọc sai định dạng, bỏ trùng, sắp xếp, giới hạn số lượng */
export function normalizeSendTimes(input: string | string[] | null | undefined): string[] {
  const raw = Array.isArray(input) ? input : String(input || '').split(',');
  const valid = raw.map((t) => t.trim()).filter((t) => TIME_RE.test(t));
  return Array.from(new Set(valid)).sort().slice(0, MAX_SEND_TIMES);
}

/** Ngày giờ hiện tại theo giờ Việt Nam (server VPS có thể chạy UTC) */
export function vnNow(date: Date = new Date()) {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);
  const get = (t: string) => parts.find((p) => p.type === t)?.value || '00';
  return { y: get('year'), m: get('month'), d: get('day'), hh: get('hour'), mm: get('minute') };
}

function vnTimeLabel(date: Date = new Date()) {
  const n = vnNow(date);
  return `${n.hh}:${n.mm} - ${n.d}/${n.m}/${n.y}`;
}

// Cột SendTimes / LastScheduledSlot thêm sau — tự tạo nếu DB chưa có (chạy 1 lần mỗi process)
let scheduleColumnsReady: Promise<void> | null = null;
function ensureScheduleColumns(): Promise<void> {
  if (!scheduleColumnsReady) {
    scheduleColumnsReady = executeNonQuery(`
      IF COL_LENGTH('ZaloNotificationConfigs', 'SendTimes') IS NULL
        ALTER TABLE ZaloNotificationConfigs ADD SendTimes NVARCHAR(200) NULL;
      IF COL_LENGTH('ZaloNotificationConfigs', 'LastScheduledSlot') IS NULL
        ALTER TABLE ZaloNotificationConfigs ADD LastScheduledSlot VARCHAR(20) NULL;
    `)
      .then(() => undefined)
      .catch((err) => {
        scheduleColumnsReady = null;
        throw err;
      });
  }
  return scheduleColumnsReady;
}

/**
 * Lấy cấu hình thông báo Zalo hiện tại từ DB (tạo bản ghi mặc định nếu chưa có)
 */
export async function getZaloNotificationConfig(): Promise<ZaloNotificationConfig> {
  await ensureScheduleColumns();
  const query = `
    SELECT TOP 1 *
    FROM ZaloNotificationConfigs
    ORDER BY Id ASC
  `;

  const rows = await executeQuery<any>(query);
  if (rows && rows.length > 0) {
    const r = rows[0];
    return {
      Id: r.Id,
      IsEnabled: Boolean(r.IsEnabled),
      SendTime: r.SendTime || '08:00',
      SendTimes: normalizeSendTimes(r.SendTimes || r.SendTime || '08:00').join(','),
      LastScheduledSlot: r.LastScheduledSlot || null,
      Method: (r.Method || 'bot') as 'bot' | 'oa' | 'webhook',
      BotToken: r.BotToken || '',
      ChatId: r.ChatId || '',
      OaAccessToken: r.OaAccessToken || '',
      OaUserId: r.OaUserId || '',
      WebhookUrl: r.WebhookUrl || '',
      MinStockOnly: r.MinStockOnly !== undefined ? Boolean(r.MinStockOnly) : true,
      IncludeZeroMinStock: Boolean(r.IncludeZeroMinStock),
      AlertScope: (r.AlertScope as any) || 'all',
      SelectedProductIds: r.SelectedProductIds || null,
      LastSentAt: r.LastSentAt ? new Date(r.LastSentAt).toISOString() : null,
      LastStatus: r.LastStatus || '',
      LastProductCount: Number(r.LastProductCount) || 0,
      UpdatedBy: r.UpdatedBy || 'system',
      UpdatedAt: r.UpdatedAt ? new Date(r.UpdatedAt).toISOString() : undefined,
    };
  }

  // Nếu chưa có, tự động tạo mới
  const insertSql = `
    INSERT INTO ZaloNotificationConfigs (
      IsEnabled, SendTime, Method, BotToken, ChatId, MinStockOnly, IncludeZeroMinStock, AlertScope, LastStatus, UpdatedBy
    )
    OUTPUT INSERTED.*
    VALUES (
      1, '08:00', 'bot', '', '', 1, 0, 'all', N'Chưa gửi thông báo lần nào', 'system'
    )
  `;
  const createdRows = await executeQuery<any>(insertSql);
  const r = createdRows[0];
  return {
    Id: r.Id,
    IsEnabled: Boolean(r.IsEnabled),
    SendTime: r.SendTime || '08:00',
    SendTimes: '08:00',
    LastScheduledSlot: null,
    Method: 'bot',
    BotToken: '',
    ChatId: '',
    OaAccessToken: '',
    OaUserId: '',
    WebhookUrl: '',
    MinStockOnly: true,
    IncludeZeroMinStock: false,
    AlertScope: 'all',
    SelectedProductIds: null,
    LastSentAt: null,
    LastStatus: 'Chưa gửi thông báo lần nào',
    LastProductCount: 0,
    UpdatedBy: 'system',
  };
}

/**
 * Lưu cập nhật cấu hình thông báo Zalo
 */
export async function saveZaloNotificationConfig(
  config: Partial<ZaloNotificationConfig>,
  currentUser: string = 'system'
): Promise<boolean> {
  const current = await getZaloNotificationConfig();
  const times = normalizeSendTimes(config.SendTimes ?? current.SendTimes ?? config.SendTime ?? current.SendTime);
  if (times.length === 0) times.push('08:00');

  const updateSql = `
    UPDATE ZaloNotificationConfigs
    SET IsEnabled = @IsEnabled,
        SendTime = @SendTime,
        SendTimes = @SendTimes,
        Method = @Method,
        BotToken = @BotToken,
        ChatId = @ChatId,
        OaAccessToken = @OaAccessToken,
        OaUserId = @OaUserId,
        WebhookUrl = @WebhookUrl,
        MinStockOnly = @MinStockOnly,
        IncludeZeroMinStock = @IncludeZeroMinStock,
        AlertScope = @AlertScope,
        SelectedProductIds = @SelectedProductIds,
        UpdatedBy = @UpdatedBy,
        UpdatedAt = SYSDATETIME()
    WHERE Id = @Id
  `;

  await executeNonQuery(updateSql, {
    Id: { type: sql.Int, value: current.Id },
    IsEnabled: { type: sql.Bit, value: config.IsEnabled ?? current.IsEnabled },
    // SendTime giữ = giờ đầu tiên cho bản cũ đọc được
    SendTime: { type: sql.VarChar(10), value: times[0] },
    SendTimes: { type: sql.NVarChar(200), value: times.join(',') },
    Method: { type: sql.VarChar(20), value: config.Method || current.Method || 'bot' },
    BotToken: { type: sql.NVarChar(500), value: config.BotToken ?? current.BotToken ?? '' },
    ChatId: { type: sql.NVarChar(200), value: config.ChatId ?? current.ChatId ?? '' },
    OaAccessToken: { type: sql.NVarChar(sql.MAX), value: config.OaAccessToken ?? current.OaAccessToken ?? '' },
    OaUserId: { type: sql.NVarChar(200), value: config.OaUserId ?? current.OaUserId ?? '' },
    WebhookUrl: { type: sql.NVarChar(1000), value: config.WebhookUrl ?? current.WebhookUrl ?? '' },
    MinStockOnly: { type: sql.Bit, value: config.MinStockOnly ?? current.MinStockOnly ?? true },
    IncludeZeroMinStock: { type: sql.Bit, value: config.IncludeZeroMinStock ?? current.IncludeZeroMinStock ?? false },
    AlertScope: { type: sql.VarChar(20), value: config.AlertScope || current.AlertScope || 'all' },
    SelectedProductIds: {
      type: sql.NVarChar(sql.MAX),
      value: config.SelectedProductIds !== undefined ? config.SelectedProductIds : current.SelectedProductIds,
    },
    UpdatedBy: { type: sql.NVarChar(100), value: currentUser },
  });

  await logAudit(
    currentUser,
    currentUser,
    'UPDATE_ZALO_CONFIG',
    'ZaloNotificationConfigs',
    String(current.Id),
    `Cập nhật cấu hình Zalo (Method=${config.Method || current.Method}, Scope=${config.AlertScope || current.AlertScope}, Giờ gửi=${times.join(', ')})`
  );

  return true;
}

/**
 * Lấy danh sách sản phẩm chạm / dưới mức tồn tối thiểu
 * @param cfg Cấu hình Zalo hiện tại
 * @param onlyAlertEnabled true = bỏ hàng đã tắt cảnh báo (Products.IsAlertEnabled = 0).
 *   Products.IsAlertEnabled là NGUỒN DUY NHẤT cho công tắc "Báo Zalo" (trang Kho hàng & trang Thông báo Zalo).
 *   Cột cũ ZaloNotificationConfigs.SelectedProductIds / AlertScope KHÔNG còn được dùng.
 */
export async function getLowStockProducts(
  cfg?: ZaloNotificationConfig,
  onlyAlertEnabled: boolean = false
): Promise<LowStockProductItem[]> {
  const currentConfig = cfg || (await getZaloNotificationConfig());
  const allProducts = await getAllProducts('');

  const filtered = allProducts.filter((p) => {
    if (!p.IsActive) return false;
    if (onlyAlertEnabled && p.IsAlertEnabled === false) return false;

    const stock = Number(p.StockQty) || 0;
    const min = Number(p.MinStock) || 0;

    if (currentConfig.MinStockOnly) {
      if (currentConfig.IncludeZeroMinStock) {
        return (min > 0 && stock <= min) || (min === 0 && stock <= 0);
      }
      return min > 0 && stock <= min;
    }

    return stock <= min;
  });

  // Sắp xếp: Thiếu hụt nhiều nhất lên đầu, sau đó theo Danh mục, Tên
  filtered.sort((a, b) => {
    const deficitA = Math.max(0, (a.MinStock || 0) - (a.StockQty || 0));
    const deficitB = Math.max(0, (b.MinStock || 0) - (b.StockQty || 0));
    if (deficitB !== deficitA) {
      return deficitB - deficitA;
    }
    if (a.Category !== b.Category) {
      return a.Category.localeCompare(b.Category, 'vi');
    }
    return a.Name.localeCompare(b.Name, 'vi');
  });

  return filtered.map((p) => {
    const stock = Number(p.StockQty) || 0;
    const min = Number(p.MinStock) || 0;
    const isEnabled = p.IsAlertEnabled !== false;

    return {
      Id: p.Id,
      Code: p.Code,
      Name: p.Name,
      Category: p.Category,
      Unit: p.Unit,
      StockQty: stock,
      MinStock: min,
      DeficitQty: Math.max(0, min - stock),
      CostPrice: p.CostPrice,
      SellPrice: p.SellPrice,
      Supplier: p.Supplier,
      IsAlertSelected: isEnabled,
      IsAlertEnabled: isEnabled,
    };
  });
}

/**
 * Định dạng danh sách mặt hàng cảnh báo thành các đoạn tin nhắn Zalo đẹp mắt.
 * Tự động chia nhỏ nếu vượt quá giới hạn 1800 ký tự (Zalo giới hạn 2000 ký tự/tin).
 */
export function formatZaloLowStockMessages(
  products: LowStockProductItem[],
  scanTime: Date = new Date()
): string[] {
  const timeStr = vnTimeLabel(scanTime);

  if (!products || products.length === 0) {
    return [
      `🥖 [CHUM CHUM BAKERY] BÁO CÁO TỒN KHO\n` +
      `📅 Thời gian kiểm tra: ${timeStr}\n\n` +
      `✅ Tuyệt vời! Hiện tại tất cả các mặt hàng trong kho đều đang ở mức an toàn (không có sản phẩm nào chạm mức tồn kho tối thiểu).\n\n` +
      `🌐 Quản lý kho: https://kho.chumchumbakery.com`
    ];
  }

  // Chia nhỏ sản phẩm thành các nhóm (mỗi nhóm khoảng 12-15 sản phẩm)
  const CHUNK_SIZE = 12;
  const chunks: LowStockProductItem[][] = [];
  for (let i = 0; i < products.length; i += CHUNK_SIZE) {
    chunks.push(products.slice(i, i + CHUNK_SIZE));
  }

  const totalParts = chunks.length;
  const messages: string[] = [];

  chunks.forEach((chunk, index) => {
    const partNum = index + 1;
    let text = '';

    if (totalParts === 1) {
      text += `⚠️ [CHUM CHUM BAKERY] CẢNH BÁO TỒN KHO TỐI THIỂU\n`;
      text += `📅 Thời gian: ${timeStr}\n`;
      text += `🚨 Phát hiện ${products.length} sản phẩm chạm hoặc dưới mức an toàn:\n`;
      text += `───────────────────────\n\n`;
    } else {
      text += `⚠️ [CHUM CHUM BAKERY] CẢNH BÁO TỒN KHO (Phần ${partNum}/${totalParts})\n`;
      text += `📅 Thời gian: ${timeStr} | Tổng: ${products.length} mặt hàng\n`;
      text += `───────────────────────\n\n`;
    }

    const startIdx = index * CHUNK_SIZE;
    chunk.forEach((item, itemIdx) => {
      const seq = startIdx + itemIdx + 1;
      const statusIcon = item.StockQty <= 0 ? '🔴' : '🟡';
      const deficitStr = item.DeficitQty > 0 ? ` (Thiếu: ${item.DeficitQty} ${item.Unit})` : '';

      text += `${seq}. ${item.Name}\n`;
      text += `   • Mã: ${item.Code || '---'} | ĐVT: ${item.Unit} | ${item.Category}\n`;
      text += `   • Hiện tồn: ${item.StockQty} / Mức tối thiểu: ${item.MinStock} ${statusIcon}${deficitStr}\n\n`;
    });

    if (partNum === totalParts) {
      text += `───────────────────────\n`;
      text += `👉 Quản lý / Bếp vui lòng kiểm tra và lên kế hoạch nhập hàng sớm!\n`;
      text += `🌐 Xem chi tiết tại: https://kho.chumchumbakery.com`;
    } else {
      text += `(Còn tiếp phần ${partNum + 1}/${totalParts}...)`;
    }

    messages.push(text);
  });

  return messages;
}

/**
 * Gửi một đoạn tin nhắn văn bản qua Zalo dựa theo phương thức đã cấu hình
 */
export async function sendRawZaloMessage(
  cfg: ZaloNotificationConfig,
  text: string
): Promise<{ success: boolean; error?: string }> {
  try {
    if (cfg.Method === 'bot') {
      const token = (cfg.BotToken || '').trim();
      const chatId = (cfg.ChatId || '').trim();
      if (!token || !chatId) {
        return { success: false, error: 'Chưa cấu hình Bot Token hoặc Chat ID của Zalo Bot' };
      }

      const url = `https://bot-api.zaloplatforms.com/bot${token}/sendMessage`;
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          chat_id: chatId,
          text: text,
        }),
      });

      const data = await res.json().catch(() => null);
      if (!res.ok || (data && data.error && data.error !== 0 && data.ok === false)) {
        const errMsg = data?.description || data?.message || res.statusText || `Lỗi HTTP ${res.status}`;
        return { success: false, error: `Lỗi Zalo Bot: ${errMsg}` };
      }

      return { success: true };
    }

    if (cfg.Method === 'oa') {
      const token = (cfg.OaAccessToken || '').trim();
      const userId = (cfg.OaUserId || '').trim();
      if (!token || !userId) {
        return { success: false, error: 'Chưa cấu hình OA Access Token hoặc OA User ID' };
      }

      const url = 'https://openapi.zalo.me/v3.0/oa/message/cs';
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          access_token: token,
        },
        body: JSON.stringify({
          recipient: { user_id: userId },
          message: { text: text },
        }),
      });

      const data = await res.json().catch(() => null);
      if (!res.ok || (data && data.error && data.error !== 0)) {
        const errMsg = data?.message || res.statusText || `Lỗi HTTP ${res.status}`;
        return { success: false, error: `Lỗi Zalo OA: ${errMsg}` };
      }

      return { success: true };
    }

    if (cfg.Method === 'webhook') {
      const webhookUrl = (cfg.WebhookUrl || '').trim();
      if (!webhookUrl) {
        return { success: false, error: 'Chưa cấu hình Webhook URL' };
      }

      const res = await fetch(webhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          text: text,
          chat_id: cfg.ChatId || '',
          source: 'ChumChumBakeryWarehouse',
          timestamp: new Date().toISOString(),
        }),
      });

      if (!res.ok) {
        return { success: false, error: `Lỗi Webhook HTTP ${res.status}: ${res.statusText}` };
      }

      return { success: true };
    }

    return { success: false, error: `Phương thức ${cfg.Method} không được hỗ trợ` };
  } catch (err: any) {
    console.error('sendRawZaloMessage Exception:', err);
    return { success: false, error: err.message || 'Lỗi không xác định khi gọi API Zalo' };
  }
}

/**
 * Kích hoạt quy trình quét kho và gửi cảnh báo tồn kho tối thiểu qua Zalo
 */
export async function triggerZaloLowStockAlert(
  isManual: boolean = false,
  triggeredBy: string = 'system'
): Promise<{ success: boolean; message: string; count: number; error?: string }> {
  try {
    const cfg = await getZaloNotificationConfig();

    // Nếu chạy tự động theo lịch (cron) mà admin tắt tính năng thì bỏ qua
    if (!isManual && !cfg.IsEnabled) {
      return {
        success: false,
        message: 'Tính năng thông báo Zalo tự động hiện đang tắt trong cài đặt.',
        count: 0,
      };
    }

    // Kiểm tra cấu hình kết nối
    if (cfg.Method === 'bot' && (!cfg.BotToken || !cfg.ChatId)) {
      const errMsg = 'Chưa cấu hình Bot Token hoặc Chat ID trong Cài đặt thông báo Zalo.';
      await updateLastStatus(cfg.Id, `Lỗi: ${errMsg}`, 0);
      return { success: false, message: errMsg, count: 0, error: errMsg };
    }
    if (cfg.Method === 'oa' && (!cfg.OaAccessToken || !cfg.OaUserId)) {
      const errMsg = 'Chưa cấu hình OA Access Token hoặc User ID trong Cài đặt thông báo Zalo.';
      await updateLastStatus(cfg.Id, `Lỗi: ${errMsg}`, 0);
      return { success: false, message: errMsg, count: 0, error: errMsg };
    }
    if (cfg.Method === 'webhook' && !cfg.WebhookUrl) {
      const errMsg = 'Chưa cấu hình Webhook URL trong Cài đặt thông báo Zalo.';
      await updateLastStatus(cfg.Id, `Lỗi: ${errMsg}`, 0);
      return { success: false, message: errMsg, count: 0, error: errMsg };
    }

    // Quét hàng chạm / dưới mức tồn an toàn, bỏ hàng đã tắt "Báo Zalo" (Products.IsAlertEnabled)
    const lowStockProducts = await getLowStockProducts(cfg, true);

    // Không có mặt hàng nào cần báo → KHÔNG gửi tin (chỉ ghi trạng thái lần quét)
    if (lowStockProducts.length === 0) {
      const msg = 'Không có mặt hàng nào chạm mức tối thiểu — không gửi tin';
      await updateLastStatus(cfg.Id, msg, 0);
      return { success: true, message: msg, count: 0 };
    }

    // Chuẩn bị các tin nhắn
    const messages = formatZaloLowStockMessages(lowStockProducts, new Date());

    // Gửi từng phần tin nhắn
    for (let i = 0; i < messages.length; i++) {
      const sendRes = await sendRawZaloMessage(cfg, messages[i]);
      if (!sendRes.success) {
        const errMsg = `Thất bại tại phần ${i + 1}/${messages.length}: ${sendRes.error}`;
        await updateLastStatus(cfg.Id, errMsg, lowStockProducts.length);
        return {
          success: false,
          message: errMsg,
          count: lowStockProducts.length,
          error: sendRes.error,
        };
      }

      // Nghỉ 300ms giữa các tin nhắn để tránh rate limit
      if (i < messages.length - 1) {
        await new Promise((resolve) => setTimeout(resolve, 300));
      }
    }

    const successMsg = `Đã gửi thành công ${messages.length} tin nhắn thông báo (${lowStockProducts.length} mặt hàng thiếu) qua Zalo`;
    await updateLastStatus(cfg.Id, `Thành công (${lowStockProducts.length} sản phẩm)`, lowStockProducts.length);

    await logAudit(
      triggeredBy,
      triggeredBy,
      'SEND_ZALO_ALERT',
      'Products',
      'LowStockNotification',
      `${isManual ? 'Gửi thủ công' : `Gửi tự động theo lịch (${triggeredBy})`}: ${lowStockProducts.length} sản phẩm chạm mức tối thiểu`
    );

    return {
      success: true,
      message: successMsg,
      count: lowStockProducts.length,
    };
  } catch (err: any) {
    console.error('triggerZaloLowStockAlert Error:', err);
    return {
      success: false,
      message: err.message || 'Lỗi xử lý khi gửi thông báo Zalo',
      count: 0,
      error: err.message,
    };
  }
}

/**
 * Gửi tin nhắn thử nghiệm kiểm tra kết nối Zalo
 */
export async function sendTestZaloMessage(
  customConfig?: Partial<ZaloNotificationConfig>
): Promise<{ success: boolean; message: string; error?: string }> {
  try {
    const baseConfig = await getZaloNotificationConfig();
    const cfg: ZaloNotificationConfig = {
      ...baseConfig,
      ...customConfig,
    };

    const timeStr = vnTimeLabel();

    const testText =
      `🔔 [CHUM CHUM BAKERY] KIỂM TRA KẾT NỐI ZALO\n` +
      `📅 Thời gian: ${timeStr}\n\n` +
      `✅ Kết nối giữa Hệ thống Quản lý Kho Chum Chum Bakery và Zalo đã hoạt động chính xác!\n` +
      `⏰ Hệ thống sẽ tự động quét và gửi danh sách các mặt hàng chạm mức tồn kho tối thiểu lúc ${normalizeSendTimes(cfg.SendTimes || cfg.SendTime).join(', ') || '08:00'} hàng ngày.\n\n` +
      `🥖 Chúc một ngày làm việc hiệu quả và tràn đầy năng lượng!`;

    const res = await sendRawZaloMessage(cfg, testText);
    if (!res.success) {
      return {
        success: false,
        message: res.error || 'Gửi tin nhắn thử nghiệm thất bại',
        error: res.error,
      };
    }

    return {
      success: true,
      message: 'Gửi tin nhắn thử nghiệm thành công! Vui lòng kiểm tra ứng dụng Zalo của bạn.',
    };
  } catch (err: any) {
    return {
      success: false,
      message: err.message || 'Lỗi khi gửi tin nhắn test',
      error: err.message,
    };
  }
}

/**
 * Cập nhật trạng thái lần gửi cuối cùng vào DB
 */
async function updateLastStatus(id: number, status: string, count: number): Promise<void> {
  const sqlText = `
    UPDATE ZaloNotificationConfigs
    SET LastSentAt = SYSDATETIME(),
        LastStatus = @LastStatus,
        LastProductCount = @LastProductCount
    WHERE Id = @Id
  `;
  try {
    await executeNonQuery(sqlText, {
      Id: { type: sql.Int, value: id },
      LastStatus: { type: sql.NVarChar(500), value: status },
      LastProductCount: { type: sql.Int, value: count },
    });
  } catch (err) {
    console.error('updateLastStatus error:', err);
  }
}

/**
 * Tự động tìm chat_id gần nhất bằng cách gọi getUpdates của Zalo Bot
 */
export async function getLatestChatIdFromBot(
  botToken: string
): Promise<{ success: boolean; chatId?: string; chatName?: string; error?: string }> {
  try {
    const token = (botToken || '').trim();
    if (!token) {
      return { success: false, error: 'Vui lòng nhập Bot Token trước khi tìm Chat ID' };
    }

    const url = `https://bot-api.zaloplatforms.com/bot${token}/getUpdates`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ limit: 10 }),
    });

    const data = await res.json().catch(() => null);
    if (!res.ok || !data) {
      return {
        success: false,
        error: `Không thể kết nối đến Zalo Bot API (${res.status}: ${res.statusText}). Hãy kiểm tra lại Bot Token.`,
      };
    }

    const results = data.result || [];
    if (!Array.isArray(results) || results.length === 0) {
      return {
        success: false,
        error:
          'Chưa có tin nhắn nào gửi cho Bot! Hãy mở Zalo, nhắn 1 tin cho Bot (hoặc thêm Bot vào nhóm và tag @Tên_Bot), sau đó bấm lại nút này.',
      };
    }

    // Lấy tin nhắn mới nhất
    const lastUpdate = results[results.length - 1];
    const msg = lastUpdate.message || lastUpdate.channel_post;
    const chat = msg?.chat;
    const chatId = chat?.id ? String(chat.id) : (msg?.from?.id ? String(msg.from.id) : null);
    const chatName = chat?.title || chat?.display_name || msg?.from?.display_name || 'Cuộc trò chuyện Zalo';

    if (!chatId) {
      return { success: false, error: 'Không tìm thấy Chat ID trong bản tin Zalo gần nhất.' };
    }

    return {
      success: true,
      chatId,
      chatName,
    };
  } catch (err: any) {
    return { success: false, error: err.message || 'Lỗi khi tự động lấy Chat ID' };
  }
}


/**
 * Gửi theo lịch: gọi mỗi phút (bộ hẹn giờ trong server) hoặc từ crontab.
 * Chọn mốc giờ gần nhất đã tới trong ngày (giờ VN, trễ không quá SCHEDULE_GRACE_MINUTES),
 * "giành" mốc đó bằng 1 lệnh UPDATE có điều kiện → nhiều tiến trình / cron gọi cùng lúc cũng chỉ gửi 1 lần.
 */
export async function runScheduledZaloAlert(
  source: string = 'scheduler'
): Promise<{ success: boolean; message: string; count: number; slot?: string; skipped?: boolean; error?: string }> {
  const cfg = await getZaloNotificationConfig();
  if (!cfg.IsEnabled) {
    return { success: true, skipped: true, message: 'Thông báo tự động đang tắt', count: 0 };
  }

  const now = vnNow();
  const nowMin = Number(now.hh) * 60 + Number(now.mm);
  const due = normalizeSendTimes(cfg.SendTimes || cfg.SendTime)
    .map((t) => ({ t, min: Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5)) }))
    .filter((x) => x.min <= nowMin && nowMin - x.min <= SCHEDULE_GRACE_MINUTES)
    .pop();
  if (!due) {
    return { success: true, skipped: true, message: 'Chưa tới giờ gửi', count: 0 };
  }

  const slot = `${now.y}-${now.m}-${now.d} ${due.t}`;
  const claimed = await executeNonQuery(
    `UPDATE ZaloNotificationConfigs
     SET LastScheduledSlot = @Slot
     WHERE Id = @Id AND (LastScheduledSlot IS NULL OR LastScheduledSlot < @Slot)`,
    {
      Id: { type: sql.Int, value: cfg.Id },
      Slot: { type: sql.VarChar(20), value: slot },
    }
  );
  if (!claimed) {
    return { success: true, skipped: true, message: `Mốc ${slot} đã gửi`, count: 0, slot };
  }

  const res = await triggerZaloLowStockAlert(false, `${source} ${due.t}`);
  return { ...res, slot };
}
