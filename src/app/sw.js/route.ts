/**
 * Service worker phục vụ ở /sw.js (route handler thay cho thư mục public/ — bản deploy standalone không chép public/).
 * Chỉ xử lý thông báo đẩy; KHÔNG cache trang/API để tránh lỗi dữ liệu cũ.
 */
export const dynamic = 'force-static';

const SW = `
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

// Chrome/Edge cho phép bỏ qua thông báo khi app đang mở và đang nhìn;
// Safari (iOS/macOS) và Firefox bắt buộc hiện thông báo cho mỗi lần đẩy, nếu không sẽ bị thu hồi quyền.
const UA = self.navigator.userAgent || '';
const CAN_SKIP_WHEN_FOCUSED = /Chrome\\//.test(UA) && !/CriOS|FxiOS/.test(UA);

self.addEventListener('push', (event) => {
  let d = {};
  try {
    d = event.data ? event.data.json() : {};
  } catch (e) {
    d = { title: 'Tin nhắn mới', body: event.data ? event.data.text() : '' };
  }
  event.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const focused = wins.find((c) => c.focused && c.visibilityState === 'visible');
    if (focused && CAN_SKIP_WHEN_FOCUSED && d.tag !== 'chat-test') {
      focused.postMessage({ type: 'chat-push', payload: d });
      return;
    }
    await self.registration.showNotification(d.title || 'Tin nhắn mới', {
      body: d.body || '',
      tag: d.tag || undefined,
      renotify: !!d.tag,
      icon: d.icon || '/pwa-icon/192',
      badge: '/pwa-icon/badge',
      data: { url: d.url || '/?tab=chat-inbox', threadId: d.threadId || null },
    });
  })());
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const data = event.notification.data || {};
  const url = new URL(data.url || '/?tab=chat-inbox', self.location.origin).href;
  event.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const win = wins.find((c) => new URL(c.url).origin === self.location.origin);
    if (win) {
      await win.focus();
      win.postMessage({ type: 'chat-open-thread', threadId: data.threadId });
      return;
    }
    await self.clients.openWindow(url);
  })());
});
`;

export function GET() {
  return new Response(SW, {
    headers: {
      'Content-Type': 'application/javascript; charset=utf-8',
      'Cache-Control': 'no-cache, no-store, must-revalidate',
      'Service-Worker-Allowed': '/',
    },
  });
}
