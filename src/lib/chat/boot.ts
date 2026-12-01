import { restoreZaloPersonalSessions } from './zaloPersonal';
import { startPushListener } from './push';

/** Tác vụ nền khi server khởi động (chỉ chạy trên runtime Node.js). */
export function startChatBackground() {
  // Thông báo đẩy tin nhắn mới (Web Push) — độc lập với Zalo cá nhân
  startPushListener();
  if (process.env.CHAT_DISABLE_ZALO_PERSONAL === '1') return;
  setTimeout(() => {
    restoreZaloPersonalSessions().catch((e) => console.error('[chat-boot] restore Zalo personal failed', e));
  }, 3000);
}
