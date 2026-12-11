/**
 * Cấu hình gọi ship (Quản trị → Vận chuyển): điểm lấy hàng, khoá API Ahamove / Lalamove, khoá webhook.
 * Lưu key/value trong DeliverySettings. Khoá bí mật KHÔNG trả nguyên ra client (chỉ báo đã có / che bớt).
 */
import { randomBytes } from 'crypto';
import { executeNonQuery, executeQuery, sql } from '@/lib/db';
import { ensureDeliverySchema } from './schema';

export interface DeliverySettings {
  /** Điểm lấy hàng (tiệm) */
  pickupName: string;
  pickupPhone: string;
  pickupAddress: string;
  pickupLat: number | null;
  pickupLng: number | null;
  /** Ghi chú mặc định cho tài xế */
  driverNote: string;

  ahamoveEnabled: boolean;
  ahamoveEnv: 'staging' | 'production';
  ahamoveApiKey: string;
  /** SĐT tài khoản Ahamove đã đăng ký (dạng 84xxxxxxxxx) */
  ahamoveMobile: string;
  /** Mã dịch vụ: "BIKE" (Ahamove tự chọn theo thành phố) hoặc đầy đủ "HAN-BIKE" / "SGN-BIKE"... */
  ahamoveService: string;
  /** CASH_BY_RECIPIENT = người nhận trả phí ship cho tài xế · CASH = tiệm trả tiền mặt · BALANCE = trừ ví Ahamove */
  ahamovePayment: 'CASH_BY_RECIPIENT' | 'CASH' | 'BALANCE';

  lalamoveEnabled: boolean;
  lalamoveEnv: 'sandbox' | 'production';
  lalamoveApiKey: string;
  lalamoveSecret: string;
  /** Loại xe: MOTORCYCLE... (lấy danh sách ở nút "Kiểm tra kết nối") */
  lalamoveService: string;

  /** Khoá Goong.io (tra toạ độ địa chỉ Việt Nam). Trống = dùng OpenStreetMap (kém chính xác hơn) */
  goongKey: string;
  /** Khoá bí mật trong URL webhook (?key=) — tự sinh */
  webhookKey: string;
}

export const DEFAULT_DELIVERY_SETTINGS: DeliverySettings = {
  pickupName: 'Chum Chum Bakery',
  pickupPhone: '',
  pickupAddress: '',
  pickupLat: null,
  pickupLng: null,
  driverNote: 'Bánh kem dễ vỡ — giữ hộp thẳng, không xếp chồng',
  ahamoveEnabled: false,
  ahamoveEnv: 'staging',
  ahamoveApiKey: '',
  ahamoveMobile: '',
  ahamoveService: 'BIKE',
  ahamovePayment: 'CASH_BY_RECIPIENT',
  lalamoveEnabled: false,
  lalamoveEnv: 'sandbox',
  lalamoveApiKey: '',
  lalamoveSecret: '',
  lalamoveService: 'MOTORCYCLE',
  goongKey: '',
  webhookKey: '',
};

const KEYS = Object.keys(DEFAULT_DELIVERY_SETTINGS) as (keyof DeliverySettings)[];
/** Khoá bí mật: client chỉ thấy bản che, gửi lại bản che = giữ nguyên */
export const SECRET_KEYS: (keyof DeliverySettings)[] = ['ahamoveApiKey', 'lalamoveApiKey', 'lalamoveSecret', 'goongKey'];
const MASK_PREFIX = '••••';

const str = (v: unknown, max = 500) => String(v ?? '').trim().slice(0, max);
const num = (v: unknown) => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
};

function normalize(raw: Partial<Record<keyof DeliverySettings, unknown>>): DeliverySettings {
  const d = DEFAULT_DELIVERY_SETTINGS;
  const pick = <T extends string>(v: unknown, allowed: readonly T[], def: T): T => (allowed.includes(v as T) ? (v as T) : def);
  const lat = num(raw.pickupLat);
  const lng = num(raw.pickupLng);
  return {
    pickupName: str(raw.pickupName ?? d.pickupName, 150),
    pickupPhone: str(raw.pickupPhone, 30),
    pickupAddress: str(raw.pickupAddress, 500),
    pickupLat: lat != null && Math.abs(lat) <= 90 ? lat : null,
    pickupLng: lng != null && Math.abs(lng) <= 180 ? lng : null,
    driverNote: str(raw.driverNote ?? d.driverNote, 500),
    ahamoveEnabled: raw.ahamoveEnabled === true || raw.ahamoveEnabled === '1' || raw.ahamoveEnabled === 'true',
    ahamoveEnv: pick(raw.ahamoveEnv, ['staging', 'production'] as const, 'staging'),
    ahamoveApiKey: str(raw.ahamoveApiKey, 200),
    ahamoveMobile: str(raw.ahamoveMobile, 20).replace(/[^\d]/g, ''),
    ahamoveService: str(raw.ahamoveService || d.ahamoveService, 60).toUpperCase(),
    ahamovePayment: pick(raw.ahamovePayment, ['CASH_BY_RECIPIENT', 'CASH', 'BALANCE'] as const, 'CASH_BY_RECIPIENT'),
    lalamoveEnabled: raw.lalamoveEnabled === true || raw.lalamoveEnabled === '1' || raw.lalamoveEnabled === 'true',
    lalamoveEnv: pick(raw.lalamoveEnv, ['sandbox', 'production'] as const, 'sandbox'),
    lalamoveApiKey: str(raw.lalamoveApiKey, 200),
    lalamoveSecret: str(raw.lalamoveSecret, 200),
    lalamoveService: str(raw.lalamoveService || d.lalamoveService, 60).toUpperCase(),
    goongKey: str(raw.goongKey, 200),
    webhookKey: str(raw.webhookKey, 100),
  };
}

export async function getDeliverySettings(): Promise<DeliverySettings> {
  await ensureDeliverySchema();
  const rows = await executeQuery<{ Key: string; Value: string | null }>('SELECT [Key], [Value] FROM DeliverySettings');
  const raw: Record<string, unknown> = {};
  for (const r of rows) raw[r.Key] = r.Value;
  const s = normalize(raw as Partial<Record<keyof DeliverySettings, unknown>>);
  if (!s.webhookKey) {
    s.webhookKey = randomBytes(18).toString('base64url');
    await writeKeys({ webhookKey: s.webhookKey }, 'system');
  }
  return s;
}

async function writeKeys(values: Partial<Record<keyof DeliverySettings, unknown>>, user: string) {
  for (const [k, v] of Object.entries(values)) {
    await executeNonQuery(
      `MERGE DeliverySettings AS t USING (SELECT @K AS [Key]) AS s ON t.[Key] = s.[Key]
       WHEN MATCHED THEN UPDATE SET [Value] = @V, UpdatedBy = @U, UpdatedAt = SYSUTCDATETIME()
       WHEN NOT MATCHED THEN INSERT ([Key], [Value], UpdatedBy, UpdatedAt) VALUES (@K, @V, @U, SYSUTCDATETIME());`,
      {
        K: { type: sql.VarChar(60), value: k },
        V: { type: sql.NVarChar(2000), value: v == null ? null : typeof v === 'boolean' ? (v ? '1' : '0') : String(v) },
        U: { type: sql.NVarChar(100), value: user },
      }
    );
  }
}

/** Lưu cấu hình. Khoá bí mật gửi lại dạng che (••••) hoặc rỗng-nhưng-không-gửi = giữ nguyên. */
export async function saveDeliverySettings(input: Partial<Record<keyof DeliverySettings, unknown>>, user: string) {
  const cur = await getDeliverySettings();
  const merged: Record<string, unknown> = { ...cur };
  for (const k of KEYS) {
    if (k === 'webhookKey' || !(k in input)) continue;
    const v = input[k];
    if (SECRET_KEYS.includes(k) && typeof v === 'string' && v.startsWith(MASK_PREFIX)) continue;
    merged[k] = v;
  }
  const next = normalize(merged as Partial<Record<keyof DeliverySettings, unknown>>);
  next.webhookKey = cur.webhookKey;
  const changed: Partial<Record<keyof DeliverySettings, unknown>> = {};
  for (const k of KEYS) if (next[k] !== cur[k]) changed[k] = next[k];
  if (Object.keys(changed).length) await writeKeys(changed, user);
  return { settings: next, changed: Object.keys(changed) as (keyof DeliverySettings)[] };
}

export async function rotateWebhookKey(user: string) {
  const key = randomBytes(18).toString('base64url');
  await writeKeys({ webhookKey: key }, user);
  return key;
}

const mask = (v: string) => (v ? MASK_PREFIX + v.slice(-4) : '');

/** Bản gửi client: che khoá bí mật */
export function publicSettings(s: DeliverySettings) {
  const out: Record<string, unknown> = { ...s };
  for (const k of SECRET_KEYS) out[k] = mask(String(s[k] || ''));
  return out as unknown as DeliverySettings;
}

export function isAhamoveReady(s: DeliverySettings) {
  return s.ahamoveEnabled && !!s.ahamoveApiKey && !!s.ahamoveMobile;
}
export function isLalamoveReady(s: DeliverySettings) {
  return s.lalamoveEnabled && !!s.lalamoveApiKey && !!s.lalamoveSecret;
}
