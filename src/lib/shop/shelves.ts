/** Xếp món lên trang cửa hàng online (THUẦN): món nào hiện, món nào ở phần mở đầu, kệ nào trước. */

export interface ShelfItem {
  id: number;
  name: string;
  category: string;
  imageUrl: string | null;
  available: number;
  /** Đang hết vẫn đặt trước được */
  preorder?: boolean;
  units?: { id: number; photoUrl: string }[];
}

/** Khách đặt được ngay bây giờ (có sẵn hoặc đặt trước) — món khác không hiện trên trang */
export const isOrderable = (i: ShelfItem) => i.available > 0 || !!i.preorder;

/**
 * Món ở phần mở đầu: ưu tiên danh sách của tiệm, thiếu thì lấy thêm theo thứ tự danh mục, mỗi danh mục 1 món.
 * Có món lấy được hôm nay thì chỉ chọn món có sẵn (tiêu đề đang nói "cho hôm nay").
 */
export function pickHero<T extends ShelfItem>(items: T[], preferredIds: number[], count: number, stockOnly: boolean): T[] {
  // Bánh bán từng chiếc có kệ riêng và phải chọn theo ảnh → không đưa lên đây
  const pool = items.filter((i) => i.imageUrl && !i.units?.length && (stockOnly ? i.available > 0 : isOrderable(i)));
  const byId = new Map(pool.map((i) => [i.id, i]));
  const out: T[] = [];
  const add = (i?: T) => {
    if (i && out.length < count && !out.includes(i)) out.push(i);
  };
  preferredIds.forEach((id) => add(byId.get(id)));
  const used = new Set(out.map((i) => i.category));
  for (const i of pool) {
    if (used.has(i.category)) continue;
    used.add(i.category);
    add(i);
  }
  pool.forEach(add);
  return out;
}

/** Món có ảnh lên kệ, món chưa có ảnh vào danh sách gọn bên dưới */
export function splitShelf<T extends ShelfItem>(items: T[]): { photo: T[]; plain: T[] } {
  return { photo: items.filter((i) => i.imageUrl), plain: items.filter((i) => !i.imageUrl) };
}

/** Gom món đặt được theo danh mục, giữ thứ tự danh mục máy chủ đã xếp; danh mục bánh gato tách riêng */
export function groupShelves<T extends ShelfItem>(items: T[], cakeCategory: string): { cakes: T[]; shelves: { category: string; items: T[] }[] } {
  const cakes: T[] = [];
  const map = new Map<string, T[]>();
  for (const i of items) {
    if (!isOrderable(i)) continue;
    if (cakeCategory && i.category === cakeCategory) {
      cakes.push(i);
      continue;
    }
    if (!map.has(i.category)) map.set(i.category, []);
    map.get(i.category)!.push(i);
  }
  return { cakes, shelves: Array.from(map, ([category, list]) => ({ category, items: list })) };
}

/** Bỏ dấu + chữ thường để tìm món */
export const plainText = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/gi, 'd')
    .toLowerCase();
