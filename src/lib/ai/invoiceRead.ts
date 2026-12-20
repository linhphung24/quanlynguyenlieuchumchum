/**
 * Đọc ảnh hóa đơn / phiếu giao hàng của nhà cung cấp → phiếu nhập kho NHÁP.
 * Cần model đọc được ảnh (Gemini / OpenAI) — DeepSeek không đọc ảnh.
 * 1) Lưu ảnh (giữ cạnh dài 2400px: thu nhỏ quá làm AI đọc sai chữ nhỏ ở đầu / cuối hóa đơn)
 * 2) AI chép các dòng hàng nguyên văn (tên, SL, ĐVT, đơn giá, thành tiền) + NCC, số HĐ, ngày
 * 3) Server ghép tên hàng với danh mục Products (suggestProducts) và NCC với danh sách Suppliers
 * Không lưu phiếu: người dùng kiểm tra từng dòng trong form rồi mới bấm lưu (server kiểm tra như nhập tay).
 */
import { executeQuery } from '@/lib/db';
import { normalizeProductName, suggestProducts } from '@/lib/productMatch';
import { AiError, callAI, parseJsonLoose } from './client';
import { getAiSettings } from './settings';

export interface ReadLine {
  rawName: string;
  qty: number;
  unit: string;
  price: number;
  amount: number | null;
  productId: number | null;
  productName: string | null;
  productUnit: string | null;
  score: number;
  candidates: { id: number; name: string; unit: string; score: number }[];
  warning: string | null;
}

export interface InvoiceReadResult {
  imageUrl: string;
  supplierName: string;
  supplierId: number | null;
  supplierTaxCode: string;
  invoiceNo: string;
  invoiceDate: string | null;
  lines: ReadLine[];
  totalOnInvoice: number | null;
  totalOfLines: number;
  notes: string[];
}

const RULES = `Bạn đọc ảnh hóa đơn / phiếu giao hàng / phiếu xuất kho của NHÀ CUNG CẤP nguyên vật liệu làm bánh (tiếng Việt, có thể viết tay).
Chỉ trả về JSON:
{"supplierName": string, "supplierTaxCode": string, "invoiceNo": string, "invoiceDate": "YYYY-MM-DD"|null,
 "lines": [{"name": string, "qty": number, "unit": string, "price": number, "amount": number|null}],
 "total": number|null, "readable": boolean, "notes": string[]}
Quy tắc:
- Chép tên hàng NGUYÊN VĂN như trên hóa đơn (kể cả quy cách, thương hiệu), mỗi dòng hàng 1 phần tử. Bỏ dòng cộng, thuế, chiết khấu tổng.
- "qty", "price" (đơn giá), "amount" (thành tiền) là số, đơn vị đồng (bỏ dấu chấm phân cách nghìn: "1.250.000" = 1250000; "125k" = 125000).
- Thiếu đơn giá nhưng có thành tiền và số lượng → price = amount / qty. Không đọc được số → 0 và ghi vào "notes".
- "total": tổng tiền thanh toán ghi trên hóa đơn (sau thuế), không có → null.
- Ngày dạng dd/mm/yyyy → đổi sang YYYY-MM-DD. Không đọc được → null.
- Ảnh không phải hóa đơn / quá mờ → "readable": false, lines rỗng, giải thích trong "notes".
- KHÔNG bịa dòng hàng hoặc con số không có trên ảnh.`;

const MAX_LINES = 80;

export async function readSupplierInvoice(
  file: { data: Buffer; name: string; mime: string },
  user: string
): Promise<InvoiceReadResult> {
  const s = await getAiSettings();
  if (!s.invoiceRead) throw new AiError('Tính năng đọc ảnh hóa đơn đang tắt');
  if (!/^image\/(jpeg|png|webp)$/i.test(file.mime)) throw new AiError('Chỉ nhận ảnh JPG / PNG / WebP (ảnh HEIC của iPhone: chụp màn hình hoặc đổi sang JPG)');
  if (file.data.length > 15 * 1024 * 1024) throw new AiError('Ảnh quá lớn (tối đa 15 MB)');

  const { saveUpload } = await import('@/lib/chat/files');
  const stored = await saveUpload(file.data, file.name || 'hoa-don.jpg', file.mime, { compress: { maxSide: 2400, quality: 85 } });
  const dataUrl = `data:${stored.mime};base64,${stored.data.toString('base64')}`;

  const r = await callAI({
    feature: 'invoice_read',
    user,
    vision: true,
    json: true,
    temperature: 0,
    maxTokens: 4000,
    timeoutMs: 60000,
    messages: [
      { role: 'system', content: RULES },
      {
        role: 'user',
        content: [
          { type: 'text', text: 'Đọc hóa đơn trong ảnh.' },
          { type: 'image_url', image_url: { url: dataUrl } },
        ],
      },
    ],
  });
  const j = parseJsonLoose<any>(r.content);
  if (!j) throw new AiError('AI trả về dữ liệu không đọc được, thử lại', 502);

  const [products, suppliers] = await Promise.all([
    executeQuery<any>(`SELECT Id, Name, Unit FROM Products WHERE IsActive = 1`).then((rows) =>
      rows.map((p) => ({ Id: Number(p.Id), Name: String(p.Name || ''), Unit: String(p.Unit || '') }))
    ),
    executeQuery<any>(`SELECT Id, Name, ISNULL(TaxCode, '') AS TaxCode FROM Suppliers`).catch(() =>
      executeQuery<any>(`SELECT Id, Name, '' AS TaxCode FROM Suppliers`).catch(() => [])
    ),
  ]);

  const notes: string[] = Array.isArray(j.notes) ? j.notes.map((x: any) => String(x).slice(0, 200)).slice(0, 6) : [];
  if (j.readable === false && !notes.length) notes.push('Ảnh không đọc được — chụp lại rõ hơn, đủ sáng, thẳng góc');

  const lines: ReadLine[] = (Array.isArray(j.lines) ? j.lines : []).slice(0, MAX_LINES).flatMap((l: any): ReadLine[] => {
    const rawName = String(l?.name || '').trim().slice(0, 200);
    if (!rawName) return [];
    const qty = Math.max(0, Number(l?.qty) || 0);
    const amount = Number(l?.amount) > 0 ? Math.round(Number(l.amount)) : null;
    let price = Math.max(0, Number(l?.price) || 0);
    if (!price && amount && qty) price = Math.round(amount / qty);
    const sug = suggestProducts(rawName, products, 3, 0.3);
    const best = sug[0];
    const pick = best && best.score >= 0.6 ? best.item : null;
    let warning: string | null = null;
    if (!pick) warning = sug.length ? 'Chưa chắc hàng nào — chọn lại' : 'Không có trong danh mục — thêm sản phẩm hoặc chọn hàng khác';
    else if (amount && qty && price && Math.abs(qty * price - amount) > Math.max(1000, amount * 0.02)) warning = 'SL × đơn giá lệch thành tiền — kiểm tra lại';
    else if (pick.Unit && l?.unit && normalizeProductName(pick.Unit) !== normalizeProductName(String(l.unit)))
      warning = `ĐVT hóa đơn "${l.unit}" khác danh mục "${pick.Unit}" — quy đổi số lượng / đơn giá nếu cần`;
    return [
      {
        rawName,
        qty,
        unit: String(l?.unit || '').trim().slice(0, 30),
        price,
        amount,
        productId: pick ? pick.Id : null,
        productName: pick ? pick.Name : null,
        productUnit: pick ? pick.Unit : null,
        score: best ? Math.round(best.score * 100) / 100 : 0,
        candidates: sug.map((x) => ({ id: x.item.Id, name: x.item.Name, unit: x.item.Unit, score: Math.round(x.score * 100) / 100 })),
        warning,
      },
    ];
  });

  const supplierName = String(j.supplierName || '').trim().slice(0, 200);
  const taxCode = String(j.supplierTaxCode || '').replace(/\s/g, '').slice(0, 20);
  let supplier: any = taxCode ? suppliers.find((x: any) => x.TaxCode && String(x.TaxCode).replace(/\s/g, '') === taxCode) : null;
  if (!supplier && supplierName) {
    const n = normalizeProductName(supplierName);
    supplier =
      suppliers.find((x: any) => normalizeProductName(x.Name) === n) ||
      suggestProducts(supplierName, suppliers.map((x: any) => ({ ...x, Name: String(x.Name) })), 1, 0.6)[0]?.item ||
      null;
  }

  const totalOfLines = lines.reduce((a, l) => a + (l.amount ?? l.qty * l.price), 0);
  const totalOnInvoice = Number(j.total) > 0 ? Math.round(Number(j.total)) : null;
  if (totalOnInvoice && Math.abs(totalOnInvoice - totalOfLines) > Math.max(1000, totalOnInvoice * 0.01)) {
    notes.push(`Tổng các dòng (${Math.round(totalOfLines).toLocaleString('vi-VN')}đ) khác tổng trên hóa đơn (${totalOnInvoice.toLocaleString('vi-VN')}đ) — có thể do thuế / chiết khấu hoặc đọc sót dòng`);
  }
  const date = typeof j.invoiceDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(j.invoiceDate) ? j.invoiceDate : null;

  return {
    imageUrl: stored.path,
    supplierName: supplier ? String(supplier.Name) : supplierName,
    supplierId: supplier ? Number(supplier.Id) : null,
    supplierTaxCode: taxCode,
    invoiceNo: String(j.invoiceNo || '').trim().slice(0, 50),
    invoiceDate: date,
    lines,
    totalOnInvoice,
    totalOfLines: Math.round(totalOfLines),
    notes,
  };
}
