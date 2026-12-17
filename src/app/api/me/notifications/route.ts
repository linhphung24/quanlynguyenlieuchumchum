import { NextRequest, NextResponse } from "next/server";
import { authedUser } from "@/lib/serverAuth";
import {
  countUnread,
  listMyNotifications,
  markRead,
} from "@/lib/production/inbox";

export const dynamic = "force-dynamic";

/**
 * Chuông thông báo cá nhân (app): việc được giao cho tôi / tổ tôi, bình luận, vi phạm...
 *  GET ?count=1 → { unread }   ·   GET ?limit=50 → { items, unread }
 *  POST { action: 'read', ids?: number[], taskId?: number } | { action: 'read_all' }
 */
export async function GET(req: NextRequest) {
  const a = authedUser(req);
  if (!a.userId)
    return NextResponse.json({ error: "Chưa đăng nhập" }, { status: 401 });
  try {
    const q = req.nextUrl.searchParams;
    if (q.get("count") === "1")
      return NextResponse.json({ unread: await countUnread(a.user) });
    return NextResponse.json(
      await listMyNotifications(a.user, Number(q.get("limit")) || 50),
    );
  } catch (e: any) {
    return NextResponse.json(
      { error: e?.message || "Lỗi tải thông báo" },
      { status: 500 },
    );
  }
}

export async function POST(req: NextRequest) {
  const a = authedUser(req);
  if (!a.userId)
    return NextResponse.json({ error: "Chưa đăng nhập" }, { status: 401 });
  try {
    const b = await req.json().catch(() => ({}));
    if (b.action === "read_all") await markRead(a.user, { all: true });
    else if (b.action === "read")
      await markRead(a.user, {
        ids: Array.isArray(b.ids) ? b.ids : [],
        taskId: Number(b.taskId) || null,
      });
    else
      return NextResponse.json(
        { error: "Thao tác không hợp lệ" },
        { status: 400 },
      );
    return NextResponse.json({ unread: await countUnread(a.user) });
  } catch (e: any) {
    return NextResponse.json({ error: e?.message || "Lỗi" }, { status: 500 });
  }
}
