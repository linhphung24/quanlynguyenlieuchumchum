/**
 * Kích thước nút cho màn POS CẢM ỨNG: vùng chạm tối thiểu 44px (khuyến nghị Apple/Google), chữ ≥ 14px,
 * khoảng cách giữa các nút ≥ 8px để không chạm nhầm. Dùng cho mọi màn bán hàng / chốt ca / sửa đơn.
 */
export const tBtn =
  'min-h-11 px-4 rounded-xl text-sm font-bold flex items-center justify-center gap-2 select-none touch-manipulation transition-colors active:scale-[0.98] disabled:opacity-40 disabled:pointer-events-none';
export const tBtnPrimary = `${tBtn} bg-[#c8773a] hover:bg-[#b0652d] active:bg-[#9a5826] text-white`;
export const tBtnSecondary = `${tBtn} bg-white hover:bg-slate-50 active:bg-slate-100 text-slate-900 border border-slate-300`;
/** Nút nâu đậm (phong cách C) — thao tác chính không phải thu tiền: Lưu, Mở ca, Xác nhận… */
export const tBtnDark = `${tBtn} bg-[#1a0f07] hover:bg-[#3a2616] active:bg-black text-white`;
export const tBtnDanger = `${tBtn} bg-white hover:bg-rose-50 active:bg-rose-100 text-rose-700 border border-rose-300`;
/** Nút vuông chỉ có icon / dấu (+ − ✕) */
export const tIconBtn =
  'h-11 w-11 shrink-0 rounded-xl flex items-center justify-center text-lg font-bold select-none touch-manipulation transition-colors active:scale-95 disabled:opacity-40';
export const tInput =
  'h-11 px-3 rounded-xl border border-slate-300 bg-white text-base text-slate-900 placeholder-slate-400 focus:outline-none focus:border-[#c8773a] focus:ring-2 focus:ring-[#c8773a]/20';
/** Nút chọn (chip) — đang chọn / không chọn */
export const tChip = (active: boolean) =>
  `min-h-11 px-4 rounded-xl text-sm font-bold border select-none touch-manipulation transition-colors active:scale-[0.98] ${
    active ? 'bg-[#1a0f07] border-[#1a0f07] text-white' : 'bg-white border-slate-300 text-slate-900 hover:bg-slate-50'
  }`;
