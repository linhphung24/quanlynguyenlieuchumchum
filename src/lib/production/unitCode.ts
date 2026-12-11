/**
 * Mã tem dán TỪNG CHIẾC bánh bày tủ (FgUnits) — THUẦN, dùng chung client + server.
 * Dạng `U` + 7 chữ số Id (vd U0000123). Quét ở POS → ra đúng chiếc → thêm MÓN của chiếc đó (hóa đơn / kho vẫn theo mã món).
 */
export const UNIT_CODE_PREFIX = 'U';

export function unitBarcode(id: number) {
  return UNIT_CODE_PREFIX + String(Math.max(0, Math.floor(id))).padStart(7, '0');
}

/** Mã quét được là tem chiếc bánh → trả Id, không phải → null */
export function parseUnitBarcode(code: string): number | null {
  const m = /^U(\d{5,9})$/i.exec(String(code || '').trim());
  if (!m) return null;
  const id = Number(m[1]);
  return id > 0 ? id : null;
}

const TAG_RE = /\bU\d{7}\b/gi;

/** Các mã tem chiếc bánh ghi trong ghi chú dòng món POS (vd "Tem U0000123, U0000130") */
export function unitTagsIn(note: string | null | undefined): string[] {
  return Array.from(new Set((String(note || '').match(TAG_RE) || []).map((x) => x.toUpperCase())));
}

/** Thêm mã tem vào ghi chú dòng món (không trùng) */
export function addUnitTag(note: string | null | undefined, code: string): string {
  const tags = unitTagsIn(note);
  if (tags.includes(code.toUpperCase())) return String(note || '');
  const rest = String(note || '')
    .replace(/Tem\s*(U\d{7}(,\s*)?)+/gi, '')
    .trim();
  const tagText = `Tem ${[...tags, code.toUpperCase()].join(', ')}`;
  return (rest ? `${rest} · ${tagText}` : tagText).slice(0, 255);
}
