import { NextRequest, NextResponse } from 'next/server';
import { executeNonQuery, executeQuery } from '@/lib/db';
import sql from 'mssql';
import { sendRawZaloMessage, getZaloNotificationConfig } from '@/lib/services/zaloAlertService';

export const dynamic = 'force-dynamic';

/**
 * Endpoint nhận webhook từ Zalo Bot Platform
 * URL: https://kho.chumchumbakery.com/api/alerts/zalo/webhook
 */
export async function GET() {
  return NextResponse.json({
    ok: true,
    service: 'Chum Chum Bakery Zalo Bot Webhook',
    status: 'online',
    timestamp: new Date().toISOString(),
  });
}

export async function POST(req: NextRequest) {
  try {
    const rawBody = await req.json().catch(() => ({}));

    // Ghi log để theo dõi trên PM2
    console.log('[Zalo Webhook Event]:', JSON.stringify(rawBody, null, 2));

    // Zalo có thể bọc message trong result hoặc ở root
    const msg = rawBody?.result?.message || rawBody?.message;
    const eventName = rawBody?.result?.event_name || rawBody?.event_name;
    const chat = msg?.chat;
    const from = msg?.from;

    // Lấy Chat ID từ chat hoặc from
    const chatId = chat?.id ? String(chat.id) : (from?.id ? String(from.id) : null);
    const chatType = chat?.chat_type || 'PRIVATE';
    const senderName = from?.display_name || chat?.title || 'Quản lý Chum Chum';

    // Tin nhắc bot trong 1 nhóm khác không được đổi nơi nhận cảnh báo đã cấu hình
    const configured = chatType === 'GROUP' ? (await getZaloNotificationConfig()).ChatId : null;
    if (chatId && !(configured && configured !== chatId)) {
      console.log(`[Zalo Webhook] Nhận tin nhắn từ ChatId: ${chatId} (${senderName}, Type: ${chatType})`);

      // Tự động lưu ChatId vào Database nếu cấu hình đang dùng Bot
      const updateSql = `
        UPDATE ZaloNotificationConfigs
        SET ChatId = @ChatId,
            Method = 'bot',
            IsEnabled = 1,
            LastStatus = @LastStatus,
            UpdatedAt = SYSDATETIME(),
            UpdatedBy = @UpdatedBy
        WHERE Id = 1;
      `;
      await executeNonQuery(updateSql, {
        ChatId: { type: sql.NVarChar(100), value: chatId },
        LastStatus: { type: sql.NVarChar(500), value: `Kết nối thành công ChatId ${chatId} (${senderName})` },
        UpdatedBy: { type: sql.NVarChar(50), value: 'zalo-webhook' },
      }).catch(err => console.error('Error auto-updating ChatId from Webhook:', err));

      // Trả lời phản hồi ngay cho người dùng trên Zalo
      const cfg = await getZaloNotificationConfig();
      if (cfg.BotToken) {
        const replyText =
          `🥖 [CHUM CHUM BAKERY] XIN CHÀO ${senderName.toUpperCase()}! 🎉\n\n` +
          `✅ Hệ thống Quản lý Kho đã kết nối thành công với tài khoản Zalo của bạn.\n` +
          `🆔 Mã Chat ID: ${chatId} (${chatType})\n` +
          `⏰ Lịch thông báo: Tự động gửi cảnh báo các mặt hàng chạm tồn tối thiểu vào lúc 08:00 sáng hàng ngày.\n\n` +
          `🌐 Quản lý kho: https://kho.chumchumbakery.com`;

        // Gửi ngầm không làm chậm response của webhook
        sendRawZaloMessage(
          { ...cfg, ChatId: chatId },
          replyText
        ).then(res => {
          console.log('[Zalo Webhook Auto-Reply Result]:', res);
        }).catch(err => {
          console.error('[Zalo Webhook Auto-Reply Error]:', err);
        });
      }
    }

    // Zalo webhook yêu cầu phản hồi 200 OK
    return NextResponse.json({ ok: true, message: 'Success' });
  } catch (err: any) {
    console.error('Webhook POST Handler Error:', err);
    return NextResponse.json({ ok: true, error: err.message }, { status: 200 });
  }
}
