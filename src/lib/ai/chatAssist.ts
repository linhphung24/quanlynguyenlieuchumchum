/**
 * Trợ lý AI cho Hộp thư chat:
 *  - suggestReply: soạn NHÁP tin trả lời (nhân viên sửa rồi mới gửi). Nhân viên gõ sẵn ý ngắn → AI viết lại cho lịch sự, đủ ý.
 *  - extractOrder: đọc hội thoại → điền sẵn form Tạo đơn (nhân viên kiểm tra rồi mới lưu).
 *
 * Tiết kiệm token: chỉ gửi ~40 tin gần nhất, chỉ các món / mẫu bánh KHỚP từ khoá khách nhắc (không gửi cả menu),
 * phần lời nhắc cố định đặt đầu để nhà cung cấp tự cache.
 * Riêng tư: SĐT trong hội thoại được che trước khi gửi (maskPhone); SĐT điền vào đơn lấy từ dữ liệu gốc trên server.
 * Không gửi: điểm tích luỹ, tổng chi tiêu, ghi chú nội bộ về khách.
 */
import { executeQuery, sql } from '@/lib/db';
import { getThreadContext, normalizePhone } from '@/lib/chat/store';
import { getThreadPhoneOrders } from '@/lib/chat/phoneOrders';
import { getShopItems } from '@/lib/shop/catalog';
import { getShopSettings } from '@/lib/shop/settings';
import { publicCakeCatalog } from '@/lib/shop/cakes';
import { getCompanyInfo } from '@/lib/services/companyInfoService';
import { normalizeProductName } from '@/lib/productMatch';
import { MAIN_STORE_ID } from '@/lib/stores';
import { AiMessage, AiError, callAI, parseJsonLoose } from './client';
import { AiSettings, DEFAULT_REPLY_STYLE, getAiSettings } from './settings';

const ORDER_STATUS_VI: Record<string, string> = {
  new: 'mới',
  confirmed: 'đã xác nhận',
  making: 'đang làm',
  delivering: 'đang giao',
  done: 'hoàn thành',
  cancelled: 'đã huỷ',
  paid: 'đã thanh toán',
};

const PHONE_RE = /(?:\+?84|0)(?:[\s.\-]?\d){8,10}/g;

export function maskPhones(s: string) {
  return s.replace(PHONE_RE, (m) => (m.replace(/\D/g, '').length >= 9 ? '[SĐT]' : m));
}

/** SĐT khách gõ trong hội thoại, tin mới nhất trước */
export function phonesInText(texts: string[]): string[] {
  const out: string[] = [];
  for (let i = texts.length - 1; i >= 0; i--) {
    for (const m of texts[i].match(PHONE_RE) || []) {
      const p = normalizePhone(m);
      if (p && p.length >= 10 && !out.includes(p)) out.push(p);
    }
  }
  return out;
}

function vnNow() {
  return new Date(Date.now() + 7 * 3600 * 1000);
}
const WEEKDAYS = ['Chủ nhật', 'Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7'];
const pad = (n: number) => String(n).padStart(2, '0');
function fmtVnTime(utc: Date | string) {
  const d = new Date(new Date(utc).getTime() + 7 * 3600 * 1000);
  return `${pad(d.getUTCDate())}/${pad(d.getUTCMonth() + 1)} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}
export function nowLine() {
  const d = vnNow();
  return `${WEEKDAYS[d.getUTCDay()]}, ${pad(d.getUTCDate())}/${pad(d.getUTCMonth() + 1)}/${d.getUTCFullYear()} ${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}`;
}
export const k = (n: number) => (n % 1000 === 0 ? `${n / 1000}k` : `${n.toLocaleString('vi-VN')}đ`);

// ───────────────────────── Dữ liệu ngữ cảnh ─────────────────────────

interface TranscriptMsg {
  dir: 'in' | 'out';
  text: string;
  at: string;
  sender: string | null;
}

async function loadTranscript(threadId: number, limit = 40): Promise<TranscriptMsg[]> {
  const rows = await executeQuery<any>(
    `SELECT TOP (@L) Direction, MsgType, Content, SenderName, SentAt
     FROM ChatMessages WHERE ThreadId = @T ORDER BY SentAt DESC, Id DESC`,
    { T: { type: sql.Int, value: threadId }, L: { type: sql.Int, value: limit } }
  );
  return rows
    .reverse()
    .filter((r) => r.MsgType !== 'call')
    .map((r) => {
      let text = String(r.Content || '').trim();
      if (r.MsgType === 'image') text = text ? `[ảnh] ${text}` : '[khách gửi ảnh]';
      else if (r.MsgType === 'sticker') text = '[nhãn dán]';
      else if (r.MsgType === 'file') text = text ? `[tệp] ${text}` : '[tệp đính kèm]';
      else if (!text) text = '[tin không phải chữ]';
      if (text.length > 600) text = text.slice(0, 600) + '…';
      return { dir: r.Direction === 'out' ? 'out' : 'in', text, at: r.SentAt, sender: r.SenderName || null } as TranscriptMsg;
    });
}

function transcriptText(msgs: TranscriptMsg[], s: AiSettings, isGroup: boolean, maxChars = 9000) {
  const lines = msgs.map((m) => {
    const who = m.dir === 'out' ? 'Tiệm' : isGroup && m.sender ? `Khách (${m.sender})` : 'Khách';
    return `[${fmtVnTime(m.at)}] ${who}: ${s.maskPhone ? maskPhones(m.text) : m.text}`;
  });
  // Bỏ tin cũ nhất nếu quá dài
  let total = lines.reduce((a, l) => a + l.length + 1, 0);
  while (lines.length > 4 && total > maxChars) total -= lines.shift()!.length + 1;
  return lines.join('\n');
}

function tokensOf(text: string): Set<string> {
  return new Set(normalizeProductName(text).split(' ').filter((w) => w.length > 1));
}

/** Giá khách nhắc: "220k", "250.000", "300 nghìn" → số đồng */
function pricesInText(text: string): Set<number> {
  const out = new Set<number>();
  for (const m of text.toLowerCase().matchAll(/(\d{2,3})\s*(k|nghìn|nghin|ngàn|ngan)\b/g)) out.add(Number(m[1]) * 1000);
  for (const m of text.matchAll(/(\d{2,3})[.,]000\b/g)) out.add(Number(m[1]) * 1000);
  return out;
}

export interface MenuCandidate {
  id: number;
  name: string;
  category: string;
  unit: string;
  price: number;
  available: number | null;
}

export async function relevantMenu(text: string, limit: number) {
  const [items, tracked] = await Promise.all([
    getShopItems(MAIN_STORE_ID),
    executeQuery<{ MenuItemId: number }>('SELECT DISTINCT MenuItemId FROM FgMovements WHERE Qty > 0 AND StoreId = @St', {
      St: { type: sql.Int, value: MAIN_STORE_ID },
    }).catch(() => []),
  ]);
  const trackedIds = new Set(tracked.map((r) => Number(r.MenuItemId)));
  const active = items.filter((i) => i.isActive && i.price > 0);
  const toks = tokensOf(text);
  const prices = pricesInText(text);
  const scored = active
    .map((i) => {
      const nameToks = Array.from(tokensOf(i.name));
      const catToks = Array.from(tokensOf(i.category));
      let score = nameToks.filter((t) => toks.has(t)).length * 2 + catToks.filter((t) => toks.has(t)).length;
      if (prices.has(i.price)) score += 2;
      return { i, score };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
  const candidates: MenuCandidate[] = scored.map(({ i }) => ({
    id: i.id,
    name: i.name,
    category: i.category,
    unit: i.unit,
    price: i.price,
    available: trackedIds.has(i.id) ? i.available : null,
  }));
  // Tóm tắt danh mục để AI biết tiệm bán gì (không liệt kê từng món)
  const cats = new Map<string, { n: number; min: number; max: number }>();
  for (const i of active) {
    const c = cats.get(i.category) || { n: 0, min: Infinity, max: 0 };
    c.n++;
    c.min = Math.min(c.min, i.price);
    c.max = Math.max(c.max, i.price);
    cats.set(i.category, c);
  }
  const catLines = Array.from(cats.entries()).map(([name, c]) => `${name}: ${c.n} món, ${c.min === c.max ? k(c.min) : `${k(c.min)}–${k(c.max)}`}`);
  return { candidates, catLines };
}

async function relevantCakes(text: string) {
  try {
    const cat = await publicCakeCatalog();
    const toks = tokensOf(text);
    const wantsCake = /sinh nhat|banh kem|gato|dat banh|banh cuoi|mau banh|tang/.test(normalizeProductName(text));
    const scored = cat.designs
      .map((d) => ({ d, score: Array.from(tokensOf(`${d.name} ${d.code}`)).filter((t) => toks.has(t)).length }))
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 6);
    const lines = scored.map(
      ({ d }) =>
        `- Mẫu "${d.name}"${d.code ? ` (${d.code})` : ''}: ${d.sizes.map((z: any) => `${z.label} ${k(Number(z.price) || 0)}`).join(', ')}` +
        (d.flavors?.length ? `; vị: ${d.flavors.join(', ')}` : '') +
        `; đặt trước ≥ ${d.leadDays} ngày`
    );
    const catLine =
      wantsCake && cat.categories.length
        ? `Danh mục bánh đặt theo mẫu trên web: ${cat.categories.map((c) => c.name).join(', ')} (giá từ ${k(Math.min(...cat.designs.map((d) => d.fromPrice)))})`
        : '';
    return { lines, catLine };
  } catch {
    return { lines: [] as string[], catLine: '' };
  }
}

async function shopBlock(s: AiSettings) {
  const [company, shop] = await Promise.all([getCompanyInfo(), getShopSettings().catch(() => null)]);
  const lines = [`Tên tiệm: ${shop?.name || company.Name}`];
  if (company.Address || shop?.address) lines.push(`Địa chỉ: ${shop?.address || company.Address}`);
  if (company.Phone || shop?.phone) lines.push(`Hotline: ${shop?.phone || company.Phone}`);
  if (shop) {
    lines.push(`Giờ nhận hàng trong ngày: ${shop.openTime}–${shop.closeTime}`);
    lines.push(
      shop.allowDelivery
        ? `Có giao hàng${shop.shippingFee > 0 ? `, phí ship cố định ${k(shop.shippingFee)}` : ', phí ship báo sau theo khoảng cách'}`
        : 'Không nhận giao hàng qua web (khách đến lấy)'
    );
    if (shop.cakeEnabled) {
      lines.push(
        `Bánh đặt theo mẫu: bánh ≤ ${k(shop.cakePriceThreshold)} cần chuẩn bị ${shop.cakeLeadHoursSmall} tiếng, bánh lớn hơn ${shop.cakeLeadHoursLarge} tiếng; nhận bánh ${shop.cakePickupFrom}–${shop.cakePickupTo}`
      );
    }
  }
  if (s.shopInfo.trim()) lines.push('', 'Thông tin / chính sách tiệm tự ghi:', s.shopInfo.trim());
  return lines.join('\n');
}

async function ordersBlock(threadId: number) {
  try {
    const data = await getThreadPhoneOrders(threadId, 8);
    if (!data?.orders.length) return '';
    const lines = data.orders.slice(0, 5).map((o) => {
      const items = o.Items.map((i) => `${i.qty}× ${i.name}`).join(', ');
      const when = o.DeliveryAt ? `, nhận ${fmtVnTime(o.DeliveryAt)}` : '';
      const step = o.Task && !o.Task.finished && o.Task.step ? `, bếp: ${o.Task.step}` : '';
      const money = o.Total ? `, tổng ${k(o.Total)}${o.Deposit ? `, đã cọc ${k(o.Deposit)}` : ''}` : '';
      return `- ${o.OrderCode} (${o.Source === 'pos' ? 'mua tại quầy' : ORDER_STATUS_VI[o.Status] || o.Status}${when}${step}): ${items}${money}`;
    });
    return lines.join('\n');
  } catch {
    return '';
  }
}

async function loadThread(threadId: number) {
  const t = await getThreadContext(threadId);
  if (!t) throw new AiError('Không tìm thấy hội thoại', 404);
  return t;
}

export function menuLines(c: MenuCandidate[], withId: boolean) {
  return c.map(
    (m) =>
      `- ${withId ? `[id ${m.id}] ` : ''}${m.name} (${m.category}${m.unit ? `, ${m.unit}` : ''}): ${k(m.price)}` +
      (m.available === null ? '' : m.available > 0 ? `, còn ${m.available} sẵn` : ', HẾT hàng bán sẵn')
  );
}

// ───────────────────────── Gợi ý trả lời ─────────────────────────

const SUGGEST_RULES = `Bạn là nhân viên chăm sóc khách hàng của một tiệm bánh, đang trả lời khách qua Messenger / Zalo.
Quy tắc:
- Chỉ dùng thông tin trong mục "Dữ liệu tiệm", "Món liên quan", "Đơn của khách". KHÔNG bịa giá, món, tồn kho, khuyến mãi, chính sách, giờ giao.
- Thiếu thông tin hoặc không chắc → nói sẽ kiểm tra và báo lại khách ngay, hoặc hỏi lại khách cho rõ.
- "còn N sẵn" là số bánh bán sẵn trong tủ lúc này; bánh đặt làm theo yêu cầu không phụ thuộc số này.
- Không tự ý xác nhận đã nhận tiền / đã chốt đơn nếu dữ liệu không ghi.
- Không gửi đường link, không nhắc tới AI hay "hệ thống".
- Viết tiếng Việt có dấu, tự nhiên như người thật nhắn tin. Chỉ trả về đúng nội dung tin nhắn, không giải thích, không đặt trong ngoặc kép.`;

export async function suggestReply(threadId: number, user: string, opts: { draft?: string; hint?: string } = {}) {
  const s = await getAiSettings();
  if (!s.enabled || !s.chatSuggest) throw new AiError('Tính năng gợi ý trả lời bằng AI đang tắt');
  const t = await loadThread(threadId);
  const msgs = await loadTranscript(threadId);
  if (!msgs.some((m) => m.dir === 'in')) throw new AiError('Khách chưa nhắn gì để trả lời');

  const recentIn = msgs.filter((m) => m.dir === 'in').slice(-12).map((m) => m.text).join('\n');
  const draft = (opts.draft || '').trim().slice(0, 1500);
  const [shop, menu, cakes, orders] = await Promise.all([
    shopBlock(s),
    relevantMenu(`${recentIn}\n${draft}`, 25),
    relevantCakes(`${recentIn}\n${draft}`),
    ordersBlock(threadId),
  ]);

  const system = `${SUGGEST_RULES}\nCách xưng hô / giọng văn: ${s.replyStyle.trim() || DEFAULT_REPLY_STYLE}\n\n## Dữ liệu tiệm\n${shop}`;
  const ctx: string[] = [`Bây giờ: ${nowLine()} (giờ Việt Nam)`];
  ctx.push(`## Các nhóm hàng tiệm bán\n${menu.catLines.join('\n') || '(chưa có)'}`);
  if (menu.candidates.length) ctx.push(`## Món liên quan tới tin khách\n${menuLines(menu.candidates, false).join('\n')}`);
  if (cakes.catLine || cakes.lines.length) ctx.push(`## Bánh đặt theo mẫu\n${[cakes.catLine, ...cakes.lines].filter(Boolean).join('\n')}`);
  if (orders) ctx.push(`## Đơn của khách (theo SĐT / hội thoại)\n${orders}`);
  ctx.push(`## Hội thoại (cũ → mới)\n${transcriptText(msgs, s, !!String(t.PlatformUserId || '').startsWith('g:'))}`);

  let ask = 'Soạn tin nhắn tiếp theo của tiệm để trả lời khách.';
  if (draft) ask = `Nhân viên muốn trả lời ý sau, hãy viết lại thành tin nhắn lịch sự, đủ ý, GIỮ ĐÚNG mọi thông tin nhân viên đưa (giá, giờ, số lượng):\n"""${draft}"""`;
  if (opts.hint) ask += `\nYêu cầu thêm của nhân viên: ${String(opts.hint).slice(0, 300)}`;
  ctx.push(`## Việc cần làm\n${ask}`);

  const messages: AiMessage[] = [
    { role: 'system', content: system },
    { role: 'user', content: ctx.join('\n\n') },
  ];
  const r = await callAI({ feature: 'chat_suggest', user, refId: threadId, messages, maxTokens: 500, temperature: 0.5 });
  const reply = r.content.replace(/^["“]|["”]$/g, '').trim();
  return { reply, costUsd: r.costUsd };
}

// ───────────────────────── Tách đơn từ hội thoại ─────────────────────────

const ORDER_RULES = `Bạn đọc hội thoại giữa tiệm bánh và khách, trích thông tin ĐƠN HÀNG khách muốn đặt (đơn gần nhất đang bàn).
Trả về DUY NHẤT một object JSON đúng mẫu:
{
  "customerName": string|null,      // tên người nhận / người đặt nếu khách nói, không đoán từ tên tài khoản
  "address": string|null,           // địa chỉ giao hàng
  "deliveryMethod": "pickup"|"delivery"|null,
  "deliveryDate": "YYYY-MM-DD"|null, // quy đổi "mai", "thứ 7", "20/12"... theo ngày hiện tại
  "deliveryTime": "HH:mm"|null,      // 24 giờ: "9h30 sáng" = "09:30", "3h chiều" = "15:00"
  "items": [ { "menuItemId": number|null, "name": string, "qty": number, "price": number|null, "note": string } ],
  "cakeMessage": string|null,       // chữ viết / in trên bánh, giữ nguyên văn khách gửi
  "deposit": number|null,           // số tiền khách nói đã chuyển cọc (đồng), không có thì null
  "note": string|null,              // yêu cầu khác cho bếp: vị, màu, nến, ít ngọt...
  "missing": string[]               // thông tin còn thiếu để chốt đơn, vd "giờ nhận", "địa chỉ"
}
Quy tắc:
- Món: nếu khớp một món trong "Danh sách món" thì điền đúng menuItemId của món đó; không khớp thì menuItemId = null, name = mô tả khách yêu cầu, price = giá tiệm đã báo trong hội thoại (nếu có).
- "note" của từng món: size, vị, kiểu trang trí của riêng món đó.
- Không bịa; thông tin không có thì để null. Số tiền ghi bằng đồng (220k = 220000).`;

export interface ExtractedOrder {
  customerName: string | null;
  phone: string | null;
  address: string | null;
  deliveryMethod: 'pickup' | 'delivery' | null;
  /** "YYYY-MM-DDTHH:mm" giờ VN (đúng định dạng ô datetime-local) */
  deliveryAt: string | null;
  items: { menuItemId: number | null; name: string; qty: number; price: number; note: string }[];
  cakeMessage: string | null;
  deposit: number | null;
  note: string | null;
  missing: string[];
}

const str = (v: unknown, max = 500) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);

export async function extractOrder(threadId: number, user: string): Promise<ExtractedOrder> {
  const s = await getAiSettings();
  if (!s.enabled || !s.chatOrder) throw new AiError('Tính năng tạo đơn bằng AI đang tắt');
  const t = await loadThread(threadId);
  const msgs = await loadTranscript(threadId, 60);
  if (!msgs.some((m) => m.dir === 'in')) throw new AiError('Hội thoại chưa có tin nhắn của khách');

  const allText = msgs.map((m) => m.text).join('\n');
  const menu = await relevantMenu(allText, 40);
  const ctx = [
    `Ngày giờ hiện tại: ${nowLine()} (giờ Việt Nam)`,
    `## Danh sách món (chỉ các món có thể liên quan)\n${menuLines(menu.candidates, true).join('\n') || '(không có món nào khớp)'}`,
    `## Hội thoại (cũ → mới)\n${transcriptText(msgs, s, !!String(t.PlatformUserId || '').startsWith('g:'), 12000)}`,
  ].join('\n\n');

  const r = await callAI({
    feature: 'chat_order',
    user,
    refId: threadId,
    json: true,
    temperature: 0.1,
    maxTokens: 900,
    messages: [
      { role: 'system', content: ORDER_RULES },
      { role: 'user', content: ctx },
    ],
  });
  const j = parseJsonLoose<any>(r.content);
  if (!j || typeof j !== 'object') throw new AiError('AI trả về sai định dạng, thử lại', 502);

  // Món: chỉ nhận menuItemId nằm trong danh sách đã gửi; giá lấy theo menu (không tin giá AI cho món trong menu)
  const byId = new Map(menu.candidates.map((m) => [m.id, m]));
  const items = (Array.isArray(j.items) ? j.items : [])
    .slice(0, 30)
    .map((it: any) => {
      const id = Number(it?.menuItemId);
      const m = Number.isInteger(id) ? byId.get(id) : undefined;
      const qty = Math.max(1, Math.min(999, Math.round(Number(it?.qty) || 1)));
      const aiPrice = Math.max(0, Math.round(Number(it?.price) || 0));
      return {
        menuItemId: m ? m.id : null,
        name: m ? m.name : str(it?.name, 200) || 'Bánh theo yêu cầu',
        qty,
        price: m ? m.price : aiPrice,
        note: str(it?.note, 300) || '',
      };
    });

  // SĐT: AI chỉ thấy "[SĐT]" → lấy SĐT khách gõ gần nhất, rồi SĐT liên hệ
  const inTexts = msgs.filter((m) => m.dir === 'in').map((m) => m.text);
  const phone = phonesInText(inTexts)[0] || normalizePhone(t.ContactPhone) || null;

  let deliveryAt: string | null = null;
  const date = str(j.deliveryDate, 10);
  if (date && /^\d{4}-\d{2}-\d{2}$/.test(date)) {
    const time = str(j.deliveryTime, 5);
    deliveryAt = `${date}T${time && /^\d{2}:\d{2}$/.test(time) ? time : '09:00'}`;
  }
  const method = j.deliveryMethod === 'delivery' || j.deliveryMethod === 'pickup' ? j.deliveryMethod : null;
  const deposit = Number(j.deposit);

  return {
    customerName: str(j.customerName, 150),
    phone,
    address: str(j.address, 300),
    deliveryMethod: method,
    deliveryAt,
    items,
    cakeMessage: str(j.cakeMessage, 200),
    deposit: Number.isFinite(deposit) && deposit > 0 ? Math.round(deposit) : null,
    note: str(j.note, 500),
    missing: (Array.isArray(j.missing) ? j.missing : []).map((x: any) => str(x, 80)).filter(Boolean).slice(0, 8) as string[],
  };
}
