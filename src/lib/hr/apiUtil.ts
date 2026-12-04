import { NextRequest, NextResponse } from 'next/server';
import { authedUser, getRights } from '@/lib/serverAuth';
import type { Actor } from './requests';

/** Trả lỗi JSON theo `status` gắn vào Error (httpError), mặc định 500. */
export function hrError(e: any, fallback = 'Lỗi xử lý') {
  return NextResponse.json({ error: e?.message || fallback }, { status: e?.status || 500 });
}

export function actorOf(req: NextRequest): Actor {
  const a = authedUser(req);
  return { userId: a.userId, name: a.user, role: a.role };
}

/** Người xem có được thấy lương không (quyền Xem `Menu_Payroll`). */
export async function canSeeSalary(req: NextRequest): Promise<boolean> {
  return (await getRights(req, 'Menu_Payroll')).view;
}
