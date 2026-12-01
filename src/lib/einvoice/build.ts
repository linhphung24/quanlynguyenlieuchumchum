/**
 * Dựng dữ liệu hóa đơn meInvoice từ dòng hàng có giá ĐÃ GỒM thuế GTGT (thuần, không đụng DB — chạy được cả client).
 *
 * Cách tách thuế (theo thành tiền từng dòng, không theo đơn giá):
 *   - Thành tiền gốc (gồm thuế)      G = SL × đơn giá
 *   - Thành tiền phải trả (gồm thuế) F = G − giảm giá dòng − phần giảm giá cả đơn chia theo tỷ lệ
 *   - Trước thuế trước CK  = round(G / (1 + r))      → AmountOC, đơn giá = AmountOC / SL
 *   - Trước thuế sau CK    = round(F / (1 + r))      → AmountWithoutVATOC
 *   - Chiết khấu (trước thuế) = hiệu 2 số trên       → DiscountAmountOC
 *   - Tiền thuế            = F − trước thuế sau CK    → tổng hóa đơn luôn đúng bằng số khách trả
 */

export interface EInvoiceLineInput {
  name: string;
  unit?: string | null;
  code?: string | null;
  qty: number;
  /** Đơn giá đã gồm thuế */
  price: number;
  /** Giảm giá riêng dòng (đã gồm thuế), mặc định 0 */
  discount?: number;
}

export interface MisaInvoiceDetail {
  ItemType: number;
  SortOrder: number;
  LineNumber: number;
  ItemCode?: string;
  ItemName: string;
  UnitName: string;
  Quantity: number;
  UnitPrice: number;
  AmountOC: number;
  Amount: number;
  DiscountRate: number;
  DiscountAmountOC: number;
  DiscountAmount: number;
  AmountWithoutVATOC: number;
  AmountWithoutVAT: number;
  VATRateName: string;
  VATAmountOC: number;
  VATAmount: number;
}

export interface BuiltInvoice {
  details: MisaInvoiceDetail[];
  totals: {
    TotalSaleAmountOC: number;
    TotalSaleAmount: number;
    TotalDiscountAmountOC: number;
    TotalDiscountAmount: number;
    TotalAmountWithoutVATOC: number;
    TotalAmountWithoutVAT: number;
    TotalVATAmountOC: number;
    TotalVATAmount: number;
    TotalAmountOC: number;
    TotalAmount: number;
  };
  taxRateInfo: { VATRateName: string; AmountWithoutVATOC: number; VATAmountOC: number }[];
}

const round = (n: number, d = 0) => {
  const f = 10 ** d;
  return Math.round((n + Number.EPSILON) * f) / f;
};

/** Chia `amount` (số nguyên) theo tỷ lệ `weights`, phần dư làm tròn dồn vào phần tử lớn nhất → tổng khớp tuyệt đối. */
export function allocate(amount: number, weights: number[]): number[] {
  const total = weights.reduce((s, w) => s + w, 0);
  if (!total || !amount) return weights.map(() => 0);
  const parts = weights.map((w) => Math.round((amount * w) / total));
  const diff = amount - parts.reduce((s, p) => s + p, 0);
  if (diff) {
    let maxI = 0;
    weights.forEach((w, i) => {
      if (w > weights[maxI]) maxI = i;
    });
    parts[maxI] += diff;
  }
  return parts;
}

/**
 * @param lines       dòng hàng (giá gồm thuế)
 * @param totalToPay  tổng khách phải trả (gồm thuế). Nhỏ hơn tổng dòng = giảm giá cả đơn (chia đều theo tỷ lệ);
 *                    lớn hơn = phụ thu → thêm 1 dòng "Phụ thu".
 * @param vatRate     thuế suất %, vd 8
 */
export function buildInvoiceData(lines: EInvoiceLineInput[], totalToPay: number, vatRate: number): BuiltInvoice {
  const rows = lines
    .map((l) => ({ ...l, qty: Number(l.qty) || 0, price: Number(l.price) || 0, discount: Math.round(Number(l.discount) || 0) }))
    .filter((l) => l.qty > 0 && l.name.trim());
  if (!rows.length) throw new Error('Hóa đơn không có dòng hàng nào');

  const target = Math.round(Number(totalToPay) || 0);
  const gross = rows.map((l) => Math.round(l.qty * l.price));
  const after = rows.map((l, i) => Math.max(0, gross[i] - l.discount));
  const sumAfter = after.reduce((s, v) => s + v, 0);
  const extra = target - sumAfter;

  let finals = after;
  if (extra < 0) {
    const cut = allocate(-extra, after);
    finals = after.map((v, i) => v - cut[i]);
  } else if (extra > 0) {
    rows.push({ name: 'Phụ thu', unit: 'Lần', code: null, qty: 1, price: extra, discount: 0 });
    gross.push(extra);
    finals = [...after, extra];
  }
  if (finals.some((v) => v < 0)) throw new Error('Giảm giá lớn hơn tiền hàng');

  const k = 1 + vatRate / 100;
  const rateName = `${vatRate}%`;
  const details: MisaInvoiceDetail[] = rows.map((l, i) => {
    const netBefore = Math.round(gross[i] / k);
    const netAfter = Math.round(finals[i] / k);
    const disc = netBefore - netAfter;
    const vat = finals[i] - netAfter;
    return {
      // Món 0 đồng (tặng kèm) = hàng khuyến mại
      ItemType: gross[i] === 0 ? 2 : 1,
      SortOrder: i + 1,
      LineNumber: i + 1,
      ...(l.code ? { ItemCode: String(l.code).slice(0, 50) } : {}),
      ItemName: l.name.trim().slice(0, 500),
      UnitName: (l.unit || '').trim().slice(0, 50),
      Quantity: round(l.qty, 2),
      UnitPrice: round(netBefore / l.qty, 2),
      AmountOC: netBefore,
      Amount: netBefore,
      DiscountRate: netBefore ? round((disc / netBefore) * 100, 2) : 0,
      DiscountAmountOC: disc,
      DiscountAmount: disc,
      AmountWithoutVATOC: netAfter,
      AmountWithoutVAT: netAfter,
      VATRateName: rateName,
      VATAmountOC: vat,
      VATAmount: vat,
    };
  });

  const sum = (f: (d: MisaInvoiceDetail) => number) => details.reduce((s, d) => s + f(d), 0);
  const sale = sum((d) => d.AmountOC);
  const discount = sum((d) => d.DiscountAmountOC);
  const net = sum((d) => d.AmountWithoutVATOC);
  const vat = sum((d) => d.VATAmountOC);
  const total = net + vat;
  return {
    details,
    totals: {
      TotalSaleAmountOC: sale,
      TotalSaleAmount: sale,
      TotalDiscountAmountOC: discount,
      TotalDiscountAmount: discount,
      TotalAmountWithoutVATOC: net,
      TotalAmountWithoutVAT: net,
      TotalVATAmountOC: vat,
      TotalVATAmount: vat,
      TotalAmountOC: total,
      TotalAmount: total,
    },
    taxRateInfo: [{ VATRateName: rateName, AmountWithoutVATOC: net, VATAmountOC: vat }],
  };
}

/** Số thập phân hiển thị trên hóa đơn: SL 2 số, đơn giá 2 số, tiền 0 số (VND). */
export const OPTION_USER_DEFINED = {
  MainCurrency: 'VND',
  QuantityDecimalDigits: '2',
  UnitPriceOCDecimalDigits: '2',
  UnitPriceDecimalDigits: '2',
  AmountOCDecimalDigits: '0',
  AmountDecimalDigits: '0',
  CoefficientDecimalDigits: '2',
  ExchangRateDecimalDigits: '0',
};
