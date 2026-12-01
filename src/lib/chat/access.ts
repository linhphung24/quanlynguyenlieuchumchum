/**
 * Phân quyền tài khoản chat theo từng người dùng.
 *
 * Cột `Users.ChatAccountIds` (NVARCHAR(MAX), tự thêm):
 *  - NULL      → được xem mọi tài khoản chat (mặc định, giữ hành vi cũ)
 *  - '[1,3]'   → chỉ các tài khoản ChatAccounts.Id này
 *  - '[]'      → không tài khoản nào
 * Admin luôn được xem tất cả.
 */
import { NextRequest, NextResponse } from 'next/server';
import { executeNonQuery, executeQuery, executeScalar, sql } from '@/lib/db';
import { authedUser } from '@/lib/serverAuth';

/** null = mọi tài khoản; mảng = chỉ các tài khoản trong mảng */
export type ChatAccess = number[] | null;

let columnChecked = false;

export async function ensureChatAccessColumn(): Promise<void> {
  if (columnChecked) return;
  await executeNonQuery(`IF COL_LENGTH('Users', 'ChatAccountIds') IS NULL ALTER TABLE Users ADD ChatAccountIds NVARCHAR(MAX) NULL`);
  columnChecked = true;
}

export function parseChatAccess(raw: unknown): ChatAccess {
  if (raw === null || raw === undefined || raw === '') return null;
  try {
    const v = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (!Array.isArray(v)) return null;
    return Array.from(new Set(v.map(Number).filter((n) => Number.isInteger(n) && n > 0)));
  } catch {
    return null;
  }
}

export function serializeChatAccess(access: ChatAccess): string | null {
  return access === null ? null : JSON.stringify(parseChatAccess(access) || []);
}

/** Quyền tài khoản chat của người gọi API. */
export async function getChatAccess(req: NextRequest): Promise<ChatAccess> {
  const a = authedUser(req);
  if (a.role === 'admin') return null;
  if (!a.userId) return [];
  await ensureChatAccessColumn();
  const raw = await executeScalar<string | null>('SELECT ChatAccountIds FROM Users WHERE Id = @Id', {
    Id: { type: sql.Int, value: a.userId },
  });
  return parseChatAccess(raw);
}

export function canAccessAccount(access: ChatAccess, accountId: number | null | undefined): boolean {
  if (access === null) return true;
  return !!accountId && access.includes(Number(accountId));
}

/** Điều kiện SQL lọc theo cột AccountId (rỗng = không lọc). Id đã ép kiểu số nên ghép chuỗi an toàn. */
export function accessSql(access: ChatAccess, column: string): string {
  if (access === null) return '';
  if (!access.length) return '1 = 0';
  return `${column} IN (${access.map(Number).join(',')})`;
}

const forbidden = () =>
  NextResponse.json({ error: 'Tài khoản của bạn không được phân quyền tài khoản chat này' }, { status: 403 });

/** Trả NextResponse 403/404 nếu không được xem hội thoại, ngược lại null. */
export async function denyThread(req: NextRequest, threadId: number): Promise<NextResponse | null> {
  const access = await getChatAccess(req);
  if (access === null) return null;
  const accountId = await executeScalar<number | null>('SELECT AccountId FROM ChatThreads WHERE Id = @Id', {
    Id: { type: sql.Int, value: threadId },
  });
  if (accountId == null) return NextResponse.json({ error: 'Không tìm thấy hội thoại' }, { status: 404 });
  return canAccessAccount(access, accountId) ? null : forbidden();
}

/** Như denyThread nhưng theo liên hệ trong danh bạ. */
export async function denyContact(req: NextRequest, contactId: number): Promise<NextResponse | null> {
  const access = await getChatAccess(req);
  if (access === null) return null;
  const accountId = await executeScalar<number | null>('SELECT AccountId FROM ChatContacts WHERE Id = @Id', {
    Id: { type: sql.Int, value: contactId },
  });
  if (accountId == null) return NextResponse.json({ error: 'Không tìm thấy liên hệ' }, { status: 404 });
  return canAccessAccount(access, accountId) ? null : forbidden();
}

export async function denyAccount(req: NextRequest, accountId: number): Promise<NextResponse | null> {
  return canAccessAccount(await getChatAccess(req), accountId) ? null : forbidden();
}

/**
 * Quyền theo tên hiển thị (FullName || Username — cùng cách đặt ChatPushSubscriptions.UserName).
 * Dùng cho thông báo đẩy. Người không còn trong bảng Users → không có trong Map.
 */
export async function getChatAccessByUserName(): Promise<Map<string, ChatAccess>> {
  await ensureChatAccessColumn();
  const rows = await executeQuery<{ Username: string; FullName: string; Role: string; ChatAccountIds: string | null }>(
    'SELECT Username, FullName, Role, ChatAccountIds FROM Users'
  );
  const map = new Map<string, ChatAccess>();
  for (const r of rows) {
    const access = r.Role === 'admin' ? null : parseChatAccess(r.ChatAccountIds);
    for (const key of [r.Username, r.FullName]) {
      if (!key) continue;
      // Trùng tên: lấy quyền rộng hơn sẽ lộ tin → giữ quyền hẹp hơn (giao 2 tập)
      if (!map.has(key)) map.set(key, access);
      else {
        const prev = map.get(key)!;
        if (prev === null) map.set(key, access);
        else if (access !== null) map.set(key, prev.filter((id) => access.includes(id)));
      }
    }
  }
  return map;
}
