/**
 * Thông báo Zalo hạn dùng bánh thành phẩm mỗi sáng.
 *
 * - Dùng chung KÊNH gửi của "Thông báo Zalo tồn kho" (ZaloNotificationConfigs: Bot / OA / Webhook) — không cấu hình kênh riêng.
 *   Công tắc + giờ gửi riêng: ProductionSettings 'fg_expiry' (`zaloEnabled`, `zaloTime`, mặc định bật 07:00).
 * - Theo lịch: bộ hẹn giờ trong server (zaloAlertScheduler, mỗi phút) + crontab dự phòng (`/api/alerts/zalo/send?cron=1`)
 *   gọi `runScheduledFgExpiryAlert`. Gửi khi đã tới giờ, trễ ≤ 30 phút; "giành" mốc ngày bằng UPDATE có điều kiện
 *   (key 'fg_expiry_zalo_last') → nhiều nguồn gọi cùng lúc chỉ gửi 1 lần / ngày.
 * - Không có bánh hết hạn / sắp hết hạn → KHÔNG gửi (giống cảnh báo tồn kho). "Gửi thử ngay" thì luôn gửi.
 */
import { executeNonQuery, executeQuery, sql } from '@/lib/db';
import { computeFgExpiry, getExpirySettings, type FgLot } from '@/lib/production/fgExpiry';
import { getZaloNotificationConfig, sendRawZaloMessage, vnNow } from '@/lib/services/zaloAlertService';
import { ceilMoney } from '@/lib/utils';

const GRACE_MINUTES = 30;
const MAX_MESSAGE_CHARS = 1800;
const LAST_KEY = 'fg_expiry_zalo_last';
const STATUS_KEY = 'fg_expiry_zalo_status';

export interface FgAlertStatus {
  at: string;
  ok: boolean;
  message: string;
  count: number;
}

const money = (n: number) => `${ceilMoney(n).toLocaleString('vi-VN')}đ`;
const qtyStr = (n: number) => n.toLocaleString('vi-VN', { maximumFractionDigits: 3 });
const ddmm = (ymd: string) => `${ymd.slice(8, 10)}/${ymd.slice(5, 7)}`;

interface Group {
  name: string;
  unit: string;
  qty: number;
  cost: number;
  oldest: string;
  lastDay: string;
}

function groupLots(lots: FgLot[]): Group[] {
  const m = new Map<number, Group>();
  for (const l of lots) {
    const g = m.get(l.MenuItemId) || { name: l.Name, unit: l.Unit, qty: 0, cost: 0, oldest: l.ProducedDate, lastDay: l.LastDay };
    g.qty += l.Qty;
    g.cost += l.Qty * l.CostPrice;
    if (l.ProducedDate < g.oldest) g.oldest = l.ProducedDate;
    if (l.LastDay < g.lastDay) g.lastDay = l.LastDay;
    m.set(l.MenuItemId, g);
  }
  return Array.from(m.values()).sort((a, b) => b.qty - a.qty || a.name.localeCompare(b.name, 'vi'));
}

/** Soạn nội dung tin (có thể nhiều tin nếu dài). Trả [] khi không có gì cần báo. */
export function buildFgExpiryMessages(
  lots: FgLot[],
  opts: { warnDays: number; baseUrl: string; now?: Date; force?: boolean }
): string[] {
  const n = vnNow(opts.now);
  const header = `🍰 [CHUM CHUM BAKERY] HẠN DÙNG BÁNH\n📅 ${n.hh}:${n.mm} - ${n.d}/${n.m}/${n.y}\n`;
  const expired = groupLots(lots.filter((l) => l.Status === 'expired'));
  const today = groupLots(lots.filter((l) => l.DaysLeft === 0));
  const soon = groupLots(lots.filter((l) => l.DaysLeft > 0 && l.Status === 'near'));

  if (!expired.length && !today.length && !soon.length) {
    if (!opts.force) return [];
    return [`${header}\n✅ Không có bánh nào hết hạn hoặc sắp hết hạn.\n\n🌐 ${opts.baseUrl}/?tab=fg-stock`];
  }

  const lines: string[] = [];
  const section = (title: string, groups: Group[], fmt: (g: Group) => string) => {
    if (!groups.length) return;
    const totalQty = groups.reduce((a, g) => a + g.qty, 0);
    const totalCost = groups.reduce((a, g) => a + g.cost, 0);
    lines.push('');
    lines.push(`${title} (${groups.length} món · ${qtyStr(totalQty)} cái${totalCost ? ` · vốn ${money(totalCost)}` : ''}):`);
    groups.forEach((g) => lines.push(`  • ${fmt(g)}`));
  };
  section('❌ ĐÃ HẾT HẠN — cần mang đi huỷ', expired, (g) => `${g.name}: ${qtyStr(g.qty)} ${g.unit} (làm ${ddmm(g.oldest)})`);
  section('⚠️ HẾT HẠN CUỐI HÔM NAY — ưu tiên bán', today, (g) => `${g.name}: ${qtyStr(g.qty)} ${g.unit}`);
  section(
    `⏳ Sắp hết hạn (≤ ${opts.warnDays} ngày)`,
    soon,
    (g) => `${g.name}: ${qtyStr(g.qty)} ${g.unit} — dùng đến ${ddmm(g.lastDay)}`
  );
  lines.push('');
  lines.push(expired.length ? '👉 Huỷ hàng hết hạn tại Kho thành phẩm (bánh hết hạn đã tự ẩn khỏi web).' : '👉 Ưu tiên bày bán bánh sắp hết hạn trước.');
  lines.push(`🌐 ${opts.baseUrl}/?tab=fg-stock`);

  // Chia tin theo độ dài (Zalo giới hạn độ dài 1 tin)
  const messages: string[] = [];
  let cur = header;
  for (const line of lines) {
    if (cur.length + line.length + 1 > MAX_MESSAGE_CHARS) {
      messages.push(cur.trimEnd() + '\n(còn tiếp...)');
      cur = header + '\n';
    }
    cur += line + '\n';
  }
  messages.push(cur.trimEnd());
  return messages;
}

async function setValue(key: string, value: string) {
  await executeNonQuery(
    `MERGE ProductionSettings AS t USING (SELECT @K AS [Key]) AS s ON t.[Key] = s.[Key]
     WHEN MATCHED THEN UPDATE SET Value = @V, UpdatedAt = SYSUTCDATETIME()
     WHEN NOT MATCHED THEN INSERT ([Key], Value, UpdatedBy, UpdatedAt) VALUES (@K, @V, 'system', SYSUTCDATETIME());`,
    { K: { type: sql.VarChar(50), value: key }, V: { type: sql.NVarChar(sql.MAX), value } }
  );
}

export async function getFgAlertStatus(): Promise<FgAlertStatus | null> {
  try {
    const rows = await executeQuery<any>(`SELECT Value FROM ProductionSettings WHERE [Key] = '${STATUS_KEY}'`);
    return rows[0]?.Value ? JSON.parse(rows[0].Value) : null;
  } catch {
    return null;
  }
}

const baseUrl = () => (process.env.PUBLIC_BASE_URL || 'https://kho.chumchumbakery.com').replace(/\/+$/, '');

/** Gửi ngay. force = gửi cả khi không có gì cần báo (nút "Gửi thử"). */
export async function sendFgExpiryAlert(opts: { force?: boolean; by?: string } = {}): Promise<FgAlertStatus & { success: boolean }> {
  // Mỗi cửa hàng / kho 1 phần tin riêng (bánh nằm ở kho nào thì kho đó xử lý)
  const { listStores } = await import('@/lib/stores');
  const stores = await listStores();
  const messages: string[] = [];
  let count = 0;
  for (const st of stores) {
    const { lots, settings } = await computeFgExpiry(st.Id);
    const msgs = buildFgExpiryMessages(lots, { warnDays: settings.warnDays, baseUrl: baseUrl(), force: opts.force && st === stores[0] });
    if (msgs.length && stores.length > 1) msgs[0] = `[${st.Name}]\n${msgs[0]}`;
    messages.push(...msgs);
    count += new Set(lots.filter((l) => l.Status !== 'ok').map((l) => l.MenuItemId)).size;
  }
  let status: FgAlertStatus;

  if (!messages.length) {
    status = { at: new Date().toISOString(), ok: true, message: 'Không có bánh hết hạn / sắp hết hạn — không gửi', count: 0 };
  } else {
    const cfg = await getZaloNotificationConfig();
    let error = '';
    for (const text of messages) {
      const r = await sendRawZaloMessage(cfg, text);
      if (!r.success) {
        error = r.error || 'Gửi Zalo thất bại';
        break;
      }
    }
    status = error
      ? { at: new Date().toISOString(), ok: false, message: error, count }
      : { at: new Date().toISOString(), ok: true, message: `Đã gửi ${messages.length} tin (${count} món)${opts.by ? ' · ' + opts.by : ''}`, count };
  }
  await setValue(STATUS_KEY, JSON.stringify(status)).catch(() => undefined);
  return { ...status, success: status.ok };
}

/** Gọi định kỳ (mỗi phút / cron). Chỉ gửi 1 lần / ngày khi tới giờ đã đặt. */
export async function runScheduledFgExpiryAlert(source = 'scheduler'): Promise<{ skipped: boolean; message: string }> {
  const settings = await getExpirySettings();
  if (!settings.zaloEnabled) return { skipped: true, message: 'Thông báo hạn dùng đang tắt' };
  const now = vnNow();
  const nowMin = Number(now.hh) * 60 + Number(now.mm);
  const due = Number(settings.zaloTime.slice(0, 2)) * 60 + Number(settings.zaloTime.slice(3, 5));
  if (nowMin < due || nowMin - due > GRACE_MINUTES) return { skipped: true, message: 'Chưa tới giờ gửi' };

  const slot = `${now.y}-${now.m}-${now.d} ${settings.zaloTime}`;
  await executeNonQuery(
    `IF NOT EXISTS (SELECT 1 FROM ProductionSettings WHERE [Key] = '${LAST_KEY}')
       INSERT INTO ProductionSettings ([Key], Value, UpdatedBy, UpdatedAt) VALUES ('${LAST_KEY}', '', 'system', SYSUTCDATETIME());`
  );
  const claimed = await executeNonQuery(
    `UPDATE ProductionSettings SET Value = @Slot, UpdatedAt = SYSUTCDATETIME()
     WHERE [Key] = '${LAST_KEY}' AND (Value IS NULL OR Value < @Slot)`,
    { Slot: { type: sql.NVarChar(sql.MAX), value: slot } }
  );
  if (!claimed) return { skipped: true, message: `Mốc ${slot} đã gửi` };

  const r = await sendFgExpiryAlert({ by: `${source} ${settings.zaloTime}` });
  return { skipped: false, message: r.message };
}
