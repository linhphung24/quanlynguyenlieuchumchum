/** Quy tắc xử lý kiểm kê lệch — THUẦN (không import), dùng chung client + server. App: stocktake_review.dart. */
export type StocktakeAction = 'damaged' | 'lost' | 'found' | 'miscount';
export type StocktakeState = 'counting' | 'matched' | 'pending' | 'resolved';

export const STOCKTAKE_ACTION_LABELS: Record<StocktakeAction, string> = {
  damaged: 'Hỏng, vỡ chưa ghi huỷ',
  lost: 'Mất, thiếu',
  found: 'Nhập thiếu',
  miscount: 'Đếm sai, giữ nguyên kho',
};
export const STOCKTAKE_STATE_LABELS: Record<StocktakeState, string> = {
  counting: 'Chưa kiểm kê',
  matched: 'Khớp hết',
  pending: 'Lệch, chờ xử lý',
  resolved: 'Lệch, đã xử lý',
};

export interface StocktakeDiff {
  menuItemId: number | null;
  name: string;
  unit?: string;
  /** Tồn theo dữ liệu lúc chốt ca */
  qty: number;
  /** Số đếm thực tế */
  counted: number;
  /** counted − qty: âm = thiếu, dương = thừa */
  delta: number;
}
export interface StocktakeReviewLine extends StocktakeDiff {
  action: StocktakeAction;
  /** Giá bán lúc xử lý (gợi ý tiền khi ghi vi phạm) */
  price?: number;
}
export interface StocktakeReview {
  by: string;
  at: string;
  note: string;
  lines: StocktakeReviewLine[];
}

const round3 = (n: number) => Math.round(n * 1000) / 1000;

export function stocktakeDiffs(
  items: { name: string; qty: number; countedQty?: number | null; menuItemId?: number | null; unit?: string }[]
): StocktakeDiff[] {
  return items
    .filter((i) => i.countedQty != null)
    .map((i) => ({
      menuItemId: i.menuItemId ? Number(i.menuItemId) : null,
      name: i.name,
      unit: i.unit,
      qty: Number(i.qty),
      counted: Number(i.countedQty),
      delta: round3(Number(i.countedQty) - Number(i.qty)),
    }))
    .filter((d) => d.delta !== 0);
}

export function stocktakeState(items: Parameters<typeof stocktakeDiffs>[0], finished: boolean, review: unknown): StocktakeState {
  if (!finished) return 'counting';
  if (review) return 'resolved';
  return stocktakeDiffs(items).length ? 'pending' : 'matched';
}

export const actionsFor = (delta: number): StocktakeAction[] => (delta < 0 ? ['damaged', 'lost', 'miscount'] : ['found', 'miscount']);

/** Dòng kho thành phẩm của 1 món lệch (null = không đổi kho). Ghi PHẦN CHÊNH LỆCH, không đặt tồn bằng số đếm. */
export function movementOf(delta: number, action: StocktakeAction): { kind: 'waste' | 'adjust'; qty: number } | null {
  if (action === 'miscount' || !delta) return null;
  return { kind: action === 'damaged' ? 'waste' : 'adjust', qty: delta };
}

/** Mỗi món lệch phải có 1 cách xử lý hợp lệ. */
export function normalizeReviewLines(diffs: StocktakeDiff[], raw: unknown): StocktakeReviewLine[] {
  const list = Array.isArray(raw) ? raw : [];
  return diffs.map((d) => {
    const r = list.find((x: any) => (Number(x?.menuItemId) || null) === d.menuItemId && (d.menuItemId || x?.name === d.name)) as any;
    const action = actionsFor(d.delta).find((a) => a === r?.action);
    if (!action) throw new Error(`Chọn cách xử lý cho "${d.name}" (${d.delta > 0 ? 'thừa' : 'thiếu'} ${Math.abs(d.delta)})`);
    return { ...d, action };
  });
}
