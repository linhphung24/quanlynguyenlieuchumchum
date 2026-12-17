import { NextRequest, NextResponse } from "next/server";
import { authedUser } from "@/lib/serverAuth";
import { getMyDevice, requestDevice } from "@/lib/hr/mobileDevices";

export const dynamic = "force-dynamic";

/**
 * Điện thoại chấm công của tôi (app).
 *  GET ?deviceId=  → { device } (null = chưa gửi yêu cầu xác minh)
 *  POST { deviceId, deviceName, platform } → gửi yêu cầu xác minh (bị từ chối / thu hồi → gửi lại)
 */
export async function GET(req: NextRequest) {
  const a = authedUser(req);
  if (!a.userId)
    return NextResponse.json({ error: "Chưa đăng nhập" }, { status: 401 });
  try {
    return NextResponse.json({
      device: await getMyDevice(
        a.userId,
        req.nextUrl.searchParams.get("deviceId") || "",
      ),
    });
  } catch (e: any) {
    return NextResponse.json(
      { error: e?.message || "Lỗi" },
      { status: e?.status || 500 },
    );
  }
}

export async function POST(req: NextRequest) {
  const a = authedUser(req);
  if (!a.userId)
    return NextResponse.json({ error: "Chưa đăng nhập" }, { status: 401 });
  try {
    const b = await req.json().catch(() => ({}));
    return NextResponse.json({ device: await requestDevice(a.userId, b) });
  } catch (e: any) {
    return NextResponse.json(
      { error: e?.message || "Lỗi" },
      { status: e?.status || 500 },
    );
  }
}
