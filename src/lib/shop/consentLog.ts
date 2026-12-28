import { executeNonQuery, sql } from '@/lib/db';
import { consentText, POLICY_UPDATED, type ConsentKind } from '@/lib/shop/consent';

/** Bằng chứng khách đã đồng ý (Điều 6 NĐ 356/2025): ai, lúc nào, nội dung và phiên bản chính sách. Bảng tự tạo. */
let ready: Promise<void> | null = null;
function ensureSchema() {
  if (!ready) {
    ready = executeNonQuery(`
      IF OBJECT_ID('ShopConsents') IS NULL
      BEGIN
        CREATE TABLE ShopConsents (
          Id INT IDENTITY(1,1) PRIMARY KEY,
          Kind VARCHAR(20) NOT NULL,
          RefType VARCHAR(20) NOT NULL,
          RefId NVARCHAR(50) NOT NULL,
          Phone NVARCHAR(20) NULL,
          PolicyVersion NVARCHAR(20) NOT NULL,
          Content NVARCHAR(500) NOT NULL,
          CreatedAt DATETIME2 NOT NULL CONSTRAINT DF_ShopConsents_CreatedAt DEFAULT SYSUTCDATETIME()
        );
        CREATE INDEX IX_ShopConsents_Ref ON ShopConsents(RefType, RefId);
      END`)
      .then(() => undefined)
      .catch((e) => {
        ready = null;
        throw e;
      });
  }
  return ready;
}

/** Gọi SAU khi đơn / tài khoản / yêu cầu đã tạo xong. Không ném lỗi: lỗi ghi nhật ký không được làm hỏng đơn của khách. */
export async function recordConsent(kind: ConsentKind, refType: 'ChatOrders' | 'ShopAccounts' | 'PosOrders', refId: string | number, phone?: string | null) {
  try {
    await ensureSchema();
    await executeNonQuery(
      `INSERT INTO ShopConsents (Kind, RefType, RefId, Phone, PolicyVersion, Content) VALUES (@K, @T, @R, @P, @V, @C)`,
      {
        K: { type: sql.VarChar(20), value: kind },
        T: { type: sql.VarChar(20), value: refType },
        R: { type: sql.NVarChar(50), value: String(refId) },
        P: { type: sql.NVarChar(20), value: String(phone || '').slice(0, 20) || null },
        V: { type: sql.NVarChar(20), value: POLICY_UPDATED },
        C: { type: sql.NVarChar(500), value: consentText(kind) },
      }
    );
  } catch (e) {
    console.error('[consent] chưa lưu được bằng chứng đồng ý', refType, refId, e);
  }
}
