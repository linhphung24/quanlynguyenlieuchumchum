/**
 * Gửi ảnh / tệp (+ lời nhắn) cho khách — ảnh bánh xong, ảnh lúc giao, hóa đơn nháp...
 *
 * Tin Zalo cho khách LUÔN gửi từ 1 tài khoản Zalo của tiệm ("Chum Chum"):
 *  - Chọn ở Cài đặt kênh chat (ChatSettings.customer_zalo_account_id). Chưa chọn → tự lấy tài khoản Zalo đang kết nối
 *    có tên "Chum Chum" (ưu tiên Zalo cá nhân).
 *  - Thứ tự tìm nơi gửi:
 *    1. Hội thoại của đơn — nếu chính là tài khoản Chum Chum, hoặc là kênh KHÔNG phải Zalo (Facebook: khách nhắn ở đâu trả lời ở đó)
 *    2. Liên hệ đã có SĐT này trên tài khoản Chum Chum
 *    3. Tài khoản Chum Chum là Zalo cá nhân → tìm người theo SĐT (`findUser`) rồi nhắn
 *  - Không tìm thấy trên tài khoản Chum Chum → báo lỗi (KHÔNG gửi bằng số Zalo khác).
 *  - Không có tài khoản Chum Chum nào đang kết nối → dùng cách cũ (Zalo OA rồi các số Zalo cá nhân) để không mất tin.
 * Tin gửi đi được lưu vào Hộp thư như tin bình thường → khách trả lời sẽ hiện trong Chat để nhân viên phản hồi.
 */
import { executeQuery, sql } from '@/lib/db';
import { getSetting, getThreadContext, normalizePhone, openThreadForContact, upsertContact } from './store';
import { sendStoredFilesToThread } from './send';
import { StoredFile } from './files';

export const CUSTOMER_ZALO_SETTING = 'customer_zalo_account_id';

export interface CustomerTarget {
  threadId?: number | null;
  phone?: string | null;
}

interface ZaloAccount {
  Id: number;
  Channel: 'zalo_oa' | 'zalo_personal';
  Name: string;
}

/** 0912345678 → ['0912345678', '84912345678', '+84912345678'] */
function phoneVariants(p: string) {
  const local = normalizePhone(p);
  if (!local) return [];
  const intl = local.startsWith('0') ? '84' + local.slice(1) : local;
  return Array.from(new Set([local, intl, '+' + intl]));
}

const plain = (s: string) =>
  String(s || '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/gi, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '');

/** Tài khoản Zalo của tiệm dùng để nhắn khách. null = chưa có tài khoản nào phù hợp đang kết nối. */
export async function getCustomerZaloAccount(): Promise<ZaloAccount | null> {
  const rows = await executeQuery<ZaloAccount>(
    `SELECT Id, Channel, ISNULL(Name, '') AS Name FROM ChatAccounts
     WHERE Channel IN ('zalo_oa', 'zalo_personal') AND IsActive = 1 ORDER BY Id`
  );
  if (!rows.length) return null;
  const chosen = Number(await getSetting(CUSTOMER_ZALO_SETTING).catch(() => ''));
  if (chosen) {
    const hit = rows.find((a) => a.Id === chosen);
    if (hit) return hit;
  }
  const named = rows.filter((a) => plain(a.Name) === 'chumchum');
  return named.find((a) => a.Channel === 'zalo_personal') || named[0] || null;
}

/** Liên hệ có SĐT này trên đúng 1 tài khoản (theo SĐT liên hệ hoặc khách hàng đã liên kết). */
async function findThreadOnAccount(accountId: number, phone: string): Promise<number | null> {
  const v = phoneVariants(phone);
  if (!v.length) return null;
  const params: Record<string, { type: any; value: any }> = { A: { type: sql.Int, value: accountId } };
  v.forEach((x, i) => (params[`P${i}`] = { type: sql.NVarChar(20), value: x }));
  const list = v.map((_, i) => `@P${i}`).join(', ');
  const rows = await executeQuery<{ Id: number }>(
    `SELECT TOP 1 c.Id
     FROM ChatContacts c
     LEFT JOIN Customers cu ON cu.Id = c.CustomerId
     WHERE c.AccountId = @A AND c.PlatformUserId NOT LIKE 'g:%' AND (c.Phone IN (${list}) OR cu.Phone IN (${list}))
     ORDER BY (SELECT MAX(t.LastMessageAt) FROM ChatThreads t WHERE t.ContactId = c.Id) DESC, c.Id DESC`,
    params
  );
  return rows[0] ? openThreadForContact(rows[0].Id) : null;
}

/** Zalo cá nhân: tìm người theo SĐT trên 1 tài khoản → tạo liên hệ + hội thoại. */
async function findByPhoneOnPersonal(accountId: number, phone: string): Promise<number | null> {
  if (process.env.CHAT_DISABLE_ZALO_PERSONAL === '1') return null;
  const local = normalizePhone(phone);
  if (!local) return null;
  const { findZaloPersonalUserByPhone } = await import('./zaloPersonal');
  const u = await findZaloPersonalUserByPhone(accountId, local).catch(() => null);
  if (!u) return null;
  const contactId = await upsertContact({
    accountId,
    channel: 'zalo_personal',
    platformUserId: u.uid,
    displayName: u.name,
    avatarUrl: u.avatar,
    phone: local,
  });
  return openThreadForContact(contactId);
}

/** Cách cũ khi tiệm chưa có tài khoản "Chum Chum": Zalo OA trước, rồi lần lượt các số Zalo cá nhân. */
async function findOnAnyAccount(phone: string): Promise<number | null> {
  const accounts = await executeQuery<{ Id: number; Channel: string }>(
    `SELECT Id, Channel FROM ChatAccounts WHERE Channel IN ('zalo_oa', 'zalo_personal') AND IsActive = 1
     ORDER BY CASE Channel WHEN 'zalo_oa' THEN 0 ELSE 1 END, Id`
  );
  for (const a of accounts) {
    const t = await findThreadOnAccount(a.Id, phone);
    if (t) return t;
  }
  for (const a of accounts.filter((x) => x.Channel === 'zalo_personal')) {
    const t = await findByPhoneOnPersonal(a.Id, phone);
    if (t) return t;
  }
  return null;
}

/** Hội thoại để nhắn khách (không gửi). Ném lỗi tiếng Việt nếu không tìm được. */
export async function resolveCustomerThread(target: CustomerTarget): Promise<{ threadId: number; via: 'thread' | 'zalo' | 'zalo_find'; accountName: string | null }> {
  const shop = await getCustomerZaloAccount();
  let phone = String(target.phone || '').trim();

  if (target.threadId) {
    const t = await getThreadContext(Number(target.threadId));
    if (t) {
      const isZalo = t.AccountChannel === 'zalo_oa' || t.AccountChannel === 'zalo_personal';
      if (!shop || !isZalo || Number(t.AccountId) === shop.Id) {
        return { threadId: Number(target.threadId), via: 'thread', accountName: t.AccountName || null };
      }
      // Khách đặt qua số Zalo khác của tiệm → nhắn lại từ tài khoản Chum Chum theo SĐT
      if (!normalizePhone(phone)) phone = String(t.ContactPhone || '');
      if (!normalizePhone(phone) && t.CustomerId) {
        const [cu] = await executeQuery<{ Phone: string | null }>('SELECT Phone FROM Customers WHERE Id = @Id', {
          Id: { type: sql.Int, value: t.CustomerId },
        });
        phone = String(cu?.Phone || '');
      }
    }
  }

  if (!normalizePhone(phone)) throw new Error('Không có SĐT khách hợp lệ để nhắn Zalo — cần gửi thủ công');

  if (!shop) {
    const threadId = await findOnAnyAccount(phone);
    if (!threadId) throw new Error(`Không tìm thấy Zalo của SĐT ${phone} — cần gửi thủ công`);
    return { threadId, via: 'zalo', accountName: null };
  }

  let threadId = await findThreadOnAccount(shop.Id, phone);
  let via: 'zalo' | 'zalo_find' = 'zalo';
  if (!threadId && shop.Channel === 'zalo_personal') {
    threadId = await findByPhoneOnPersonal(shop.Id, phone);
    via = 'zalo_find';
  }
  if (!threadId) {
    throw new Error(
      shop.Channel === 'zalo_oa'
        ? `Khách SĐT ${phone} chưa quan tâm Zalo OA "${shop.Name}" — cần gửi thủ công`
        : `Không tìm thấy Zalo của SĐT ${phone} từ tài khoản "${shop.Name}" (khách chặn tìm theo số hoặc tài khoản mất kết nối) — cần gửi thủ công`
    );
  }
  return { threadId, via, accountName: shop.Name };
}

/**
 * Gửi ảnh / tệp cho khách. Trả kênh đã gửi (để ghi nhật ký), ném lỗi tiếng Việt nếu không gửi được.
 */
export async function sendPhotosToCustomer(
  target: CustomerTarget,
  stored: StoredFile[],
  text: string,
  user: string,
  origin: string
): Promise<{ threadId: number; via: 'thread' | 'zalo' | 'zalo_find'; accountName: string | null }> {
  const r = await resolveCustomerThread(target);
  await sendStoredFilesToThread(r.threadId, stored, text, user, origin);
  return r;
}
