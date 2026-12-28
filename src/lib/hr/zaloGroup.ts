/**
 * Báo đơn từ (mặc định: nghỉ phép / nghỉ không lương) lên nhóm Zalo chung của tiệm.
 * Gửi bằng tài khoản Zalo cá nhân đã kết nối ở Chat (nhóm = hội thoại có liên hệ `g:<groupId>`), tin lưu vào Hộp thư.
 * Cấu hình: bảng HrSettings key `zalo_group`, trạng thái lần gửi gần nhất key `zalo_group_status`.
 * Không bao giờ ném lỗi ra ngoài — lỗi gửi chỉ ghi trạng thái, không ảnh hưởng tạo / duyệt đơn.
 */
import { executeQuery, executeNonQuery, sql } from '@/lib/db';
import { logAudit } from '@/lib/audit';
import { ensureHrSchema, parseJson } from './schema';
import type { HrRequest, RequestType } from './requestTypes';

export interface HrZaloGroupConfig {
  enabled: boolean;
  /** ChatThreads.Id của nhóm Zalo. */
  threadId: number | null;
  /** Loại đơn được báo. */
  types: RequestType[];
  /** Báo thêm khi đơn được duyệt / từ chối / huỷ. */
  notifyDecision: boolean;
}

export interface HrZaloGroupStatus {
  at: string;
  ok: boolean;
  message: string;
}

export interface ZaloGroupOption {
  threadId: number;
  name: string;
  accountName: string;
  accountStatus: string;
  lastMessageAt: string | null;
}

const ALL_TYPES: RequestType[] = ['leave', 'unpaid', 'late_early', 'missing_punch', 'shift_change', 'overtime', 'business'];
export const DEFAULT_ZALO_GROUP: HrZaloGroupConfig = { enabled: false, threadId: null, types: ['leave', 'unpaid'], notifyDecision: true };

function normalize(raw: any): HrZaloGroupConfig {
  const r = raw && typeof raw === 'object' ? raw : {};
  const tid = Number(r.threadId);
  return {
    enabled: !!r.enabled,
    threadId: Number.isInteger(tid) && tid > 0 ? tid : null,
    types: Array.isArray(r.types) ? ALL_TYPES.filter((t) => r.types.includes(t)) : DEFAULT_ZALO_GROUP.types,
    notifyDecision: r.notifyDecision === undefined ? DEFAULT_ZALO_GROUP.notifyDecision : !!r.notifyDecision,
  };
}

async function readKey(key: string): Promise<unknown> {
  const rows = await executeQuery<any>('SELECT Value FROM HrSettings WHERE [Key] = @K', { K: { type: sql.VarChar(50), value: key } });
  return parseJson(rows[0]?.Value, null);
}

async function writeKey(key: string, value: unknown, by: string) {
  await executeNonQuery(
    `IF EXISTS (SELECT 1 FROM HrSettings WHERE [Key] = @K)
       UPDATE HrSettings SET Value = @V, UpdatedBy = @By, UpdatedAt = SYSUTCDATETIME() WHERE [Key] = @K
     ELSE INSERT INTO HrSettings ([Key], Value, UpdatedBy, UpdatedAt) VALUES (@K, @V, @By, SYSUTCDATETIME())`,
    {
      K: { type: sql.VarChar(50), value: key },
      V: { type: sql.NVarChar(sql.MAX), value: JSON.stringify(value) },
      By: { type: sql.NVarChar(100), value: by },
    }
  );
}

export async function getZaloGroupConfig(): Promise<HrZaloGroupConfig & { status: HrZaloGroupStatus | null }> {
  await ensureHrSchema();
  const [cfg, status] = await Promise.all([readKey('zalo_group'), readKey('zalo_group_status')]);
  return { ...normalize(cfg), status: (status as HrZaloGroupStatus) || null };
}

export async function saveZaloGroupConfig(input: any, actor: string): Promise<HrZaloGroupConfig> {
  await ensureHrSchema();
  const cfg = normalize(input);
  if (cfg.enabled && !cfg.threadId) throw Object.assign(new Error('Chọn nhóm Zalo để gửi thông báo'), { status: 400 });
  if (cfg.enabled && !cfg.types.length) throw Object.assign(new Error('Chọn ít nhất 1 loại đơn cần báo'), { status: 400 });
  if (cfg.threadId && !(await listZaloGroups()).some((g) => g.threadId === cfg.threadId)) {
    throw Object.assign(new Error('Nhóm Zalo không còn trong Hộp thư — chọn lại'), { status: 400 });
  }
  await writeKey('zalo_group', cfg, actor);
  await logAudit(actor, actor, 'update', 'HrZaloGroup', 'zalo_group', JSON.stringify(cfg));
  return cfg;
}

/** Nhóm Zalo (tài khoản Zalo cá nhân đang dùng) đã có trong Hộp thư chat. */
export async function listZaloGroups(): Promise<ZaloGroupOption[]> {
  const rows = await executeQuery<any>(
    `SELECT t.Id AS ThreadId, c.DisplayName, a.Name AS AccountName, a.Status AS AccountStatus, t.LastMessageAt
     FROM ChatThreads t
     JOIN ChatContacts c ON c.Id = t.ContactId
     JOIN ChatAccounts a ON a.Id = t.AccountId
     WHERE a.Channel = 'zalo_personal' AND a.IsActive = 1 AND c.PlatformUserId LIKE 'g:%'
     ORDER BY t.LastMessageAt DESC`
  ).catch(() => [] as any[]);
  return rows.map((r) => ({
    threadId: Number(r.ThreadId),
    name: r.DisplayName || 'Nhóm Zalo',
    accountName: r.AccountName || '',
    accountStatus: r.AccountStatus || '',
    lastMessageAt: r.LastMessageAt ? new Date(r.LastMessageAt).toISOString() : null,
  }));
}

const dmy = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;

function requestLines(r: HrRequest): string[] {
  const range = r.FromDate === r.ToDate ? dmy(r.FromDate) : `${dmy(r.FromDate)} - ${dmy(r.ToDate)}`;
  const lines: string[] = [];
  switch (r.Type) {
    case 'leave':
    case 'unpaid':
    case 'business':
      lines.push(`Ngày: ${range} (${r.HalfDay ? 'nửa ngày' : `${r.Days} ngày`})`);
      break;
    case 'late_early':
      lines.push(`Ngày: ${range} · ${r.PunchKind === 'out' ? 'về sớm' : 'đi muộn'}${r.Minutes ? ` ${r.Minutes} phút` : ''}`);
      break;
    case 'missing_punch':
      lines.push(`Ngày: ${range} · chấm ${r.PunchKind === 'out' ? 'ra' : 'vào'} lúc ${r.PunchTime}`);
      break;
    case 'shift_change':
      lines.push(`Ngày: ${range} · đổi sang ${r.ShiftName || 'ca #' + r.ShiftId}`);
      break;
    case 'overtime':
      lines.push(`Ngày: ${range}${r.OtFrom && r.OtTo ? ` · ${r.OtFrom}-${r.OtTo}` : ''} · ${Math.round(((r.Minutes || 0) / 60) * 100) / 100} giờ`);
      break;
  }
  if (r.Reason) lines.push(`Lý do: ${r.Reason}`);
  return lines;
}

export type GroupEvent = 'created' | 'approved' | 'rejected' | 'cancelled';

export function buildGroupMessage(r: HrRequest, event: GroupEvent, by?: string | null, note?: string | null): string {
  if (event === 'created') {
    return [
      `[${r.TypeLabel}] ${r.UserName}`,
      ...requestLines(r),
      r.CreatedBy ? `Tạo hộ bởi: ${r.CreatedBy}` : '',
      'Trạng thái: chờ duyệt',
    ]
      .filter(Boolean)
      .join('\n');
  }
  const verb = event === 'approved' ? 'ĐÃ DUYỆT' : event === 'rejected' ? 'TỪ CHỐI' : 'ĐÃ HUỶ';
  const range = r.FromDate === r.ToDate ? dmy(r.FromDate) : `${dmy(r.FromDate)} - ${dmy(r.ToDate)}`;
  return [`[${r.TypeLabel}] ${r.UserName} · ${range}`, `${verb}${by ? ` (${by})` : ''}`, note ? `Ghi chú: ${note}` : '']
    .filter(Boolean)
    .join('\n');
}

async function sendToGroup(threadId: number, text: string): Promise<void> {
  const { sendTextToThread } = await import('@/lib/chat/send');
  await sendTextToThread(threadId, text, 'Nhân sự (tự động)');
}

async function setStatus(ok: boolean, message: string) {
  await writeKey('zalo_group_status', { at: new Date().toISOString(), ok, message } satisfies HrZaloGroupStatus, 'system').catch(() => {});
}

/** Báo 1 đơn lên nhóm Zalo nếu đang bật và đúng loại đơn. Không ném lỗi. */
export async function notifyRequestToGroup(r: HrRequest, event: GroupEvent, by?: string | null, note?: string | null): Promise<void> {
  try {
    const cfg = await getZaloGroupConfig();
    if (!cfg.enabled || !cfg.threadId || !cfg.types.includes(r.Type)) return;
    if (event !== 'created' && !cfg.notifyDecision) return;
    await sendToGroup(cfg.threadId, buildGroupMessage(r, event, by, note));
    await setStatus(true, `Đã báo đơn #${r.Id} (${r.UserName})`);
  } catch (e) {
    console.error('[hr-zalo-group] send failed', e);
    await setStatus(false, `Không gửi được đơn #${r.Id}: ${(e as Error).message}`);
  }
}

/** Gửi tin thử vào nhóm đang chọn (chưa cần lưu). */
export async function testZaloGroup(threadId: number, actor: string): Promise<void> {
  if (!(await listZaloGroups()).some((g) => g.threadId === threadId)) {
    throw Object.assign(new Error('Chọn nhóm Zalo trước'), { status: 400 });
  }
  try {
    await sendToGroup(threadId, `[Thử] Thông báo đơn từ nhân sự sẽ được gửi vào nhóm này. (${actor})`);
    await setStatus(true, 'Gửi thử thành công');
  } catch (e) {
    await setStatus(false, `Gửi thử lỗi: ${(e as Error).message}`);
    throw Object.assign(new Error(`Không gửi được: ${(e as Error).message}`), { status: 502 });
  }
}
