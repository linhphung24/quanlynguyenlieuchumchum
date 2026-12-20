/**
 * Cấu hình trợ lý AI (dùng chung mọi phân hệ) + nhật ký sử dụng / chi phí.
 * Bảng `AiSettings` (key/value) + `AiUsageLog` tự tạo khi dùng lần đầu.
 *
 * Gọi qua chuẩn "chat completions" của OpenAI → đổi nhà cung cấp chỉ là đổi base URL + model:
 * DeepSeek (mặc định, rẻ), Gemini (cổng tương thích OpenAI, đọc được ảnh), OpenAI, hoặc server khác.
 * Khoá API KHÔNG bao giờ trả ra API (chỉ trả `apiKeySet` + 4 ký tự cuối).
 */
import { executeNonQuery, executeQuery, sql } from '@/lib/db';

export type AiProvider = 'deepseek' | 'gemini' | 'openai' | 'custom';

export const AI_PROVIDERS: Record<AiProvider, { label: string; baseUrl: string; model: string }> = {
  deepseek: { label: 'DeepSeek', baseUrl: 'https://api.deepseek.com', model: 'deepseek-flash' },
  gemini: { label: 'Google Gemini', baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai', model: 'gemini-2.5-flash' },
  openai: { label: 'OpenAI', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4.1-mini' },
  custom: { label: 'Khác (tương thích OpenAI)', baseUrl: '', model: '' },
};

export interface AiSettings {
  enabled: boolean;
  provider: AiProvider;
  baseUrl: string;
  model: string;
  apiKey: string;
  /** DeepSeek: tắt chế độ "suy nghĩ" (mặc định của model) → trả lời nhanh + ít token hơn */
  disableThinking: boolean;
  /** Hạn mức chi phí ước tính mỗi ngày (USD), 0 = không giới hạn */
  dailyBudgetUsd: number;
  /** Số lần gọi tối đa / người / ngày, 0 = không giới hạn */
  maxCallsPerUser: number;
  /** Giá (USD / 1 triệu token) để ước tính chi phí — lấy theo bảng giá nhà cung cấp */
  priceInput: number;
  priceCached: number;
  priceOutput: number;
  /** Che SĐT trong nội dung gửi AI (SĐT vẫn được điền vào đơn từ dữ liệu gốc trên server) */
  maskPhone: boolean;
  /** Tính năng Chat */
  chatSuggest: boolean;
  chatOrder: boolean;
  /** Đợt 2: dán đơn (sỉ / bánh đặt) dạng chữ → AI điền món ở form Lên việc */
  taskParse: boolean;
  /** Đợt 2: AI gợi ý gán lại sản phẩm lạc (Đối chiếu tồn kho) */
  remapSuggest: boolean;
  /** Đợt 2: bản tin sáng gửi nhóm Zalo */
  briefEnabled: boolean;
  /** Giờ gửi bản tin (HH:mm, giờ VN) */
  briefTime: string;
  /** ChatThreads.Id của nhóm Zalo nhận bản tin (0 = chưa chọn) */
  briefThreadId: number;
  /** Đợt 3: hỏi đáp số liệu (gọi hàm đọc báo cáo có sẵn, AI không viết SQL) */
  dataAsk: boolean;
  /** Đợt 3: gợi ý số bánh bán sẵn nên làm (Kho thành phẩm) */
  productionPlan: boolean;
  /** Đợt 3: đọc ảnh hóa đơn NCC → phiếu nhập nháp (cần model đọc được ảnh) */
  invoiceRead: boolean;
  /** Model đọc ảnh riêng (DeepSeek không đọc ảnh). Khoá trống = dùng cấu hình chính */
  visionProvider: AiProvider;
  visionBaseUrl: string;
  visionModel: string;
  visionApiKey: string;
  /** Tiệm tự viết: giờ mở cửa, chính sách đặt cọc, ship, đổi trả, câu hay hỏi... AI dựa vào đây để trả lời */
  shopInfo: string;
  /** Cách xưng hô / giọng văn */
  replyStyle: string;
}

export const DEFAULT_REPLY_STYLE =
  'Xưng "em", gọi khách là "anh/chị" (hoặc theo cách khách tự xưng). Thân thiện, lễ phép, ngắn gọn 1–4 câu, tối đa 1 biểu tượng cảm xúc.';

export const DEFAULT_AI_SETTINGS: AiSettings = {
  enabled: false,
  provider: 'deepseek',
  baseUrl: AI_PROVIDERS.deepseek.baseUrl,
  model: AI_PROVIDERS.deepseek.model,
  apiKey: '',
  disableThinking: true,
  dailyBudgetUsd: 1,
  maxCallsPerUser: 300,
  // Bảng giá DeepSeek (12/2026, giờ cao điểm) — sửa nếu đổi nhà cung cấp / giá thay đổi
  priceInput: 0.3,
  priceCached: 0.006,
  priceOutput: 1.2,
  maskPhone: true,
  chatSuggest: true,
  chatOrder: true,
  taskParse: true,
  remapSuggest: true,
  briefEnabled: false,
  briefTime: '07:30',
  briefThreadId: 0,
  dataAsk: true,
  productionPlan: true,
  invoiceRead: true,
  visionProvider: 'gemini',
  visionBaseUrl: AI_PROVIDERS.gemini.baseUrl,
  visionModel: AI_PROVIDERS.gemini.model,
  visionApiKey: '',
  shopInfo: '',
  replyStyle: DEFAULT_REPLY_STYLE,
};

const BOOL_KEYS: (keyof AiSettings)[] = ['enabled', 'disableThinking', 'maskPhone', 'chatSuggest', 'chatOrder', 'taskParse', 'remapSuggest', 'briefEnabled', 'dataAsk', 'productionPlan', 'invoiceRead'];
const NUM_KEYS: (keyof AiSettings)[] = ['dailyBudgetUsd', 'maxCallsPerUser', 'priceInput', 'priceCached', 'priceOutput', 'briefThreadId'];

let ready: Promise<void> | null = null;

export function ensureAiSchema(): Promise<void> {
  if (!ready) {
    ready = executeNonQuery(`
      IF OBJECT_ID('AiSettings') IS NULL
        CREATE TABLE AiSettings (
          [Key] VARCHAR(60) NOT NULL PRIMARY KEY,
          [Value] NVARCHAR(MAX) NULL,
          UpdatedBy NVARCHAR(100) NULL,
          UpdatedAt DATETIME2 NULL
        );
      IF OBJECT_ID('AiUsageLog') IS NULL
      BEGIN
        CREATE TABLE AiUsageLog (
          Id INT IDENTITY(1,1) PRIMARY KEY,
          Feature VARCHAR(40) NOT NULL,
          UserName NVARCHAR(100) NULL,
          RefId INT NULL,
          Provider VARCHAR(20) NULL,
          Model VARCHAR(80) NULL,
          InputTokens INT NOT NULL CONSTRAINT DF_AiUsageLog_In DEFAULT 0,
          CachedTokens INT NOT NULL CONSTRAINT DF_AiUsageLog_Cached DEFAULT 0,
          OutputTokens INT NOT NULL CONSTRAINT DF_AiUsageLog_Out DEFAULT 0,
          CostUsd DECIMAL(12,6) NOT NULL CONSTRAINT DF_AiUsageLog_Cost DEFAULT 0,
          DurationMs INT NULL,
          Ok BIT NOT NULL,
          Error NVARCHAR(500) NULL,
          CreatedAt DATETIME2 NOT NULL CONSTRAINT DF_AiUsageLog_At DEFAULT SYSUTCDATETIME()
        );
        CREATE INDEX IX_AiUsageLog_At ON AiUsageLog (CreatedAt);
      END
    `)
      .then(() => undefined)
      .catch((e) => {
        ready = null;
        throw e;
      });
  }
  return ready as Promise<void>;
}

function toBool(v: unknown, def: boolean) {
  if (v === undefined || v === null || v === '') return def;
  return v === true || v === '1' || v === 'true' || v === 1;
}
function toNum(v: unknown, def: number) {
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? n : def;
}

export async function getAiSettings(): Promise<AiSettings> {
  await ensureAiSchema();
  const rows = await executeQuery<{ Key: string; Value: string | null }>('SELECT [Key], [Value] FROM AiSettings');
  const raw: Record<string, string> = {};
  for (const r of rows) raw[r.Key] = r.Value ?? '';
  const s: any = { ...DEFAULT_AI_SETTINGS };
  for (const k of Object.keys(DEFAULT_AI_SETTINGS) as (keyof AiSettings)[]) {
    if (!(k in raw)) continue;
    if (BOOL_KEYS.includes(k)) s[k] = toBool(raw[k], DEFAULT_AI_SETTINGS[k] as boolean);
    else if (NUM_KEYS.includes(k)) s[k] = toNum(raw[k], DEFAULT_AI_SETTINGS[k] as number);
    else s[k] = raw[k];
  }
  if (!(s.provider in AI_PROVIDERS)) s.provider = 'deepseek';
  if (!s.baseUrl) s.baseUrl = AI_PROVIDERS[s.provider as AiProvider].baseUrl;
  if (!s.model) s.model = AI_PROVIDERS[s.provider as AiProvider].model;
  if (!(s.visionProvider in AI_PROVIDERS)) s.visionProvider = 'gemini';
  if (!s.visionBaseUrl) s.visionBaseUrl = AI_PROVIDERS[s.visionProvider as AiProvider].baseUrl;
  if (!s.visionModel) s.visionModel = AI_PROVIDERS[s.visionProvider as AiProvider].model;
  return s as AiSettings;
}

/** Cấu hình gửi về trình duyệt: không có khoá API. */
export function publicAiSettings(s: AiSettings) {
  const { apiKey, visionApiKey, ...rest } = s;
  return {
    ...rest,
    apiKeySet: !!apiKey,
    apiKeyHint: apiKey ? '••••' + apiKey.slice(-4) : '',
    visionApiKeySet: !!visionApiKey,
    visionApiKeyHint: visionApiKey ? '••••' + visionApiKey.slice(-4) : '',
  };
}

/** Lưu cấu hình. `apiKey` rỗng / dạng che "••••" = giữ khoá cũ. */
export async function saveAiSettings(input: Partial<Record<keyof AiSettings, unknown>>, user: string): Promise<string[]> {
  await ensureAiSchema();
  const changed: string[] = [];
  for (const k of Object.keys(DEFAULT_AI_SETTINGS) as (keyof AiSettings)[]) {
    if (input[k] === undefined || input[k] === null) continue;
    let v: string;
    if (BOOL_KEYS.includes(k)) v = toBool(input[k], false) ? '1' : '0';
    else if (NUM_KEYS.includes(k)) v = String(toNum(input[k], DEFAULT_AI_SETTINGS[k] as number));
    else v = String(input[k]).trim();
    if ((k === 'apiKey' || k === 'visionApiKey') && (!v || v.startsWith('••••'))) continue;
    if ((k === 'provider' || k === 'visionProvider') && !(v in AI_PROVIDERS)) continue;
    if ((k === 'baseUrl' || k === 'visionBaseUrl') && v && !/^https:\/\//i.test(v) && !/^http:\/\/(localhost|127\.0\.0\.1)/i.test(v)) {
      throw new Error('Địa chỉ API phải bắt đầu bằng https://');
    }
    if ((k === 'shopInfo' || k === 'replyStyle') && v.length > 6000) v = v.slice(0, 6000);
    if (k === 'briefTime' && !/^([01]\d|2[0-3]):[0-5]\d$/.test(v)) throw new Error('Giờ gửi bản tin phải dạng HH:mm');
    await executeNonQuery(
      `UPDATE AiSettings SET [Value] = @V, UpdatedBy = @U, UpdatedAt = SYSUTCDATETIME() WHERE [Key] = @K;
       IF @@ROWCOUNT = 0 INSERT INTO AiSettings ([Key], [Value], UpdatedBy, UpdatedAt) VALUES (@K, @V, @U, SYSUTCDATETIME());`,
      {
        K: { type: sql.VarChar(60), value: k },
        V: { type: sql.NVarChar(sql.MAX), value: v },
        U: { type: sql.NVarChar(100), value: user },
      }
    );
    changed.push(k);
  }
  return changed;
}

// ───────────────────────── Nhật ký sử dụng ─────────────────────────

export interface UsageRow {
  feature: string;
  user: string;
  refId?: number | null;
  provider: string;
  model: string;
  inputTokens: number;
  cachedTokens: number;
  outputTokens: number;
  costUsd: number;
  durationMs: number;
  ok: boolean;
  error?: string | null;
}

export async function logAiUsage(r: UsageRow) {
  await ensureAiSchema();
  await executeNonQuery(
    `INSERT INTO AiUsageLog (Feature, UserName, RefId, Provider, Model, InputTokens, CachedTokens, OutputTokens, CostUsd, DurationMs, Ok, Error)
     VALUES (@F, @U, @R, @P, @M, @I, @C, @O, @Cost, @D, @Ok, @E)`,
    {
      F: { type: sql.VarChar(40), value: r.feature },
      U: { type: sql.NVarChar(100), value: r.user || null },
      R: { type: sql.Int, value: r.refId ?? null },
      P: { type: sql.VarChar(20), value: r.provider },
      M: { type: sql.VarChar(80), value: r.model.slice(0, 80) },
      I: { type: sql.Int, value: r.inputTokens },
      C: { type: sql.Int, value: r.cachedTokens },
      O: { type: sql.Int, value: r.outputTokens },
      Cost: { type: sql.Decimal(12, 6), value: r.costUsd },
      D: { type: sql.Int, value: r.durationMs },
      Ok: { type: sql.Bit, value: r.ok },
      E: { type: sql.NVarChar(500), value: r.error ? r.error.slice(0, 500) : null },
    }
  ).catch((e) => console.error('[ai] ghi nhật ký lỗi:', e?.message));
}

/** Đầu ngày hôm nay theo giờ VN, dạng UTC (cột CreatedAt lưu UTC). */
function vnDayStartUtc(daysAgo = 0): Date {
  const vn = new Date(Date.now() + 7 * 3600 * 1000);
  vn.setUTCHours(0, 0, 0, 0);
  return new Date(vn.getTime() - 7 * 3600 * 1000 - daysAgo * 86400000);
}

export async function todayUsage(user?: string): Promise<{ cost: number; calls: number; userCalls: number }> {
  await ensureAiSchema();
  const rows = await executeQuery<any>(
    `SELECT ISNULL(SUM(CostUsd), 0) AS Cost, COUNT(*) AS Calls,
            SUM(CASE WHEN UserName = @U THEN 1 ELSE 0 END) AS UserCalls
     FROM AiUsageLog WHERE CreatedAt >= @From`,
    { From: { type: sql.DateTime2, value: vnDayStartUtc() }, U: { type: sql.NVarChar(100), value: user || '' } }
  );
  return { cost: Number(rows[0]?.Cost) || 0, calls: Number(rows[0]?.Calls) || 0, userCalls: Number(rows[0]?.UserCalls) || 0 };
}

/** Thống kê cho trang cấu hình: hôm nay + 30 ngày, theo tính năng. */
export async function usageSummary() {
  await ensureAiSchema();
  const [byFeature, recent] = await Promise.all([
    executeQuery<any>(
      `SELECT Feature,
              SUM(CASE WHEN CreatedAt >= @Today THEN 1 ELSE 0 END) AS TodayCalls,
              SUM(CASE WHEN CreatedAt >= @Today THEN CostUsd ELSE 0 END) AS TodayCost,
              COUNT(*) AS Calls, SUM(CostUsd) AS Cost,
              SUM(InputTokens) AS InputTokens, SUM(CachedTokens) AS CachedTokens, SUM(OutputTokens) AS OutputTokens,
              SUM(CASE WHEN Ok = 0 THEN 1 ELSE 0 END) AS Errors
       FROM AiUsageLog WHERE CreatedAt >= @From GROUP BY Feature`,
      { Today: { type: sql.DateTime2, value: vnDayStartUtc() }, From: { type: sql.DateTime2, value: vnDayStartUtc(29) } }
    ),
    executeQuery<any>(
      `SELECT TOP 20 Id, Feature, UserName, Model, InputTokens, CachedTokens, OutputTokens, CostUsd, DurationMs, Ok, Error, CreatedAt
       FROM AiUsageLog ORDER BY Id DESC`
    ),
  ]);
  return {
    byFeature: byFeature.map((r) => ({
      feature: r.Feature,
      todayCalls: Number(r.TodayCalls) || 0,
      todayCost: Number(r.TodayCost) || 0,
      calls: Number(r.Calls) || 0,
      cost: Number(r.Cost) || 0,
      inputTokens: Number(r.InputTokens) || 0,
      cachedTokens: Number(r.CachedTokens) || 0,
      outputTokens: Number(r.OutputTokens) || 0,
      errors: Number(r.Errors) || 0,
    })),
    recent,
  };
}

// ───────────────────────── Khoá phụ (không phải cấu hình) ─────────────────────────

/** Đọc / ghi khoá phụ trong AiSettings (vd `brief_last`, `brief_status`) — không lộ qua getAiSettings. */
export async function readAiKey(key: string): Promise<string | null> {
  await ensureAiSchema();
  const rows = await executeQuery<{ Value: string | null }>('SELECT [Value] FROM AiSettings WHERE [Key] = @K', {
    K: { type: sql.VarChar(60), value: key },
  });
  return rows[0]?.Value ?? null;
}

export async function writeAiKey(key: string, value: string, by = 'system') {
  await ensureAiSchema();
  await executeNonQuery(
    `UPDATE AiSettings SET [Value] = @V, UpdatedBy = @U, UpdatedAt = SYSUTCDATETIME() WHERE [Key] = @K;
     IF @@ROWCOUNT = 0 INSERT INTO AiSettings ([Key], [Value], UpdatedBy, UpdatedAt) VALUES (@K, @V, @U, SYSUTCDATETIME());`,
    {
      K: { type: sql.VarChar(60), value: key },
      V: { type: sql.NVarChar(sql.MAX), value },
      U: { type: sql.NVarChar(100), value: by },
    }
  );
}

/** "Giành" mốc: ghi `value` nếu giá trị hiện tại nhỏ hơn (so chuỗi). true = giành được → được chạy. */
export async function claimAiKey(key: string, value: string): Promise<boolean> {
  await ensureAiSchema();
  const rows = await executeQuery<{ Claimed: number }>(
    `DECLARE @n INT = 0;
     UPDATE AiSettings SET [Value] = @V, UpdatedBy = 'system', UpdatedAt = SYSUTCDATETIME()
       WHERE [Key] = @K AND ([Value] IS NULL OR [Value] < @V);
     SET @n = @@ROWCOUNT;
     IF @n = 0 AND NOT EXISTS (SELECT 1 FROM AiSettings WHERE [Key] = @K)
     BEGIN
       INSERT INTO AiSettings ([Key], [Value], UpdatedBy, UpdatedAt) VALUES (@K, @V, 'system', SYSUTCDATETIME());
       SET @n = 1;
     END
     SELECT @n AS Claimed;`,
    { K: { type: sql.VarChar(60), value: key }, V: { type: sql.NVarChar(sql.MAX), value } }
  );
  return Number(rows[0]?.Claimed) > 0;
}
