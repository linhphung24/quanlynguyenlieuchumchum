import { NextRequest, NextResponse } from "next/server";
import { requirePermission } from "@/lib/serverAuth";
import { decideDevice, listMobileDevices } from "@/lib/hr/mobileDevices";
import { notifyHrUsers } from "@/lib/hr/push";

export const dynamic = "force-dynamic";

const fail = (e: any) =>
  NextResponse.json(
    { error: e?.message || "Lỗi xử lý" },
    { status: e?.status || 500 },
  );

/**
 * Điện thoại chấm công cần quản lý xác minh.
 *  GET ?status=pending|approved|rejected|revoked (xem `Menu_HR`)
 *  POST { action: approve|reject|revoke|delete, id, note? } (sửa `Menu_HR`)
 */
export async function GET(req: NextRequest) {
  const a = await requirePermission(req, "Menu_HR", "view");
  if (a instanceof NextResponse) return a;
  try {
    return NextResponse.json({
      devices: await listMobileDevices(req.nextUrl.searchParams.get("status")),
    });
  } catch (e) {
    return fail(e);
  }
}

export async function POST(req: NextRequest) {
  const a = await requirePermission(req, "Menu_HR", "edit");
  if (a instanceof NextResponse) return a;
  try {
    const b = await req.json().catch(() => ({}));
    const id = Number(b.id);
    if (!Number.isInteger(id) || id <= 0)
      return NextResponse.json({ error: "Thiếu máy" }, { status: 400 });
    const dev = await decideDevice(
      id,
      String(b.action || ""),
      b.note ? String(b.note) : null,
      a.user,
    );
    if (
      dev &&
      (dev.Status === "approved" ||
        dev.Status === "rejected" ||
        dev.Status === "revoked")
    ) {
      const text =
        dev.Status === "approved"
          ? `Điện thoại "${dev.DeviceName}" đã được xác minh — hết ca mà quên chấm ra, hệ thống sẽ tự chấm ra giúp bạn.`
          : dev.Status === "rejected"
            ? `Yêu cầu xác minh điện thoại "${dev.DeviceName}" bị từ chối${dev.Note ? `: ${dev.Note}` : ""}`
            : `Điện thoại "${dev.DeviceName}" đã bị thu hồi xác minh${dev.Note ? `: ${dev.Note}` : ""}`;
      await notifyHrUsers([dev.UserId], "Xác minh điện thoại chấm công", text, {
        hr: "attendance",
      });
    }
    return NextResponse.json({ device: dev });
  } catch (e) {
    return fail(e);
  }
}
