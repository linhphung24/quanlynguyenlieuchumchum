/**
 * Gọi AI qua chuẩn "chat completions" (OpenAI) — DeepSeek / Gemini / OpenAI / server tương thích.
 * Mọi lần gọi: kiểm tra bật + hạn mức chi phí ngày + giới hạn lượt / người → gọi (timeout) → ghi AiUsageLog.
 * AI chỉ tạo BẢN NHÁP — nơi gọi không được tự ghi dữ liệu nghiệp vụ khi chưa có người xác nhận.
 */
import { AiSettings, getAiSettings, logAiUsage, todayUsage } from './settings';

export type AiContentPart = { type: 'text'; text: string } | { type: 'image_url'; image_url: { url: string } };

export interface AiToolCall {
  id: string;
  type: 'function';
  function: { name: string; arguments: string };
}

export interface AiMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  /** Chuỗi, hoặc mảng phần (chữ + ảnh data URL) cho model đọc ảnh */
  content: string | AiContentPart[] | null;
  tool_calls?: AiToolCall[];
  tool_call_id?: string;
}

export interface AiTool {
  type: 'function';
  function: { name: string; description: string; parameters: Record<string, unknown> };
}

export interface AiCallOptions {
  feature: string;
  user: string;
  refId?: number | null;
  messages: AiMessage[];
  json?: boolean;
  maxTokens?: number;
  temperature?: number;
  timeoutMs?: number;
  /** Dùng cấu hình này thay vì đọc DB (nút "Kiểm tra kết nối" trước khi lưu) */
  settings?: AiSettings;
  /** Bỏ qua hạn mức (kiểm tra kết nối) */
  skipLimits?: boolean;
  /** Hàm cho AI gọi (function calling) — có thì kết quả có thể là `toolCalls` thay vì nội dung */
  tools?: AiTool[];
  /** Có ảnh → dùng model đọc ảnh (cấu hình vision*), khoá vision trống thì dùng cấu hình chính */
  vision?: boolean;
}

export class AiError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

export interface AiResult {
  content: string;
  inputTokens: number;
  cachedTokens: number;
  outputTokens: number;
  costUsd: number;
  durationMs: number;
  /** AI muốn gọi hàm (chỉ khi truyền `tools`) */
  toolCalls?: AiToolCall[];
  /** Tin của AI để đưa lại vào hội thoại khi gọi hàm */
  message?: AiMessage;
}

function cost(s: AiSettings, input: number, cached: number, output: number) {
  const miss = Math.max(0, input - cached);
  return (miss * s.priceInput + cached * s.priceCached + output * s.priceOutput) / 1_000_000;
}

async function post(url: string, apiKey: string, body: any, timeoutMs: number) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
      body: JSON.stringify(body),
      signal: ctl.signal,
      cache: 'no-store',
    });
    const text = await res.text();
    let data: any = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      /* không phải JSON */
    }
    return { status: res.status, data, text };
  } catch (e: any) {
    if (e?.name === 'AbortError') throw new AiError('AI phản hồi quá lâu, thử lại sau', 504);
    throw new AiError('Không kết nối được máy chủ AI: ' + (e?.message || e), 502);
  } finally {
    clearTimeout(t);
  }
}

function describeHttpError(status: number, data: any, text: string) {
  const msg = data?.error?.message || data?.message || text?.slice(0, 200) || `HTTP ${status}`;
  if (status === 401 || status === 403) return `Khoá API không hợp lệ hoặc không có quyền (${msg})`;
  if (status === 402) return 'Tài khoản AI hết tiền — nạp thêm ở trang nhà cung cấp';
  if (status === 429) return 'AI đang quá tải / vượt giới hạn tần suất, thử lại sau ít phút';
  return `AI báo lỗi: ${msg}`;
}

/** Cấu hình dùng cho lần gọi: model đọc ảnh nếu `vision` và đã nhập khoá riêng. */
function effective(base: AiSettings, vision?: boolean): AiSettings {
  if (!vision || !base.visionApiKey) return base;
  return { ...base, provider: base.visionProvider, baseUrl: base.visionBaseUrl, model: base.visionModel, apiKey: base.visionApiKey };
}

export async function callAI(opts: AiCallOptions): Promise<AiResult> {
  const s = effective(opts.settings ?? (await getAiSettings()), opts.vision);
  if (opts.vision && /deepseek/i.test(s.baseUrl + ' ' + s.model)) {
    throw new AiError('DeepSeek không đọc được ảnh — nhập khoá model đọc ảnh (Gemini) trong cấu hình Trợ lý AI');
  }
  if (!s.apiKey) throw new AiError('Chưa nhập khoá API cho trợ lý AI (Cài đặt kênh chat → Trợ lý AI)');
  if (!s.baseUrl || !s.model) throw new AiError('Chưa cấu hình địa chỉ API / model cho trợ lý AI');
  if (!opts.skipLimits) {
    if (!s.enabled) throw new AiError('Trợ lý AI đang tắt');
    const u = await todayUsage(opts.user);
    if (s.dailyBudgetUsd > 0 && u.cost >= s.dailyBudgetUsd)
      throw new AiError(`Đã dùng hết hạn mức AI hôm nay ($${s.dailyBudgetUsd}). Quản lý có thể tăng hạn mức trong cấu hình.`, 429);
    if (s.maxCallsPerUser > 0 && u.userCalls >= s.maxCallsPerUser)
      throw new AiError(`Bạn đã dùng ${u.userCalls} lượt AI hôm nay (tối đa ${s.maxCallsPerUser}).`, 429);
  }

  const url = s.baseUrl.replace(/\/+$/, '') + '/chat/completions';
  const body: any = {
    model: s.model,
    messages: opts.messages,
    temperature: opts.temperature ?? 0.4,
    max_tokens: opts.maxTokens ?? 800,
    stream: false,
  };
  if (opts.json) body.response_format = { type: 'json_object' };
  if (opts.tools?.length) body.tools = opts.tools;
  const wantNoThinking = s.disableThinking && /deepseek/i.test(s.baseUrl + ' ' + s.model);
  if (wantNoThinking) body.thinking = { type: 'disabled' };

  const started = Date.now();
  const timeoutMs = opts.timeoutMs ?? 30000;
  let resp = await post(url, s.apiKey, body, timeoutMs);
  // Server không hiểu tham số `thinking` → gửi lại không có
  if (resp.status === 400 && wantNoThinking && /thinking/i.test(resp.text || '')) {
    delete body.thinking;
    resp = await post(url, s.apiKey, body, timeoutMs);
  }

  const durationMs = Date.now() - started;
  const base = { feature: opts.feature, user: opts.user, refId: opts.refId ?? null, provider: s.provider, model: s.model, durationMs };

  if (resp.status < 200 || resp.status >= 300) {
    const err = describeHttpError(resp.status, resp.data, resp.text);
    await logAiUsage({ ...base, inputTokens: 0, cachedTokens: 0, outputTokens: 0, costUsd: 0, ok: false, error: err });
    throw new AiError(err, resp.status === 429 ? 429 : 502);
  }

  const usage = resp.data?.usage || {};
  const inputTokens = Number(usage.prompt_tokens) || 0;
  const cachedTokens = Number(usage.prompt_cache_hit_tokens ?? usage.prompt_tokens_details?.cached_tokens) || 0;
  const outputTokens = Number(usage.completion_tokens) || 0;
  const costUsd = cost(s, inputTokens, cachedTokens, outputTokens);
  const msg = resp.data?.choices?.[0]?.message || {};
  const content = String(msg.content ?? '').trim();
  const toolCalls: AiToolCall[] | undefined = Array.isArray(msg.tool_calls) && msg.tool_calls.length ? msg.tool_calls : undefined;
  const ok = !!content || !!toolCalls;

  await logAiUsage({ ...base, inputTokens, cachedTokens, outputTokens, costUsd, ok, error: ok ? null : 'Trả về rỗng' });
  if (!ok) throw new AiError('AI trả về nội dung rỗng, thử lại', 502);
  return {
    content,
    inputTokens,
    cachedTokens,
    outputTokens,
    costUsd,
    durationMs,
    toolCalls,
    message: { role: 'assistant', content: msg.content ?? null, ...(toolCalls ? { tool_calls: toolCalls } : {}) },
  };
}

/** Lấy object JSON từ câu trả lời (chịu được ```json ... ``` hoặc chữ thừa trước / sau). */
export function parseJsonLoose<T = any>(text: string): T | null {
  const t = text.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '').trim();
  try {
    return JSON.parse(t);
  } catch {
    const a = t.indexOf('{');
    const b = t.lastIndexOf('}');
    if (a >= 0 && b > a) {
      try {
        return JSON.parse(t.slice(a, b + 1));
      } catch {
        /* bỏ qua */
      }
    }
    return null;
  }
}
