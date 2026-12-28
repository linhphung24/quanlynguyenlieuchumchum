'use client';

import React from 'react';
import { fmtVnd } from '@/lib/utils';

// Bộ giao diện dùng chung (phong cách C "Đậm & rõ", chốt 16/12/2026):
// nền be #f4efe8, khối trắng bo tròn, chữ nâu đậm #1a0f07, nút chính nâu đậm, điểm nhấn cam #c8773a,
// ô KPI số to + tô màu theo nghĩa (cam/vàng/đỏ/xanh), tiêu đề bảng gạch chân đậm — không emoji, không gradient.

const INK = 'text-[#1a0f07]';

export const inputCls =
  'h-9 bg-white border border-[#ddd0c1] rounded-lg px-3 text-[13px] text-[#1a0f07] placeholder-[#a8968a] focus:outline-none focus:border-[#c8773a] focus:ring-2 focus:ring-[#c8773a]/20';
export const fieldCls =
  'w-full h-9 bg-white border border-[#ddd0c1] rounded-lg px-3 text-[13px] text-[#1a0f07] placeholder-[#a8968a] focus:outline-none focus:border-[#c8773a] focus:ring-2 focus:ring-[#c8773a]/20 disabled:bg-[#f7f2ec] disabled:text-[#7a6656]';
export const textareaCls =
  'w-full bg-white border border-[#ddd0c1] rounded-lg px-3 py-2 text-[13px] text-[#1a0f07] placeholder-[#a8968a] focus:outline-none focus:border-[#c8773a] focus:ring-2 focus:ring-[#c8773a]/20';
export const labelCls = 'block text-xs font-semibold text-[#5b4a3b] mb-1';
export const btnPrimary =
  'h-9 px-4 bg-[#1a0f07] hover:bg-[#3a2616] text-white text-[13px] font-bold whitespace-nowrap rounded-lg flex items-center justify-center gap-1.5 transition-colors disabled:opacity-40 disabled:pointer-events-none';
/** Nút nhấn mạnh màu cam — dùng cho hành động "tiền / duyệt" nổi bật nhất trang (tối đa 1). */
export const btnAccent =
  'h-9 px-4 bg-[#c8773a] hover:bg-[#b0652d] text-white text-[13px] font-bold whitespace-nowrap rounded-lg flex items-center justify-center gap-1.5 transition-colors disabled:opacity-40 disabled:pointer-events-none';
export const btnSecondary =
  'h-9 px-3.5 bg-white hover:bg-[#f7f2ec] text-[#1a0f07] border border-[#d6c7b6] text-[13px] font-semibold whitespace-nowrap rounded-lg flex items-center justify-center gap-1.5 transition-colors disabled:opacity-40 disabled:pointer-events-none';
export const btnDanger =
  'h-9 px-3.5 bg-white hover:bg-[#fbd9d6] text-[#1a0f07] hover:text-[#8c1d16] border border-[#d6c7b6] hover:border-[#f0aaa4] text-[13px] font-semibold whitespace-nowrap rounded-lg flex items-center justify-center gap-1.5 transition-colors disabled:opacity-40 disabled:pointer-events-none';
export const btnIcon =
  'h-9 w-9 shrink-0 bg-white hover:bg-[#f7f2ec] text-[#5b4a3b] border border-[#d6c7b6] rounded-lg flex items-center justify-center transition-colors disabled:opacity-40';
export const rowIconBtn = 'p-1.5 rounded-md text-[#7a6656] hover:text-[#1a0f07] hover:bg-[#f4efe8] transition-colors';
export const rowIconBtnDanger = 'p-1.5 rounded-md text-[#7a6656] hover:text-[#8c1d16] hover:bg-[#fbd9d6] transition-colors';

export const toolbarCls = 'px-4 md:px-5 py-3 bg-[#f4efe8] flex flex-wrap items-center justify-between gap-3';
export const pageCls = `flex flex-col h-[calc(100vh-4rem)] bg-[#f4efe8] ${INK} overflow-y-auto md:overflow-hidden`;
/** Khung cuộn của bảng: máy tính cuộn trong khung, điện thoại cả trang cùng cuộn. */
export const tableWrapCls = 'flex-none md:flex-1 overflow-x-auto md:overflow-auto custom-scrollbar bg-white md:[&_tr>*:first-child]:pl-5';
export const tfootCls = 'sticky bottom-0 bg-[#faf6f1] border-t border-[#ddd0c1]';
export const theadCls = 'sticky top-0 bg-white text-[#5b4a3b] border-b-2 border-[#1a0f07] z-10 text-[11px] uppercase tracking-wide';
export const thCls = 'px-3 py-2.5 font-bold';
export const tdCls = 'px-3 py-2.5';
export const selectedRowCls = 'bg-[#fdf1e4] shadow-[inset_4px_0_0_#c8773a]';
/** Khối nội dung trắng bo tròn trên nền be (bọc bảng / form). */
export const cardCls = 'bg-white rounded-2xl overflow-hidden';

export const fmtMoney = (n: number) => fmtVnd(n);
export const fmtQty = (n: number) => Number(n || 0).toLocaleString('vi-VN', { maximumFractionDigits: 4 });

export function Divider() {
  return <div className="h-6 w-px bg-[#ddd0c1] mx-1" />;
}

export function KpiGrid({ children, cols = 4 }: { children: React.ReactNode; cols?: 2 | 3 | 4 | 5 | 6 }) {
  const colCls = { 2: 'md:grid-cols-2', 3: 'md:grid-cols-3', 4: 'md:grid-cols-4', 5: 'md:grid-cols-3 xl:grid-cols-5', 6: 'md:grid-cols-3 lg:grid-cols-6' }[cols];
  return <div className={`grid grid-cols-2 ${colCls} gap-3 px-4 md:px-5 pb-3 bg-[#f4efe8]`}>{children}</div>;
}

export type KpiVariant = 'plain' | 'accent' | 'warn' | 'danger' | 'good';
// Nền ô KPI theo nghĩa; không truyền variant thì tự suy từ màu chữ `tone` (rose/red → đỏ, amber/orange → vàng, emerald/green → xanh)
const KPI_VARIANTS: Record<KpiVariant, { box: string; label: string; value: string }> = {
  plain: { box: 'bg-white', label: 'text-[#5b4a3b]', value: INK },
  accent: { box: 'bg-[#c8773a]', label: 'text-white/90', value: 'text-white' },
  warn: { box: 'bg-[#ffe7c7]', label: 'text-[#6b3a10]', value: 'text-[#6b3a10]' },
  danger: { box: 'bg-[#fbd9d6]', label: 'text-[#8c1d16]', value: 'text-[#8c1d16]' },
  good: { box: 'bg-[#dcefe2]', label: 'text-[#1f5e3a]', value: 'text-[#1f5e3a]' },
};
function variantFromTone(tone?: string): KpiVariant {
  if (!tone) return 'plain';
  if (/rose|red/.test(tone)) return 'danger';
  if (/amber|orange|c8773a|a35f2c/.test(tone)) return 'warn';
  if (/emerald|green/.test(tone)) return 'good';
  return 'plain';
}

export function Kpi({
  label,
  value,
  hint,
  tone,
  variant,
  active,
  onClick,
}: {
  label: string;
  value: React.ReactNode;
  hint?: React.ReactNode;
  /** Màu chữ cũ (vd 'text-rose-600') — giờ dùng để suy ra nền ô */
  tone?: string;
  variant?: KpiVariant;
  active?: boolean;
  onClick?: () => void;
}) {
  // Số dài (tiền từ 9 chữ số) thu nhỏ để không tràn khỏi ô khi màn hẹp
  const len = typeof value === 'string' ? value.length : 0;
  const size = len >= 15 ? 'text-[17px] md:text-lg xl:text-2xl 2xl:text-[28px]' : len >= 10 ? 'text-xl md:text-lg xl:text-2xl 2xl:text-[28px]' : 'text-2xl md:text-[28px]';
  const v = KPI_VARIANTS[variant ?? variantFromTone(tone)];
  // Lớp ép kiểu '!' trong tone cũ (vd '!text-sm' cho giá trị dài) vẫn áp cho dòng số
  const force = (tone || '').split(/\s+/).filter((c) => c.startsWith('!')).join(' ');
  const body = (
    <>
      <p className={`text-xs font-semibold ${v.label}`}>
        {label}
        {onClick && <span aria-hidden> →</span>}
      </p>
      <p className={`mt-0.5 ${size} font-extrabold tracking-tight leading-tight tabular-nums ${v.value} ${force}`}>{value}</p>
      {hint && <p className={`text-xs mt-0.5 opacity-90 ${v.label}`}>{hint}</p>}
    </>
  );
  const base = `flex flex-col justify-start text-left rounded-2xl px-4 py-3.5 min-w-0 ${v.box}`;
  if (!onClick) return <div className={base}>{body}</div>;
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={!!active}
      className={`${base} transition-shadow ${active ? 'ring-[3px] ring-[#1a0f07]' : 'hover:ring-2 hover:ring-[#1a0f07]/15'}`}
    >
      {body}
    </button>
  );
}

export type BadgeTone = 'neutral' | 'green' | 'red' | 'amber' | 'blue';
const BADGE_TONES: Record<BadgeTone, string> = {
  neutral: 'text-[#5b4a3b] bg-[#f1e9df]',
  green: 'text-[#1f5e3a] bg-[#dcefe2]',
  red: 'text-[#8c1d16] bg-[#fbd9d6]',
  amber: 'text-[#6b3a10] bg-[#ffe7c7]',
  blue: 'text-[#1e4a7a] bg-[#dde9f6]',
};

export function Badge({ tone = 'neutral', children, title }: { tone?: BadgeTone; children: React.ReactNode; title?: string }) {
  return (
    <span title={title} className={`inline-block px-2 py-0.5 rounded-md text-xs font-bold whitespace-nowrap ${BADGE_TONES[tone]}`}>
      {children}
    </span>
  );
}

export function Spinner({ label = 'Đang tải...' }: { label?: string }) {
  return (
    <div className="flex items-center justify-center gap-2 text-[#7a6656]">
      <span className="w-4 h-4 border-2 border-[#ddd0c1] border-t-[#c8773a] rounded-full animate-spin" />
      <span>{label}</span>
    </div>
  );
}

/**
 * Ô tìm kiếm: gõ xong bấm Enter hoặc nút "Tìm" mới tìm (KHÔNG tìm theo từng ký tự).
 * `onChange` chỉ được gọi khi người dùng xác nhận (Enter / nút Tìm / nút xoá).
 * Kích thước: `size="touch"` cho màn hình POS cảm ứng (cao 44px).
 */
export function SearchInput({
  value,
  onChange,
  placeholder,
  onEnter,
  className = 'w-56',
  size = 'sm',
  autoFocus,
}: {
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
  onEnter?: (v: string) => void;
  className?: string;
  size?: 'sm' | 'touch';
  autoFocus?: boolean;
}) {
  const [draft, setDraft] = React.useState(value);
  React.useEffect(() => { setDraft(value); }, [value]);

  const commit = (v: string) => {
    const next = v.trim();
    setDraft(next);
    if (next !== value) onChange(next);
    onEnter?.(next);
  };

  const touch = size === 'touch';
  const box = touch
    ? 'h-11 bg-white border border-[#ddd0c1] rounded-l-xl px-3 text-sm text-[#1a0f07] placeholder-[#a8968a] focus:outline-none focus:border-[#c8773a]'
    : 'h-9 bg-white border border-[#ddd0c1] rounded-l-lg px-3 text-[13px] text-[#1a0f07] placeholder-[#a8968a] focus:outline-none focus:border-[#c8773a]';
  const btn = touch
    ? 'h-11 px-4 rounded-r-xl text-sm'
    : 'h-9 px-3 rounded-r-lg text-[13px]';
  const pending = draft.trim() !== value;
  const full = /\bw-full\b/.test(className);

  return (
    <div className={`flex items-stretch ${full ? 'w-full' : ''}`}>
      <div className={`relative ${full ? 'flex-1 min-w-0' : ''}`}>
        <span className="absolute left-2 top-1/2 -translate-y-1/2 text-slate-400 pointer-events-none">
          <Icon name="search" size={touch ? 16 : 14} />
        </span>
        <input
          type="text"
          value={draft}
          autoFocus={autoFocus}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') { e.preventDefault(); commit(draft); }
            else if (e.key === 'Escape' && draft) { e.preventDefault(); commit(''); }
          }}
          placeholder={placeholder}
          title="Gõ từ khoá rồi bấm Enter để tìm"
          className={`${box} ${touch ? 'pl-8' : 'pl-7'} ${draft ? 'pr-7' : ''} ${className}`}
        />
        {draft && (
          <button
            type="button"
            onClick={() => commit('')}
            title="Xoá tìm kiếm"
            className="absolute right-1.5 top-1/2 -translate-y-1/2 p-0.5 text-slate-400 hover:text-slate-600"
          >
            <Icon name="x" size={12} />
          </button>
        )}
      </div>
      <button
        type="button"
        onClick={() => commit(draft)}
        title="Tìm kiếm (Enter)"
        className={`${btn} -ml-px border font-bold transition-colors ${
          pending
            ? 'bg-[#1a0f07] border-[#1a0f07] text-white hover:bg-[#3a2616]'
            : 'bg-white border-[#ddd0c1] text-[#5b4a3b] hover:bg-[#f7f2ec]'
        }`}
      >
        Tìm
      </button>
    </div>
  );
}

// Khung hộp thoại: nền mờ + hộp trắng, header 1 dòng + nút đóng
export function Modal({
  title,
  subtitle,
  onClose,
  children,
  footer,
  width = 'max-w-lg',
}: {
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  onClose: () => void;
  children: React.ReactNode;
  footer?: React.ReactNode;
  width?: string;
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#1a0f07]/50 p-4">
      <div className={`bg-white text-[#1a0f07] w-full ${width} rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[92vh]`}>
        <div className="px-5 py-3.5 border-b border-[#efe6db] flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-base font-extrabold text-[#1a0f07] truncate">{title}</h2>
            {subtitle && <p className="text-xs text-[#7a6656] truncate">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            title="Đóng"
            className="h-9 w-9 shrink-0 rounded-lg text-[#5b4a3b] hover:bg-[#f4efe8] hover:text-[#1a0f07] flex items-center justify-center"
          >
            <Icon name="x" />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto custom-scrollbar">{children}</div>
        {footer && <div className="px-5 py-3 border-t border-[#efe6db] bg-[#faf6f1] flex flex-wrap items-center justify-end gap-2">{footer}</div>}
      </div>
    </div>
  );
}

// Icon đơn sắc (stroke = currentColor), không dùng thư viện ngoài
const ICON_PATHS = {
  plus: ['M12 5v14', 'M5 12h14'],
  minus: ['M5 12h14'],
  dots: ['M5 11.2a.8.8 0 1 0 0 1.6a.8.8 0 1 0 0-1.6z', 'M12 11.2a.8.8 0 1 0 0 1.6a.8.8 0 1 0 0-1.6z', 'M19 11.2a.8.8 0 1 0 0 1.6a.8.8 0 1 0 0-1.6z'],
  edit: ['M4 20h4L19 9l-4-4L4 16z', 'M13 7l4 4'],
  trash: ['M4 7h16', 'M9 7V4h6v3', 'M6 7l1 13h10l1-13'],
  x: ['M6 6l12 12', 'M18 6L6 18'],
  check: ['M5 12l5 5L20 7'],
  undo: ['M9 14L4 9l5-5', 'M4 9h11a5 5 0 0 1 0 10h-3'],
  print: ['M7 9V3h10v6', 'M7 17H4v-7h16v7h-3', 'M7 14h10v7H7z'],
  download: ['M12 3v12', 'M7 10l5 5 5-5', 'M4 15v5h16v-5'],
  upload: ['M12 15V3', 'M7 8l5-5 5 5', 'M4 15v5h16v-5'],
  import: ['M12 3v12', 'M7 10l5 5 5-5', 'M4 19h16'],
  export: ['M12 15V3', 'M7 8l5-5 5 5', 'M4 19h16'],
  refresh: ['M20 11a8 8 0 1 0-2.3 5.7', 'M20 4v7h-7'],
  search: ['M11 4a7 7 0 1 0 0 14a7 7 0 1 0 0-14z', 'M20 20l-4-4'],
  save: ['M5 4h11l3 3v13H5z', 'M8 4v5h7V4', 'M8 20v-6h8v6'],
  lock: ['M6 11h12v9H6z', 'M8 11V8a4 4 0 0 1 8 0v3'],
  unlock: ['M6 11h12v9H6z', 'M8 11V8a4 4 0 0 1 7.5-2'],
  book: ['M4 4h11a3 3 0 0 1 3 3v13H7a3 3 0 0 1-3-3z', 'M4 17a3 3 0 0 1 3-3h11'],
  pay: ['M3 7h18v10H3z', 'M3 10h18', 'M7 14h3'],
  link: ['M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1', 'M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1'],
  send: ['M4 12l16-8-6 16-3-7z', 'M11 13l9-9'],
  copy: ['M8 8h12v12H8z', 'M4 16V4h12'],
  eye: ['M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z', 'M12 9a3 3 0 1 0 0 6a3 3 0 1 0 0-6z'],
  key: ['M8 11a5 5 0 1 0 0 10a5 5 0 1 0 0-10z', 'M11.5 12.5L20 4', 'M17 7l3 3'],
  user: ['M12 4a4 4 0 1 0 0 8a4 4 0 1 0 0-8z', 'M4 20a8 8 0 0 1 16 0'],
  calendar: ['M4 6h16v14H4z', 'M4 10h16', 'M8 3v4', 'M16 3v4'],
  alert: ['M12 4l9 16H3z', 'M12 10v4', 'M12 17h0'],
  info: ['M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18z', 'M12 11v6', 'M12 7h0'],
  calc: ['M6 3h12v18H6z', 'M9 7h6', 'M9 12h0', 'M12 12h0', 'M15 12h0', 'M9 16h0', 'M12 16h0', 'M15 16h0'],
  chevronDown: ['M6 9l6 6 6-6'],
  chevronRight: ['M9 6l6 6-6 6'],
  filter: ['M4 5h16l-6 8v6l-4-2v-4z'],
  image: ['M4 5h16v14H4z', 'M4 16l5-5 4 4 3-3 4 4', 'M15 9h0'],
  settings: ['M12 9a3 3 0 1 0 0 6a3 3 0 1 0 0-6z', 'M12 2v3', 'M12 19v3', 'M2 12h3', 'M19 12h3', 'M5 5l2 2', 'M17 17l2 2', 'M5 19l2-2', 'M17 7l2-2'],
  bell: ['M6 16V11a6 6 0 0 1 12 0v5l2 2H4z', 'M10 20a2 2 0 0 0 4 0'],
  // Menu bên trái
  dashboard: ['M4 4h7v9H4z', 'M13 4h7v5h-7z', 'M13 11h7v9h-7z', 'M4 15h7v5H4z'],
  box: ['M12 3l8 4.5v9L12 21l-8-4.5v-9z', 'M4 7.5l8 4.5 8-4.5', 'M12 12v9'],
  tag: ['M3 12V4h8l9 9-8 8z', 'M7.5 7.5h0'],
  clipboard: ['M8 4h8v3H8z', 'M6 5H5v16h14V5h-1', 'M9 12h6', 'M9 16h4'],
  chart: ['M4 20V4', 'M4 20h16', 'M8 16v-5', 'M12 16V8', 'M16 16v-3'],
  trend: ['M4 17l5-5 4 4 7-8', 'M15 8h5v5'],
  wheat: ['M12 21V9', 'M12 13c-3 0-4-2-4-4 3 0 4 2 4 4z', 'M12 13c3 0 4-2 4-4-3 0-4 2-4 4z', 'M12 8c-2 0-3-2-3-4 2 0 3 2 3 4z', 'M12 8c2 0 3-2 3-4-2 0-3 2-3 4z'],
  grid: ['M4 4h7v7H4z', 'M13 4h7v7h-7z', 'M4 13h7v7H4z', 'M13 13h7v7h-7z'],
  list: ['M9 6h11', 'M9 12h11', 'M9 18h11', 'M4 6h0', 'M4 12h0', 'M4 18h0'],
  truck: ['M3 6h11v10H3z', 'M14 10h4l3 3v3h-7', 'M7 19a2 2 0 1 0 0-4a2 2 0 1 0 0 4z', 'M17 19a2 2 0 1 0 0-4a2 2 0 1 0 0 4z'],
  building: ['M5 21V4h10v17', 'M15 9h4v12', 'M3 21h18', 'M9 8h2', 'M9 12h2', 'M9 16h2'],
  receipt: ['M6 3h12v18l-3-2-3 2-3-2-3 2z', 'M9 8h6', 'M9 12h6', 'M9 16h3'],
  einvoice: ['M6 3h12v18l-3-2-3 2-3-2-3 2z', 'M9 8h6', 'M9.5 13l1.8 1.8 3.2-3.3'],
  wallet: ['M4 7h15v12H4z', 'M4 7l11-3v3', 'M15 13h2'],
  card: ['M3 6h18v12H3z', 'M3 10h18', 'M7 15h4'],
  folder: ['M3 6h6l2 2h10v11H3z'],
  clock: ['M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18z', 'M12 7v5l3 2'],
  users: ['M9 5a3.5 3.5 0 1 0 0 7a3.5 3.5 0 1 0 0-7z', 'M2 20a7 7 0 0 1 14 0', 'M16 5.5a3.5 3.5 0 0 1 0 6.5', 'M18 14a6 6 0 0 1 4 6'],
  history: ['M4 12a8 8 0 1 0 2.3-5.7', 'M4 4v4h4', 'M12 8v4l3 2'],
  store: ['M4 9l1.5-5h13L20 9', 'M4 9h16v2a3 3 0 0 1-6 0 3 3 0 0 1-4 0 3 3 0 0 1-6 0z', 'M5 13v8h14v-8', 'M10 21v-5h4v5'],
  star: ['M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z'],
  chair: ['M7 3h10v8H7z', 'M5 11h14v3H5z', 'M7 14v7', 'M17 14v7'],
  bank: ['M3 10l9-6 9 6', 'M5 10v8', 'M10 10v8', 'M14 10v8', 'M19 10v8', 'M3 20h18'],
  cash: ['M3 7h18v10H3z', 'M12 9.5a2.5 2.5 0 1 0 0 5a2.5 2.5 0 1 0 0-5z', 'M6 12h0', 'M18 12h0'],
  coffee: ['M5 9h11v6a5 5 0 0 1-5 5h-1a5 5 0 0 1-5-5z', 'M16 11h2a2 2 0 0 1 0 4h-2', 'M9 3v3', 'M12 3v3'],
  chat: ['M4 5h16v11H9l-5 4z'],
  clip: ['M20 11l-8.5 8.5a5 5 0 0 1-7-7L13 4a3.4 3.4 0 0 1 4.8 4.8L9.5 17a1.7 1.7 0 0 1-2.4-2.4L14.5 7.2'],
  pin: ['M12 21s7-6.5 7-12a7 7 0 1 0-14 0c0 5.5 7 12 7 12z', 'M12 6.5a2.5 2.5 0 1 0 0 5a2.5 2.5 0 1 0 0-5z'],
  plug: ['M9 3v5', 'M15 3v5', 'M6 8h12v3a6 6 0 0 1-12 0z', 'M12 17v4'],
  logout: ['M14 4h5v16h-5', 'M10 8l-4 4 4 4', 'M6 12h10'],
  flow: ['M5 4h6v5H5z', 'M13 15h6v5h-6z', 'M8 9v3h8v3'],
  arrowRight: ['M5 12h14', 'M13 6l6 6-6 6'],
  arrowUp: ['M12 19V5', 'M6 11l6-6 6 6'],
  arrowDown: ['M12 5v14', 'M6 13l6 6 6-6'],
  camera: ['M4 8h4l2-3h4l2 3h4v11H4z', 'M12 10a3.5 3.5 0 1 0 0 7a3.5 3.5 0 1 0 0-7z'],
  // POS
  qr: ['M4 4h6v6H4z', 'M14 4h6v6h-6z', 'M4 14h6v6H4z', 'M14 14h2v2h-2z', 'M18 18h2v2h-2z', 'M14 18h2', 'M18 14h2'],
  monitor: ['M3 4h18v12H3z', 'M8 20h8', 'M12 16v4'],
  maximize: ['M4 9V4h5', 'M20 9V4h-5', 'M4 15v5h5', 'M20 15v5h-5'],
  bag: ['M5 8h14l-1 12H6z', 'M9 8V6a3 3 0 0 1 6 0v2'],
  phone: ['M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z'],
  note: ['M5 4h14v16H5z', 'M8 8h8', 'M8 12h8', 'M8 16h5'],
  gift: ['M4 10h16v10H4z', 'M3 7h18v3H3z', 'M12 7v13', 'M12 7c-2-3-5-3-5-1s3 1 5 1z', 'M12 7c2-3 5-3 5-1s-3 1-5 1z'],
  percent: ['M19 5L5 19', 'M7 5a2 2 0 1 0 0 4a2 2 0 1 0 0-4z', 'M17 15a2 2 0 1 0 0 4a2 2 0 1 0 0-4z'],
  move: ['M5 9l-3 3 3 3', 'M19 9l3 3-3 3', 'M2 12h20'],
  scan: ['M4 8V4h4', 'M20 8V4h-4', 'M4 16v4h4', 'M20 16v4h-4', 'M7 12h10'],
  cake: ['M4 13h16v7H4z', 'M6 13v-3h12v3', 'M12 10V7', 'M12 4.5h0', 'M4 16.5c2 1 4 1 5.3 0s4-1 5.4 0 3.3 1 5.3 0'],
  layers: ['M12 3l9 5-9 5-9-5z', 'M3 13l9 5 9-5'],
};

export type IconName = keyof typeof ICON_PATHS;

export function Icon({ name, size = 14 }: { name: IconName; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {ICON_PATHS[name].map((d) => (
        <path key={d} d={d} />
      ))}
    </svg>
  );
}
