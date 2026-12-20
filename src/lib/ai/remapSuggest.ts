/**
 * AI gợi ý gán lại "hàng ngoài danh mục" (dòng tồn đầu kỳ / chứng từ chưa có ProductId) vào sản phẩm có sẵn.
 * Chỉ gợi ý — người dùng vẫn chọn và bấm "Gán lại" (productRemapService kiểm tra như cũ).
 */
import { executeQuery } from '@/lib/db';
import { normalizeProductName, suggestProducts } from '@/lib/productMatch';
import { AiError, callAI, parseJsonLoose } from './client';
import { getAiSettings } from './settings';

interface Prod {
  Id: number;
  Code: string;
  Name: string;
  Unit: string;
  Category: string;
  CostPrice: number;
}

export interface RemapPick {
  Id: number;
  Code: string;
  Name: string;
  Unit: string;
  confidence: number;
  reason: string;
}

const RULES = `Bạn giúp kế toán kho tiệm bánh ghép một tên hàng bị nhập sai / viết khác về đúng sản phẩm trong danh mục nguyên vật liệu.
Chỉ trả về JSON: {"matches": [{"id": number, "confidence": number, "reason": string}], "noMatch": boolean, "note": string}
- Tối đa 3 kết quả, xếp từ khả năng cao nhất. "id" CHỈ lấy trong danh sách ứng viên.
- "confidence" 0–100. Chỉ ≥ 80 khi chắc là CÙNG một hàng (chỉ khác cách viết, viết tắt, thiếu dấu, thêm quy cách / thương hiệu).
- Cùng loại nhưng khác hàng (vd "Bột mochi" và "Bột cacao", "Kem whipping Anchor" và "Kem whipping Rich") là KHÁC hàng → confidence thấp.
- Chú ý đơn vị tính và đơn giá: đơn giá lệch rất nhiều có thể là nhập theo thùng / bao — nêu trong "reason".
- Không có ứng viên phù hợp → "noMatch": true, giải thích ngắn trong "note" (vd nên thêm sản phẩm mới).
- "reason" tiếng Việt, 1 câu ngắn.`;

export async function suggestRemap(
  input: { fromName: string; unit?: string; qty?: number; value?: number },
  user: string
): Promise<{ picks: RemapPick[]; noMatch: boolean; note: string }> {
  const fromName = String(input.fromName || '').trim();
  if (!fromName) throw new AiError('Thiếu tên hàng cần gán');
  const s = await getAiSettings();
  if (!s.remapSuggest) throw new AiError('Tính năng AI gợi ý gán sản phẩm đang tắt');

  const products = (
    await executeQuery<any>(`SELECT Id, Code, Name, Unit, Category, ISNULL(CostPrice, 0) AS CostPrice FROM Products WHERE IsActive = 1`)
  ).map((r) => ({ Id: Number(r.Id), Code: r.Code || '', Name: r.Name || '', Unit: r.Unit || '', Category: r.Category || '', CostPrice: Number(r.CostPrice) || 0 })) as Prod[];

  // Ứng viên: điểm chữ trùng (ngưỡng thấp) + hàng có chung ít nhất 1 từ ≥ 3 ký tự
  const scored = suggestProducts(fromName, products, 25, 0.15).map((x) => x.item);
  const words = normalizeProductName(fromName)
    .split(' ')
    .filter((w) => w.length >= 3);
  const extra = products.filter((p) => !scored.includes(p) && words.some((w) => normalizeProductName(p.Name).split(' ').includes(w)));
  const candidates = [...scored, ...extra].slice(0, 40);
  if (!candidates.length) return { picks: [], noMatch: true, note: 'Không có sản phẩm nào có chữ gần giống trong danh mục.' };

  const unitPrice = input.qty && input.value ? Math.round(input.value / input.qty) : null;
  const r = await callAI({
    feature: 'remap_suggest',
    user,
    json: true,
    temperature: 0.1,
    maxTokens: 500,
    messages: [
      { role: 'system', content: RULES },
      {
        role: 'user',
        content:
          `Tên hàng cần gán: "${fromName}"` +
          (input.unit ? `, đơn vị: ${input.unit}` : '') +
          (unitPrice ? `, đơn giá trung bình: ${unitPrice.toLocaleString('vi-VN')}đ` : '') +
          `\n\nỨng viên trong danh mục:\n` +
          candidates
            .map((p) => `- [id ${p.Id}] ${p.Name} (mã ${p.Code || '—'}, ${p.Category}, ĐVT ${p.Unit}${p.CostPrice ? `, giá vốn ${Math.round(p.CostPrice).toLocaleString('vi-VN')}đ` : ''})`)
            .join('\n'),
      },
    ],
  });
  const j = parseJsonLoose<any>(r.content);
  if (!j) throw new AiError('AI trả về dữ liệu không đọc được, thử lại', 502);
  const byId = new Map(candidates.map((p) => [p.Id, p]));
  const seen = new Set<number>();
  const picks: RemapPick[] = [];
  for (const m of Array.isArray(j.matches) ? j.matches : []) {
    const p = byId.get(Number(m?.id));
    if (!p || seen.has(p.Id)) continue;
    seen.add(p.Id);
    picks.push({
      Id: p.Id,
      Code: p.Code,
      Name: p.Name,
      Unit: p.Unit,
      confidence: Math.max(0, Math.min(100, Math.round(Number(m?.confidence) || 0))),
      reason: String(m?.reason || '').slice(0, 200),
    });
    if (picks.length >= 3) break;
  }
  return { picks, noMatch: !!j.noMatch && !picks.length, note: String(j.note || '').slice(0, 300) };
}
