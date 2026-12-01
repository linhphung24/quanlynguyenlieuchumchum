import { NextRequest } from 'next/server';
import { getChatBus, ChatEvent } from '@/lib/chat/bus';
import { restoreZaloPersonalSessions } from '@/lib/chat/zaloPersonal';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

/**
 * Server-Sent Events: đẩy sự kiện (chỉ ID, không kèm nội dung) cho trình duyệt.
 * Client nhận rồi tự tải lại dữ liệu cần thiết.
 */
export async function GET(req: NextRequest) {
  restoreZaloPersonalSessions().catch(() => {});
  const bus = getChatBus();
  const encoder = new TextEncoder();
  let cleanup = () => {};

  const stream = new ReadableStream({
    start(controller) {
      const send = (chunk: string) => {
        try {
          controller.enqueue(encoder.encode(chunk));
        } catch {
          cleanup();
        }
      };
      const onEvent = (evt: ChatEvent) => send(`event: chat\ndata: ${JSON.stringify(evt)}\n\n`);
      const ping = setInterval(() => send(`: ping ${Date.now()}\n\n`), 25000);
      bus.on('chat', onEvent);
      cleanup = () => {
        clearInterval(ping);
        bus.off('chat', onEvent);
      };
      send(`retry: 3000\nevent: ready\ndata: {}\n\n`);
      req.signal.addEventListener('abort', () => {
        cleanup();
        try {
          controller.close();
        } catch {}
      });
    },
    cancel() {
      cleanup();
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    },
  });
}
