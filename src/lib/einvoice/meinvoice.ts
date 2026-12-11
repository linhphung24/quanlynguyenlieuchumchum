/**
 * Client gọi MISA meInvoice Open API (tài liệu: docs/misa/meinvoice-api.md).
 *
 * Thông tin kết nối CHỈ lấy từ env (.env.local):
 *   MEINVOICE_CLIENT_ID, MEINVOICE_CLIENT_SECRET  — cấp trên developer.misa.vn (ứng dụng "Bán hàng Chum Chum")
 *   MEINVOICE_TAXCODE, MEINVOICE_USERNAME, MEINVOICE_PASSWORD — tài khoản meInvoice của tiệm (sandbox: tài khoản thử MISA cấp)
 *   MEINVOICE_BASE_URL (tuỳ chọn) — mặc định https://developer.misa.vn/apis/itg/meinvoice
 *
 * Token sống 14 ngày → giữ trong bộ nhớ process 12 ngày, gặp 401 thì lấy lại 1 lần.
 */

const DEFAULT_BASE = 'https://developer.misa.vn/apis/itg/meinvoice';
const TOKEN_TTL_MS = 12 * 24 * 3600 * 1000;

export interface MeInvoiceConfig {
  baseUrl: string;
  clientId: string;
  clientSecret: string;
  taxCode: string;
  username: string;
  password: string;
}

export function getMeInvoiceConfig(): MeInvoiceConfig | null {
  const e = process.env;
  const cfg = {
    baseUrl: (e.MEINVOICE_BASE_URL || DEFAULT_BASE).replace(/\/+$/, ''),
    clientId: e.MEINVOICE_CLIENT_ID || '',
    clientSecret: e.MEINVOICE_CLIENT_SECRET || '',
    taxCode: e.MEINVOICE_TAXCODE || '',
    username: e.MEINVOICE_USERNAME || '',
    password: e.MEINVOICE_PASSWORD || '',
  };
  return cfg.clientId && cfg.clientSecret && cfg.taxCode && cfg.username && cfg.password ? cfg : null;
}

/** Tài khoản thử của MISA (không gửi thuế): MST 0101243150 với mọi đuôi MISA cấp cho sandbox (-731, -733...) */
export const isSandboxTaxCode = (taxCode: string) => /^0101243150(-|$)/.test((taxCode || '').trim());

export class MeInvoiceError extends Error {
  constructor(message: string, public code: string | null = null, public status = 0) {
    super(message);
  }
}

const state = globalThis as unknown as { __meinvoiceToken?: { value: string; exp: number; key: string } };

async function request<T = any>(cfg: MeInvoiceConfig, method: 'GET' | 'POST', path: string, body?: unknown, token?: string, withSecret = false): Promise<{ status: number; json: T }> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json', ClientID: cfg.clientId };
  if (withSecret) headers.ClientSecret = cfg.clientSecret;
  if (token) headers.Authorization = `Bearer ${token}`;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 30000);
  try {
    const res = await fetch(cfg.baseUrl + path, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: ctrl.signal,
      cache: 'no-store',
    });
    const text = await res.text();
    let json: any = text;
    try {
      json = JSON.parse(text);
    } catch {}
    return { status: res.status, json };
  } catch (e: any) {
    throw new MeInvoiceError(e?.name === 'AbortError' ? 'meInvoice không phản hồi (quá 30 giây)' : `Không kết nối được meInvoice: ${e?.message || e}`, 'Network');
  } finally {
    clearTimeout(timer);
  }
}

const field = (o: any, k: string) => (o ? o[k] ?? o[k.charAt(0).toLowerCase() + k.slice(1)] : undefined);
const parseData = (v: any) => {
  if (typeof v !== 'string') return v;
  try {
    return JSON.parse(v);
  } catch {
    return v;
  }
};

function fail(r: { status: number; json: any }, what: string): never {
  const j = r.json;
  const code = field(j, 'ErrorCode') || (r.status === 429 ? 'TooManyRequests' : null);
  const desc = field(j, 'DescriptionErrorCode') || (Array.isArray(field(j, 'Errors')) ? field(j, 'Errors').join('; ') : '') || (typeof j === 'string' ? j.slice(0, 300) : '');
  throw new MeInvoiceError(`${what}: ${desc || code || `HTTP ${r.status}`}`, code, r.status);
}

export async function getToken(cfg: MeInvoiceConfig, force = false): Promise<string> {
  const key = `${cfg.baseUrl}|${cfg.clientId}|${cfg.taxCode}|${cfg.username}`;
  const cached = state.__meinvoiceToken;
  if (!force && cached && cached.key === key && cached.exp > Date.now()) return cached.value;
  const r = await request(cfg, 'POST', '/invoice/token', { taxcode: cfg.taxCode, username: cfg.username, password: cfg.password }, undefined, true);
  const token = field(r.json, 'Data');
  if (r.status !== 200 || !field(r.json, 'Success') || !token) fail(r, 'Lấy token meInvoice lỗi');
  state.__meinvoiceToken = { value: String(token), exp: Date.now() + TOKEN_TTL_MS, key };
  return String(token);
}

/** Gọi API cần token; 401 → lấy token mới và thử lại 1 lần. */
async function authed<T = any>(cfg: MeInvoiceConfig, method: 'GET' | 'POST', path: string, body?: unknown) {
  let r = await request<T>(cfg, method, path, body, await getToken(cfg));
  if (r.status === 401) r = await request<T>(cfg, method, path, body, await getToken(cfg, true));
  return r;
}

export interface MisaTemplate {
  InvSeries: string;
  InvTemplateNo: string;
  TemplateName: string;
  IsSendSummary: boolean;
  Inactive: boolean;
}

export async function getTemplates(cfg: MeInvoiceConfig): Promise<MisaTemplate[]> {
  const r = await authed(cfg, 'GET', '/invoice/templates');
  if (r.status !== 200 || !field(r.json, 'Success')) fail(r, 'Lấy mẫu hóa đơn lỗi');
  const list = parseData(field(r.json, 'Data'));
  return (Array.isArray(list) ? list : []).map((t: any) => ({
    InvSeries: t.InvSeries,
    InvTemplateNo: String(t.InvTemplateNo ?? ''),
    TemplateName: t.TemplateName,
    IsSendSummary: !!t.IsSendSummary,
    Inactive: !!t.Inactive,
  }));
}

export async function getCertificates(cfg: MeInvoiceConfig): Promise<{ CertificateSN: string; AuthOrganizeName: string; ExpirationTime: string }[]> {
  const r = await authed(cfg, 'GET', '/invoice/get-certificates');
  if (r.status !== 200 || !field(r.json, 'Success')) fail(r, 'Lấy chứng thư số lỗi');
  const list = parseData(field(r.json, 'Data'));
  return Array.isArray(list) ? list : [];
}

export interface PublishResult {
  RefID: string;
  TransactionID: string | null;
  InvTemplateNo: string | null;
  InvSeries: string | null;
  InvNo: string | null;
  InvDate: string | null;
  ErrorCode: string | null;
  DescriptionErrorCode: string | null;
}

/** Phát hành (tối đa 30 HĐ/lần). Lỗi cả request → throw; lỗi từng hóa đơn → nằm trong ErrorCode của kết quả. */
export async function publishInvoices(cfg: MeInvoiceConfig, signType: number, invoices: any[]): Promise<PublishResult[]> {
  const r = await authed(cfg, 'POST', '/invoice/publishing', { SignType: signType, InvoiceData: invoices, PublishInvoiceData: null });
  const results = parseData(field(r.json, 'PublishInvoiceResult'));
  if (Array.isArray(results) && results.length) {
    return results.map((x: any) => ({
      RefID: x.RefID,
      TransactionID: x.TransactionID || null,
      InvTemplateNo: x.InvTemplateNo || null,
      InvSeries: x.InvSeries || null,
      InvNo: x.InvNo || null,
      InvDate: x.InvDate || null,
      ErrorCode: x.ErrorCode || null,
      DescriptionErrorCode: x.DescriptionErrorCode || null,
    }));
  }
  fail(r, 'Phát hành hóa đơn lỗi');
}

/** Link xem trước (chưa phát hành, sống 5 phút). */
export async function previewInvoice(cfg: MeInvoiceConfig, signType: number, invoice: any): Promise<string> {
  const r = await authed(cfg, 'POST', '/invoice/unpublishview', { ...invoice, SignType: signType });
  const link = field(r.json, 'Data');
  if (r.status !== 200 || !field(r.json, 'Success') || !link) fail(r, 'Xem trước hóa đơn lỗi');
  return String(link);
}

/** Link xem hóa đơn đã phát hành (có hạn) */
export async function viewLink(cfg: MeInvoiceConfig, transactionId: string): Promise<string> {
  const r = await authed(cfg, 'POST', '/invoice/publishview', [transactionId]);
  const d = parseData(field(r.json, 'Data'));
  const link = typeof d === 'string' ? d : Array.isArray(d) ? d[0]?.Link : null;
  if (r.status !== 200 || !field(r.json, 'Success') || !link) fail(r, 'Lấy link xem hóa đơn lỗi');
  return String(link);
}

export interface MisaInvoiceStatus {
  TransactionID: string;
  RefID: string;
  PublishStatus: number;
  EInvoiceStatus: number;
  SendTaxStatus: number;
  InvNo: string | null;
  IsDelete: boolean;
}

export async function getStatus(cfg: MeInvoiceConfig, transactionIds: string[]): Promise<MisaInvoiceStatus[]> {
  const r = await authed(cfg, 'POST', '/invoice/status', transactionIds);
  if (r.status !== 200 || !field(r.json, 'Success')) fail(r, 'Tra trạng thái hóa đơn lỗi');
  const list = parseData(field(r.json, 'Data'));
  return Array.isArray(list) ? list : [];
}
