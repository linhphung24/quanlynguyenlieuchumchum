import { EventEmitter } from 'events';

/**
 * Bus sự kiện realtime trong tiến trình Node (PM2 chạy 1 instance).
 * Lưu trên globalThis để route handler, instrumentation và listener Zalo
 * (có thể nằm ở các bundle khác nhau) dùng chung 1 emitter.
 */
export type ChatEvent =
  | { type: 'message'; threadId: number; messageId: number; direction: 'in' | 'out'; msgType?: string }
  | { type: 'thread'; threadId: number }
  | { type: 'account'; accountId: number; status: string }
  | { type: 'order'; orderId: number };

const g = globalThis as unknown as { __chatBus?: EventEmitter };

export function getChatBus(): EventEmitter {
  if (!g.__chatBus) {
    g.__chatBus = new EventEmitter();
    g.__chatBus.setMaxListeners(500);
  }
  return g.__chatBus;
}

export function emitChat(evt: ChatEvent) {
  try {
    getChatBus().emit('chat', evt);
  } catch (e) {
    console.error('[chat-bus] emit error', e);
  }
}
