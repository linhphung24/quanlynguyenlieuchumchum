// Tìm kiếm không phân biệt hoa thường và dấu tiếng Việt — dùng chung client + server.
// Gõ "cong", "con", "CÔNG" đều ra "CÔNG TY".

/** Chữ thường, bỏ dấu, đ → d. Giữ nguyên số và ký hiệu (mã phiếu có dấu "-"). */
export function foldText(s: string | null | undefined): string {
  return (s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/đ/g, 'd');
}

/** Từ khoá có nằm trong 1 trong các trường không. Từ khoá trống = khớp hết. */
export function matchText(query: string, ...fields: (string | null | undefined)[]): boolean {
  const q = foldText(query).trim();
  return !q || fields.some((f) => foldText(f).includes(q));
}

/**
 * Thay cho LIKE ở mọi câu SQL tìm theo từ khoá: `Name ${AI_LIKE} @Search`.
 * CSDL mặc định phân biệt dấu. KHÔNG dùng Vietnamese_CI_AI: bảng mã đó coi "ng", "th", "ch" là 1 chữ
 * ("con" không ra "CÔNG") và đ khác d.
 */
export const AI_LIKE = 'COLLATE Latin1_General_100_CI_AI LIKE';

export interface SuggestOption {
  value: string;
  /** Dòng phụ dưới tên (mã, đơn vị tính, SĐT...) — cũng tìm được theo dòng này */
  hint?: string;
}

const MAX_ROWS = 50;

/** Lọc gợi ý: bỏ dấu, khớp mọi từ; tên bắt đầu bằng từ khoá lên trước. */
export function filterSuggestions(options: SuggestOption[], text: string): SuggestOption[] {
  const q = foldText(text).trim();
  if (!q) return options.slice(0, MAX_ROWS);
  const words = q.split(/\s+/);
  const found: { o: SuggestOption; rank: number }[] = [];
  for (const o of options) {
    const name = foldText(o.value);
    const all = `${name} ${foldText(o.hint)}`;
    if (words.every((w) => all.includes(w))) found.push({ o, rank: name.startsWith(q) ? 0 : name.includes(q) ? 1 : 2 });
  }
  return found
    .sort((a, b) => a.rank - b.rank)
    .slice(0, MAX_ROWS)
    .map((x) => x.o);
}
