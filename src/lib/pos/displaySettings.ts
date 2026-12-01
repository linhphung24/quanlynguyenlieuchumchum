/**
 * Cấu hình màn hình phụ (màn khách nhìn ở quầy): hình nền khi không mở bàn + lời chào.
 * Bảng key/value `PosDisplaySettings` (tự tạo). Ảnh lưu qua saveUpload (thư mục tệp chat, URL /api/chat/files/<id>).
 */
import { executeNonQuery, executeQuery, sql } from '@/lib/db';

export interface PosDisplaySettings {
  /** URL ảnh nền (rỗng = nền mặc định của tiệm) */
  backgroundUrl: string;
  /** Lời chào hiện trên nền (rỗng = không hiện chữ) */
  welcomeText: string;
}

const DEFAULTS: PosDisplaySettings = { backgroundUrl: '', welcomeText: 'Chum Chum Bakery — Bánh tươi mỗi ngày' };

let ready: Promise<void> | null = null;
function ensureSchema(): Promise<void> {
  if (!ready) {
    ready = executeNonQuery(`
      IF OBJECT_ID('PosDisplaySettings') IS NULL
        CREATE TABLE PosDisplaySettings ([Key] VARCHAR(50) NOT NULL PRIMARY KEY, Value NVARCHAR(1000) NULL,
          UpdatedBy NVARCHAR(100) NULL, UpdatedAt DATETIME2 NULL);`)
      .then(() => undefined)
      .catch((e) => {
        ready = null;
        throw e;
      });
  }
  return ready;
}

export async function getDisplaySettings(): Promise<PosDisplaySettings> {
  await ensureSchema();
  const rows = await executeQuery<{ Key: string; Value: string | null }>('SELECT [Key], Value FROM PosDisplaySettings');
  const m = new Map(rows.map((r) => [r.Key, r.Value ?? '']));
  return {
    backgroundUrl: m.has('backgroundUrl') ? m.get('backgroundUrl')! : DEFAULTS.backgroundUrl,
    welcomeText: m.has('welcomeText') ? m.get('welcomeText')! : DEFAULTS.welcomeText,
  };
}

export async function saveDisplaySettings(input: Partial<PosDisplaySettings>, user: string): Promise<PosDisplaySettings> {
  await ensureSchema();
  const pairs: [string, string][] = [];
  if (input.backgroundUrl !== undefined) pairs.push(['backgroundUrl', String(input.backgroundUrl).slice(0, 500)]);
  if (input.welcomeText !== undefined) pairs.push(['welcomeText', String(input.welcomeText).trim().slice(0, 200)]);
  for (const [k, v] of pairs) {
    await executeNonQuery(
      `MERGE PosDisplaySettings AS t USING (SELECT @K AS [Key]) s ON t.[Key] = s.[Key]
       WHEN MATCHED THEN UPDATE SET Value = @V, UpdatedBy = @U, UpdatedAt = SYSUTCDATETIME()
       WHEN NOT MATCHED THEN INSERT ([Key], Value, UpdatedBy, UpdatedAt) VALUES (@K, @V, @U, SYSUTCDATETIME());`,
      { K: { type: sql.VarChar(50), value: k }, V: { type: sql.NVarChar(1000), value: v }, U: { type: sql.NVarChar(100), value: user } }
    );
  }
  return getDisplaySettings();
}
