// Dò tên sản phẩm gần giống — dùng chung client (import Excel) và server (đối chiếu tồn kho).
// Chỉ để GỢI Ý cho người dùng chọn, không tự gộp: điểm cao vẫn có thể sai (vd "Bột mochi" ~ "Bột cacao").

export function normalizeProductName(name: string): string {
  return (name || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function tokens(name: string): Set<string> {
  return new Set(normalizeProductName(name).split(' ').filter((w) => w.length > 1));
}

export interface NameSuggestion<T> {
  item: T;
  score: number;
}

export function suggestProducts<T extends { Name: string }>(
  name: string,
  products: T[],
  limit = 3,
  minScore = 0.4
): NameSuggestion<T>[] {
  const norm = normalizeProductName(name);
  const t = tokens(name);
  if (!t.size) return [];

  const scored: NameSuggestion<T>[] = [];
  for (const p of products) {
    if (normalizeProductName(p.Name) === norm) {
      scored.push({ item: p, score: 1 });
      continue;
    }
    const u = tokens(p.Name);
    let inter = 0;
    t.forEach((w) => {
      if (u.has(w)) inter++;
    });
    const score = inter / Math.max(t.size, u.size);
    if (score >= minScore) scored.push({ item: p, score });
  }
  return scored.sort((a, b) => b.score - a.score).slice(0, limit);
}
