/**
 * Dán đơn dạng chữ (đơn sỉ từ Zalo / Excel, tin khách đặt bánh) → AI tách thành danh sách món + thông tin khách
 * để điền form Lên việc. CHỈ là bản nháp: người dùng xem / sửa rồi bấm lưu; server vẫn kiểm tra như nhập tay.
 */
import { AiError, callAI, parseJsonLoose } from './client';
import { getAiSettings } from './settings';
import { MenuCandidate, maskPhones, menuLines, nowLine, phonesInText, relevantMenu } from './chatAssist';

export interface ParsedTaskItem {
  menuItemId: number | null;
  name: string;
  qty: number;
  unit: string;
  price: number | null;
  note: string;
}

export interface ParsedTask {
  customerName: string;
  phone: string;
  address: string;
  delivery: 'pickup' | 'delivery' | null;
  dueAt: string | null;
  items: ParsedTaskItem[];
  cakeMessage: string;
  deposit: number | null;
  note: string;
  unmatched: string[];
  missing: string[];
}

const RULES = `Bạn đọc đơn hàng một tiệm bánh nhận được (chép từ Zalo, Excel hoặc ghi chú) và tách thành dữ liệu có cấu trúc.
Chỉ trả về MỘT object JSON đúng dạng:
{"customerName": string, "address": string, "delivery": "pickup"|"delivery"|null, "dueAt": "YYYY-MM-DDTHH:mm"|null,
 "items": [{"menuItemId": number|null, "name": string, "qty": number, "unit": string, "price": number|null, "note": string}],
 "cakeMessage": string, "deposit": number|null, "note": string, "missing": string[]}
Quy tắc:
- Mỗi món 1 dòng. "menuItemId" CHỈ lấy id trong danh sách "Món trong Menu bán" khi chắc chắn đúng món; không chắc → null và giữ nguyên tên như trong đơn.
- "qty" là số (vd "2 chục" = 20, "1 tá" = 12). "unit" là đơn vị trong đơn (hộp, cái, lốc, kg...), không có thì để "".
- "price" là đơn giá mỗi đơn vị nếu đơn có ghi giá, đổi sang đồng ("25k" = 25000); không ghi → null.
- "dueAt": giờ khách cần nhận / giao, giờ Việt Nam, tính theo "Bây giờ" ("mai 9h", "thứ 7"...). Không có → null; có ngày mà không giờ → 09:00.
- "delivery": "delivery" nếu có địa chỉ giao / nói ship, "pickup" nếu tự đến lấy, không rõ → null.
- "customerName": tên khách / đơn vị đặt (cửa hàng, quán...). Không có → "".
- "deposit": số tiền đã cọc / đã chuyển (đồng), không có → null.
- "note": yêu cầu thêm không thuộc trường nào (ngắn gọn). "missing": các thông tin quan trọng còn thiếu (vd "giờ nhận").
- KHÔNG bịa thông tin không có trong đơn.`;

const MAX_TEXT = 6000;

export async function parseTaskText(text: string, kind: string, user: string): Promise<ParsedTask> {
  const raw = String(text || '').trim();
  if (!raw) throw new AiError('Dán nội dung đơn vào trước');
  if (raw.length > MAX_TEXT) throw new AiError(`Nội dung quá dài (tối đa ${MAX_TEXT} ký tự) — chia làm nhiều lần`);
  const s = await getAiSettings();
  if (!s.taskParse) throw new AiError('Tính năng AI đọc đơn đang tắt');

  const { candidates } = await relevantMenu(raw, 80);
  const forAi = s.maskPhone ? maskPhones(raw) : raw;
  const r = await callAI({
    feature: 'task_parse',
    user,
    json: true,
    temperature: 0.1,
    maxTokens: 1500,
    messages: [
      { role: 'system', content: RULES },
      {
        role: 'user',
        content:
          `Bây giờ: ${nowLine()}\nLoại việc: ${kind === 'wholesale' ? 'đơn sỉ' : kind === 'order' ? 'bánh đặt' : kind}\n\n` +
          `Món trong Menu bán (có thể liên quan):\n${candidates.length ? menuLines(candidates, true).join('\n') : '(không tìm thấy món nào khớp)'}\n\n` +
          `Nội dung đơn:\n"""\n${forAi}\n"""`,
      },
    ],
  });
  const j = parseJsonLoose<any>(r.content);
  if (!j || typeof j !== 'object') throw new AiError('AI trả về dữ liệu không đọc được, thử lại', 502);

  const byId = new Map<number, MenuCandidate>(candidates.map((c) => [c.id, c]));
  const unmatched: string[] = [];
  const items: ParsedTaskItem[] = (Array.isArray(j.items) ? j.items : [])
    .slice(0, 60)
    .map((it: any): ParsedTaskItem | null => {
      const qty = Number(it?.qty);
      const name = String(it?.name || '').trim().slice(0, 150);
      if (!name || !(qty > 0)) return null;
      const m = byId.get(Number(it?.menuItemId));
      const price = Number(it?.price);
      if (!m) unmatched.push(name);
      return {
        menuItemId: m ? m.id : null,
        name: m ? m.name : name,
        qty: Math.round(qty * 100) / 100,
        unit: String(it?.unit || '').trim().slice(0, 30) || (m?.unit ?? ''),
        // Món trong menu: bánh đặt lấy giá menu khi đơn không ghi giá; đơn sỉ giữ giá ghi trong đơn (giá sỉ)
        price: price > 0 ? Math.round(price) : m && kind === 'order' ? m.price : null,
        note: String(it?.note || '').trim().slice(0, 200),
      };
    })
    .filter(Boolean) as ParsedTaskItem[];

  const due = typeof j.dueAt === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(j.dueAt) ? j.dueAt : null;
  const deposit = Number(j.deposit);
  return {
    customerName: String(j.customerName || '').trim().slice(0, 150),
    phone: phonesInText([raw])[0] || '',
    address: String(j.address || '').trim().slice(0, 300),
    delivery: j.delivery === 'delivery' || j.delivery === 'pickup' ? j.delivery : null,
    dueAt: due,
    items,
    cakeMessage: String(j.cakeMessage || '').trim().slice(0, 200),
    deposit: deposit > 0 ? Math.round(deposit) : null,
    note: String(j.note || '').trim().slice(0, 500),
    unmatched,
    missing: Array.isArray(j.missing) ? j.missing.map((x: any) => String(x).slice(0, 80)).slice(0, 8) : [],
  };
}
