import { NextRequest, NextResponse } from 'next/server';
import {
  triggerZaloLowStockAlert,
  runScheduledZaloAlert,
  sendTestZaloMessage,
  getLatestChatIdFromBot,
} from '@/lib/services/zaloAlertService';
import { runScheduledFgExpiryAlert } from '@/lib/production/fgExpiryAlert';
import { runScheduledWasteScan } from '@/lib/production/wasteTasks';
import { runAttendanceReminders } from '@/lib/hr/reminders';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const url = new URL(req.url);
    const isCron = url.searchParams.get('cron') === '1';

    // ?cron=1: gửi theo lịch (chỉ gửi khi tới giờ + chưa gửi mốc đó); không có cron=1 = gửi ngay
    const result = isCron ? await runScheduledZaloAlert('cron') : await triggerZaloLowStockAlert(true, 'system');
    // Crontab dự phòng cũng đi qua lịch báo hạn dùng bánh thành phẩm (tự chống gửi trùng)
    const fgExpiry = isCron ? await runScheduledFgExpiryAlert('cron').catch((e) => ({ skipped: true, message: e.message })) : undefined;
    const fgWaste = isCron ? await runScheduledWasteScan('cron').catch((e) => ({ skipped: true, message: e.message })) : undefined;
    const hrAutoOut = isCron
      ? await import('@/lib/hr/autoPunchOut').then((m) => m.runAutoPunchOut()).catch((e) => ({ punched: 0, message: e.message }))
      : undefined;
    const hrRemind = isCron ? await runAttendanceReminders().catch((e) => ({ sent: 0, message: e.message })) : undefined;
    // Hợp đồng nhân sự sắp hết hạn (chống gửi trùng theo mốc)
    const hrContracts = isCron
      ? await import('@/lib/hr/contracts').then((m) => m.runContractReminders()).catch((e) => ({ sent: 0, message: e.message }))
      : undefined;
    // Đơn web quá hạn chuyển khoản → tự huỷ
    const shopPayCancelled = isCron
      ? await import('@/lib/shop/payment').then((m) => m.cancelExpiredUnpaidWebOrders()).catch(() => 0)
      : undefined;
    // Nhắc giờ giao đơn ship + trễ hạn vào nhóm Zalo chung (chống gửi trùng theo mốc)
    const groupAlerts = isCron
      ? await import('@/lib/production/groupAlerts').then((m) => m.runGroupAlerts()).catch((e) => ({ sent: 0, message: e.message }))
      : undefined;
    // Bản tin sáng AI (chống gửi trùng theo ngày)
    const morningBrief = isCron
      ? await import('@/lib/ai/morningBrief').then((m) => m.runScheduledMorningBrief()).catch((e) => ({ skipped: true, message: e.message }))
      : undefined;
    return NextResponse.json({ ...result, fgExpiry, fgWaste, hrAutoOut, hrRemind, hrContracts, shopPayCancelled, groupAlerts, morningBrief });
  } catch (error: any) {
    console.error('GET /api/alerts/zalo/send error:', error);
    return NextResponse.json(
      { success: false, error: error.message || 'Lỗi xử lý gửi thông báo Zalo' },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    let body: any = {};
    try {
      body = await req.json();
    } catch {
      // Body có thể rỗng nếu gọi từ webhook hoặc curl
    }

    const { isTest, isGetChatId, action, botToken, customConfig, currentUser, isManual = true } = body;

    // Tự động tìm Chat ID từ Bot Token
    if (isGetChatId || action === 'get_chat_id') {
      const token = botToken || customConfig?.BotToken;
      const detectResult = await getLatestChatIdFromBot(token);
      return NextResponse.json(detectResult);
    }

    // Trường hợp gửi tin nhắn thử nghiệm kiểm tra kết nối
    if (isTest) {
      const testResult = await sendTestZaloMessage(customConfig);
      return NextResponse.json(testResult);
    }

    // Crontab gửi isManual=false → đi qua lịch hẹn giờ (chống gửi trùng với bộ hẹn giờ trong server)
    if (isManual === false) {
      const result = await runScheduledZaloAlert(currentUser || 'crontab');
      const fgExpiry = await runScheduledFgExpiryAlert('crontab').catch((e) => ({ skipped: true, message: e.message }));
      const fgWaste = await runScheduledWasteScan('crontab').catch((e) => ({ skipped: true, message: e.message }));
      return NextResponse.json({ ...result, fgExpiry, fgWaste });
    }

    // Gửi ngay theo yêu cầu người dùng
    const result = await triggerZaloLowStockAlert(true, currentUser || 'admin');
    return NextResponse.json(result);
  } catch (error: any) {
    console.error('POST /api/alerts/zalo/send error:', error);
    return NextResponse.json(
      { success: false, error: error.message || 'Lỗi gửi thông báo Zalo' },
      { status: 500 }
    );
  }
}
