/** Đối tượng của 1 vi phạm (nhiều tổ và / hoặc nhiều người, mức phạt riêng) — THUẦN, dùng chung client + server. */
export const MAX_VIOLATION_TARGETS = 20;

export interface ViolationTargetInput {
  type: 'group' | 'user';
  groupId: number | null;
  user: string | null;
  penalty: number | null;
}
export interface ViolationTarget extends ViolationTargetInput {
  groupName: string | null;
}

export function normalizePenalty(v: unknown): number | null {
  if (v === undefined || v === null || v === '') return null;
  const n = Math.round(Number(v));
  if (!Number.isFinite(n) || n < 0) throw new Error('Số tiền phạt không hợp lệ');
  if (n > 100_000_000) throw new Error('Số tiền phạt quá lớn');
  return n;
}

/** Bỏ dòng trống, bỏ trùng (giữ dòng đầu). Không còn ai → báo lỗi. */
export function normalizeTargets(raw: unknown): ViolationTargetInput[] {
  const out: ViolationTargetInput[] = [];
  for (const r of Array.isArray(raw) ? (raw as any[]) : []) {
    const type = r?.type === 'user' ? 'user' : r?.type === 'group' ? 'group' : null;
    const groupId = type === 'group' ? Number(r.groupId) || null : null;
    const user = type === 'user' ? String(r.user || '').trim().slice(0, 100) || null : null;
    if (!type || (!groupId && !user)) continue;
    if (out.some((x) => x.type === type && x.groupId === groupId && x.user === user)) continue;
    out.push({ type, groupId, user, penalty: normalizePenalty(r.penalty) });
  }
  if (!out.length) throw new Error('Chọn ít nhất 1 tổ hoặc 1 nhân sự');
  if (out.length > MAX_VIOLATION_TARGETS) throw new Error(`Tối đa ${MAX_VIOLATION_TARGETS} tổ / nhân sự cho 1 vi phạm`);
  return out;
}

export function totalPenalty(list: { penalty: number | null }[]): number | null {
  return list.some((t) => t.penalty != null) ? list.reduce((s, t) => s + (t.penalty || 0), 0) : null;
}

/** "tổ Tầng 2, An, Bình" */
export function targetsLabel(list: { type: 'group' | 'user'; groupName?: string | null; user?: string | null }[]): string {
  return list.map((t) => (t.type === 'group' ? `tổ ${t.groupName || '(đã xoá)'}` : t.user || '')).filter(Boolean).join(', ');
}
