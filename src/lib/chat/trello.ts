import { fetchJson } from './common';
import { getSettings } from './store';

const API = 'https://api.trello.com/1';

/** Trello đã được thay bằng bảng công việc trong app "Chum Chum Bếp" → mặc định TẮT, bật lại ở Cài đặt kênh chat. */
export async function isTrelloEnabled() {
  const s = await getSettings(['trello_enabled']);
  return s.trello_enabled === '1';
}

export async function getTrelloConfig() {
  const s = await getSettings(['trello_api_key', 'trello_token', 'trello_board_id', 'trello_list_id']);
  return {
    apiKey: s.trello_api_key || process.env.TRELLO_API_KEY || '',
    token: s.trello_token || process.env.TRELLO_TOKEN || '',
    boardId: s.trello_board_id || '',
    listId: s.trello_list_id || process.env.TRELLO_LIST_ID || '',
  };
}

function auth(apiKey: string, token: string) {
  return `key=${encodeURIComponent(apiKey)}&token=${encodeURIComponent(token)}`;
}

/** Danh sách board kèm list (để chọn bằng dropdown). */
export async function fetchTrelloBoards(apiKey: string, token: string) {
  const d = await fetchJson(`${API}/members/me/boards?filter=open&fields=name&lists=open&list_fields=name&${auth(apiKey, token)}`);
  if (!Array.isArray(d)) throw new Error('Trello: ' + (d?.raw || d?.error?.message || 'API key / token không hợp lệ'));
  return d.map((b: any) => ({ id: b.id, name: b.name, lists: (b.lists || []).map((l: any) => ({ id: l.id, name: l.name })) }));
}

export async function createTrelloCard(card: { name: string; desc: string; due?: Date | null }) {
  const cfg = await getTrelloConfig();
  if (!cfg.apiKey || !cfg.token || !cfg.listId) {
    throw new Error('Chưa cấu hình Trello (API key, token, list nhận đơn) trong Cài đặt kênh chat');
  }
  const body = new URLSearchParams({ idList: cfg.listId, name: card.name.slice(0, 500), desc: card.desc.slice(0, 16000), pos: 'top' });
  if (card.due) body.set('due', card.due.toISOString());
  const d = await fetchJson(`${API}/cards?${auth(cfg.apiKey, cfg.token)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body,
  });
  if (!d?.id) throw new Error('Trello: ' + (d?.raw || d?.error?.message || 'không tạo được thẻ'));
  return { id: String(d.id), url: String(d.shortUrl || d.url) };
}

export async function addTrelloComment(cardId: string, text: string) {
  if (!(await isTrelloEnabled())) return;
  const cfg = await getTrelloConfig();
  if (!cfg.apiKey || !cfg.token) return;
  await fetchJson(`${API}/cards/${cardId}/actions/comments?${auth(cfg.apiKey, cfg.token)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ text }),
  }).catch(() => {});
}
