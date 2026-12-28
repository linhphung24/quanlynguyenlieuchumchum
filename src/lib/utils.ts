// yyyy-mm-dd theo giờ địa phương — toISOString() đổi sang UTC nên ở VN (UTC+7) bị lùi 1 ngày
export const toLocalDateStr = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`

export const todayStr = () => toLocalDateStr(new Date())

/** Nhận 'yyyy-mm-dd' hoặc mốc giờ ISO (đổi sang ngày theo giờ máy) */
export const fmtDate = (d: string) => {
  if (d.includes('T')) {
    const t = new Date(d)
    if (!isNaN(t.getTime())) return `${String(t.getDate()).padStart(2, '0')}/${String(t.getMonth() + 1).padStart(2, '0')}/${t.getFullYear()}`
  }
  const [y, m, dd] = d.split('-')
  return `${dd}/${m}/${y}`
}

export function parseDecimal(val: unknown, fallback: number = 0): number {
  if (val === null || val === undefined || val === '') return fallback;
  if (typeof val === 'number') return isNaN(val) ? fallback : val;
  let s = String(val).trim();
  if (!s) return fallback;

  // Xử lý chuỗi có chứa cả '.' và ','
  if (s.includes('.') && s.includes(',')) {
    const lastDot = s.lastIndexOf('.');
    const lastComma = s.lastIndexOf(',');
    if (lastComma > lastDot) {
      // Định dạng Việt Nam (1.250,5 -> 1250.5)
      s = s.replace(/\./g, '').replace(',', '.');
    } else {
      // Định dạng Quốc tế (1,250.5 -> 1250.5)
      s = s.replace(/,/g, '');
    }
  } else {
    // Chỉ có ',' hoặc chỉ có '.' -> đổi ',' thành '.'
    s = s.replace(',', '.');
  }

  const num = parseFloat(s);
  return isNaN(num) ? fallback : num;
}

export const fmtNum = (n: number | string | null | undefined, maxDecimals: number = 4) => {
  const num = parseDecimal(n, 0);
  return num.toLocaleString('vi-VN', { maximumFractionDigits: maxDecimals });
};

export const fmtTs = (ts: string) =>
  new Date(ts).toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' })

export const genCode = () =>
  'HD-' + Date.now().toString(36).toUpperCase().slice(-5)

export const initials = (name: string) =>
  name?.split(' ').map((w) => w[0]).join('').slice(0, 2).toUpperCase() || '?'

export const roleClass = (r: string) =>
  r === 'admin'
    ? 'bg-[#fde8e5] text-[#c0392b]'
    : r === 'manager'
    ? 'bg-[#ddeaf8] text-[#2563a8]'
    : 'bg-[#d4f5e3] text-[#1e7a4a]'

/** Tiền hiển thị: làm tròn LÊN tới đồng, không phần thập phân (bỏ sai số dấu phẩy động trước khi làm tròn). */
export const ceilMoney = (n: number | string | null | undefined): number => {
  const v = Number(n) || 0;
  const r = v >= 0 ? Math.ceil(v - 1e-6) : -Math.ceil(-v - 1e-6);
  return r === 0 ? 0 : r;
};

/** Số tiền dạng 1.234.567 (đã làm tròn lên). */
export const fmtVnd = (n: number | string | null | undefined) => ceilMoney(n).toLocaleString('vi-VN');

export const fmtPrice = (n: number) =>
  !n ? '—' : fmtVnd(n) + ' ₫'

export function xlsxDateToStr(val: unknown): string | null {
  if (!val && val !== 0) return null
  if (val instanceof Date) {
    const y = val.getFullYear()
    const m = String(val.getMonth() + 1).padStart(2, '0')
    const d = String(val.getDate()).padStart(2, '0')
    return `${y}-${m}-${d}`
  }
  const s = String(val).trim()
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s
  const dmy = s.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/)
  if (dmy) return `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`
  if (/^\d+(\.\d+)?$/.test(s)) {
    const d = new Date(Math.round((parseFloat(s) - 25569) * 86400 * 1000))
    return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`
  }
  return null
}

export function safeHeaderValue(val: string | null | undefined, fallback: string = ''): string {
  if (!val) return fallback;
  try {
    return encodeURIComponent(String(val).trim());
  } catch {
    return fallback;
  }
}
