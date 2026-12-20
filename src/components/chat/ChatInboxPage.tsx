'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useApp } from '@/contexts/AppContext';
import {
  CHANNEL_META,
  Channel,
  RANK_META,
  fmtTime,
  fmtDateTime,
  initialsOf,
  playPing,
  useChatApi,
  useChatStream,
  OPEN_THREAD_KEY,
  OPEN_THREAD_EVENT,
} from './chatClient';
import CustomerPanel from './CustomerPanel';
import ChatOrderModal, { OrderPrefill } from './ChatOrderModal';
import PushSettingsPopover from './PushSettingsPopover';
import { SearchInput } from '@/components/shared/ui';

interface PendingFile {
  key: string;
  file: File;
  preview: string | null;
}

const MAX_ATTACH_BYTES = 25 * 1024 * 1024;
const MAX_ATTACH_FILES = 10;

function fmtSize(n: number) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

interface Thread {
  Id: number;
  AccountId: number;
  Channel: Channel;
  LastMessage: string | null;
  LastMessageAt: string | null;
  LastDirection: 'in' | 'out' | null;
  UnreadCount: number;
  Status: 'open' | 'done';
  AssignedTo: string | null;
  ContactId: number | null;
  AccountName: string;
  AccountAvatar: string | null;
  AccountActive: boolean;
  DisplayName: string | null;
  AvatarUrl: string | null;
  ContactPhone: string | null;
  CustomerId: number | null;
  CustomerName: string | null;
  CustomerRank: string | null;
  /** Nhóm Zalo cá nhân */
  IsGroup?: boolean;
}

interface Message {
  Id: number;
  Direction: 'in' | 'out';
  MsgType: string;
  Content: string | null;
  Attachments: { type: string; url: string; name?: string; thumb?: string }[];
  SenderName: string | null;
  SentBy: string | null;
  SentAt: string;
}

interface Contact {
  Id: number;
  Channel: Channel;
  DisplayName: string | null;
  AvatarUrl: string | null;
  Phone: string | null;
  CustomerName: string | null;
  AccountName: string;
  ThreadId: number | null;
}

interface ChatAccount {
  Id: number;
  Channel: Channel;
  Name: string | null;
  AvatarUrl: string | null;
  Status: string;
  Live?: boolean;
}

const QUICK_REPLIES_KEY = 'chumchum_chat_quick_replies';
const DEFAULT_QUICK = [
  'Dạ Chum Chum chào anh/chị ạ, mình cần tư vấn bánh nào ạ?',
  'Dạ anh/chị cho em xin tên, SĐT và thời gian nhận bánh để em lên đơn ạ.',
  'Dạ đơn của mình đã được xác nhận, cảm ơn anh/chị ạ ❤️',
];

function Avatar({ url, name, channel, size = 'w-10 h-10' }: { url?: string | null; name?: string | null; channel: Channel; size?: string }) {
  return (
    <div className={`relative shrink-0 ${size}`}>
      {url ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={url} alt="" className={`${size} rounded-full object-cover border border-slate-200`} />
      ) : (
        <div className={`${size} rounded-full bg-gradient-to-br from-teal-100 to-slate-200 text-teal-800 flex items-center justify-center text-xs font-bold`}>
          {initialsOf(name)}
        </div>
      )}
      <span className={`absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full border-2 border-white ${CHANNEL_META[channel]?.dot}`} />
    </div>
  );
}

/** Nhãn tài khoản cửa hàng (Page / OA / số Zalo) mà hội thoại đi qua */
function AccountTag({ name, avatar, channel, className = '' }: { name?: string | null; avatar?: string | null; channel: Channel; className?: string }) {
  return (
    <span className={`inline-flex items-center gap-1 min-w-0 max-w-full ${className}`}>
      {avatar ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={avatar} alt="" className="w-3.5 h-3.5 rounded-full object-cover shrink-0" />
      ) : (
        <span className={`w-2 h-2 rounded-full shrink-0 ${CHANNEL_META[channel]?.dot}`} />
      )}
      <span className="truncate">{name || CHANNEL_META[channel]?.short}</span>
    </span>
  );
}

export default function ChatInboxPage() {
  const { user, toast, setActivePage } = useApp();
  const api = useChatApi();
  const me = user?.FullName || user?.Username || '';

  const [channel, setChannel] = useState<'all' | Channel>('all');
  const [accountId, setAccountId] = useState(0); // 0 = mọi tài khoản
  const [accounts, setAccounts] = useState<ChatAccount[]>([]);
  const [unreadByAccount, setUnreadByAccount] = useState<Record<string, number>>({});
  const [filter, setFilter] = useState<'all' | 'unread' | 'mine' | 'done'>('all');
  const [search, setSearch] = useState('');
  const [tab, setTab] = useState<'threads' | 'contacts'>('threads');
  const [threads, setThreads] = useState<Thread[]>([]);
  const [unreadByChannel, setUnreadByChannel] = useState<Record<string, number>>({});
  const [contacts, setContacts] = useState<Contact[]>([]);
  const [loadingThreads, setLoadingThreads] = useState(true);

  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [threadInfo, setThreadInfo] = useState<any>(null);
  const [threadCustomer, setThreadCustomer] = useState<any>(null);
  const [messages, setMessages] = useState<Message[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loadingMsgs, setLoadingMsgs] = useState(false);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [orderPrefill, setOrderPrefill] = useState<OrderPrefill | null>(null);
  // Trợ lý AI (chỉ tạo nháp) — bật / tắt ở Cài đặt kênh chat → Trợ lý AI
  const [aiFeatures, setAiFeatures] = useState({ chatSuggest: false, chatOrder: false });
  const [aiBusy, setAiBusy] = useState(false);
  const [panelKey, setPanelKey] = useState(0);
  const [quick, setQuick] = useState<string[]>(DEFAULT_QUICK);
  const [showQuick, setShowQuick] = useState(false);
  const [showPanel, setShowPanel] = useState(true);
  // Màn hình nhỏ (< lg): hồ sơ khách mở dạng ngăn trượt
  const [panelSheet, setPanelSheet] = useState(false);
  const [pending, setPending] = useState<PendingFile[]>([]);
  const [dragOver, setDragOver] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const imageInputRef = useRef<HTMLInputElement>(null);

  const bottomRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const selectedRef = useRef<number | null>(null);
  const messagesRef = useRef<Message[]>([]);
  selectedRef.current = selectedId;
  messagesRef.current = messages;

  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(QUICK_REPLIES_KEY) || 'null');
      if (Array.isArray(saved) && saved.length) setQuick(saved);
    } catch {}
  }, []);

  useEffect(() => {
    api<{ features: { chatSuggest: boolean; chatOrder: boolean } }>('/api/ai/settings')
      .then((d) => setAiFeatures({ chatSuggest: !!d.features?.chatSuggest, chatOrder: !!d.features?.chatOrder }))
      .catch(() => {});
  }, [api]);

  /** Gợi ý trả lời: ô soạn trống → AI soạn mới; đã gõ ý ngắn → AI viết lại cho lịch sự, đủ ý. Không tự gửi. */
  const aiSuggest = async () => {
    const threadId = selectedId;
    if (!threadId || aiBusy) return;
    setAiBusy(true);
    try {
      const r = await api<{ reply: string }>(`/api/chat/threads/${threadId}/ai`, {
        method: 'POST',
        body: { action: 'suggest', draft: text },
      });
      if (selectedRef.current === threadId) setText(r.reply);
    } catch (e) {
      toast('AI: ' + (e as Error).message, 'error');
    } finally {
      setAiBusy(false);
    }
  };

  // Mở thread được yêu cầu từ trang khác (CRM) hoặc từ thông báo đẩy (PushBridge)
  useEffect(() => {
    const consume = () => {
      try {
        const pending = Number(sessionStorage.getItem(OPEN_THREAD_KEY));
        if (pending) {
          sessionStorage.removeItem(OPEN_THREAD_KEY);
          openThread(pending);
        }
      } catch {}
    };
    consume();
    window.addEventListener(OPEN_THREAD_EVENT, consume);
    return () => window.removeEventListener(OPEN_THREAD_EVENT, consume);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Danh sách tài khoản (Page / OA / các số Zalo cá nhân) để lọc theo tài khoản
  const loadAccounts = useCallback(async () => {
    try {
      const d = await api<{ accounts: ChatAccount[] }>('/api/chat/accounts');
      setAccounts(d.accounts);
    } catch {}
  }, [api]);
  useEffect(() => {
    loadAccounts();
  }, [loadAccounts]);

  const channelAccounts = useMemo(() => accounts.filter((a) => channel === 'all' || a.Channel === channel), [accounts, channel]);
  const multiAccount = accounts.length > 1;
  useEffect(() => {
    if (accountId && !channelAccounts.some((a) => a.Id === accountId)) setAccountId(0);
  }, [accountId, channelAccounts]);

  // ── Tải danh sách hội thoại ──
  const loadThreads = useCallback(async () => {
    try {
      const qs = new URLSearchParams({ channel, search: search.trim() });
      if (accountId) qs.set('accountId', String(accountId));
      if (filter === 'unread') qs.set('filter', 'unread');
      if (filter === 'done') qs.set('filter', 'done');
      if (filter === 'mine') {
        qs.set('filter', 'mine');
        qs.set('user', me);
      }
      const d = await api<{ threads: Thread[]; unreadByChannel: Record<string, number>; unreadByAccount: Record<string, number> }>(
        `/api/chat/threads?${qs}`
      );
      setThreads(d.threads);
      setUnreadByChannel(d.unreadByChannel || {});
      setUnreadByAccount(d.unreadByAccount || {});
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setLoadingThreads(false);
    }
  }, [api, channel, accountId, filter, search, me, toast]);

  const loadContacts = useCallback(async () => {
    try {
      const qs = new URLSearchParams({ channel, search: search.trim() });
      if (accountId) qs.set('accountId', String(accountId));
      const d = await api<{ contacts: Contact[] }>(`/api/chat/contacts?${qs}`);
      setContacts(d.contacts);
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  }, [api, channel, accountId, search, toast]);

  useEffect(() => {
    const t = setTimeout(() => (tab === 'threads' ? loadThreads() : loadContacts()), search ? 300 : 0);
    return () => clearTimeout(t);
  }, [tab, loadThreads, loadContacts, search]);

  // ── Tin nhắn của thread đang chọn ──
  const scrollToBottom = (smooth = false) =>
    requestAnimationFrame(() => bottomRef.current?.scrollIntoView({ behavior: smooth ? 'smooth' : 'auto', block: 'end' }));

  const markRead = useCallback(
    (id: number) => {
      api(`/api/chat/threads/${id}`, { method: 'PATCH', body: { read: true } }).catch(() => {});
      setThreads((ts) => ts.map((t) => (t.Id === id ? { ...t, UnreadCount: 0 } : t)));
    },
    [api]
  );

  const openThread = useCallback(
    async (id: number) => {
      setSelectedId(id);
      setLoadingMsgs(true);
      setMessages([]);
      try {
        const d = await api<any>(`/api/chat/threads/${id}?limit=50`);
        if (selectedRef.current !== id) return;
        setThreadInfo(d.thread);
        setThreadCustomer(d.customer);
        setMessages(d.messages);
        setHasMore(d.hasMore);
        scrollToBottom();
        if (d.thread.UnreadCount > 0) markRead(id);
      } catch (e) {
        toast((e as Error).message, 'error');
      } finally {
        setLoadingMsgs(false);
      }
    },
    [api, markRead, toast]
  );

  const refreshThreadInfo = useCallback(async () => {
    if (!selectedId) return;
    try {
      const d = await api<any>(`/api/chat/threads/${selectedId}?limit=1`);
      setThreadInfo(d.thread);
      setThreadCustomer(d.customer);
      setPanelKey((k) => k + 1);
    } catch {}
  }, [api, selectedId]);

  const loadOlder = async () => {
    if (!selectedId || !messages.length) return;
    const el = scrollRef.current;
    const prevHeight = el?.scrollHeight || 0;
    try {
      const d = await api<any>(`/api/chat/threads/${selectedId}?limit=50&before=${messages[0].Id}`);
      setMessages((ms) => [...d.messages, ...ms]);
      setHasMore(d.hasMore);
      requestAnimationFrame(() => {
        if (el) el.scrollTop = el.scrollHeight - prevHeight;
      });
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };

  const fetchNewMessages = useCallback(
    async (id: number) => {
      const last = messagesRef.current[messagesRef.current.length - 1];
      try {
        const d = await api<any>(`/api/chat/threads/${id}?limit=100${last ? `&after=${last.Id}` : ''}`);
        if (selectedRef.current !== id) return;
        if (d.messages.length) {
          setMessages((ms) => {
            const ids = new Set(ms.map((m) => m.Id));
            return [...ms, ...d.messages.filter((m: Message) => !ids.has(m.Id))];
          });
          scrollToBottom(true);
        }
        setThreadInfo(d.thread);
        setThreadCustomer(d.customer);
      } catch {}
    },
    [api]
  );

  // ── Realtime ──
  const reloadTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scheduleReload = useCallback(() => {
    if (reloadTimer.current) clearTimeout(reloadTimer.current);
    reloadTimer.current = setTimeout(() => loadThreads(), 400);
  }, [loadThreads]);

  useChatStream(
    (ev) => {
      if (ev.type === 'message' && ev.threadId) {
        if (ev.threadId === selectedRef.current) {
          fetchNewMessages(ev.threadId);
          if (ev.direction === 'in' && document.visibilityState === 'visible') markRead(ev.threadId);
        }
        if (ev.direction === 'in' && ev.msgType !== 'call' && (ev.threadId !== selectedRef.current || document.visibilityState !== 'visible')) playPing();
        scheduleReload();
      } else if (ev.type === 'thread') {
        scheduleReload();
        if (ev.threadId === selectedRef.current) refreshThreadInfo();
      } else if (ev.type === 'account') {
        loadAccounts();
      }
    },
    () => {
      scheduleReload();
      if (selectedRef.current) fetchNewMessages(selectedRef.current);
    }
  );

  // Số tin chưa đọc lên tiêu đề tab trình duyệt
  const totalUnread = useMemo(() => Object.values(unreadByChannel).reduce((a, b) => a + b, 0), [unreadByChannel]);
  useEffect(() => {
    const base = 'Chum Chum';
    document.title = totalUnread > 0 ? `(${totalUnread}) Tin nhắn mới · ${base}` : base;
    // Số trên biểu tượng app (PWA đã cài trên điện thoại / máy tính)
    try {
      const nav = navigator as any;
      if (totalUnread > 0) nav.setAppBadge?.(totalUnread)?.catch?.(() => {});
      else nav.clearAppBadge?.()?.catch?.(() => {});
    } catch {}
    return () => {
      document.title = base;
    };
  }, [totalUnread]);

  // ── Tệp đính kèm chờ gửi ──
  const addFiles = (list: FileList | File[] | null) => {
    if (!list) return;
    const incoming = Array.from(list);
    const ok: PendingFile[] = [];
    for (const f of incoming) {
      if (f.size > MAX_ATTACH_BYTES) {
        toast(`"${f.name}" vượt quá 25 MB`, 'error');
        continue;
      }
      // Ảnh dán từ clipboard thường tên "image.png" — đặt tên theo thời gian cho dễ phân biệt
      const file =
        f.name === 'image.png' || !f.name
          ? new File([f], `anh-${new Date().toISOString().replace(/[-:T.Z]/g, '').slice(0, 14)}.${(f.type.split('/')[1] || 'png').replace('jpeg', 'jpg')}`, { type: f.type })
          : f;
      ok.push({ key: `${Date.now()}-${Math.random()}`, file, preview: file.type.startsWith('image/') ? URL.createObjectURL(file) : null });
    }
    setPending((p) => {
      const merged = [...p, ...ok];
      if (merged.length > MAX_ATTACH_FILES) {
        toast(`Tối đa ${MAX_ATTACH_FILES} tệp mỗi lần gửi`, 'error');
        merged.slice(MAX_ATTACH_FILES).forEach((x) => x.preview && URL.revokeObjectURL(x.preview));
        return merged.slice(0, MAX_ATTACH_FILES);
      }
      return merged;
    });
  };

  const removePending = (key: string) =>
    setPending((p) => {
      const x = p.find((i) => i.key === key);
      if (x?.preview) URL.revokeObjectURL(x.preview);
      return p.filter((i) => i.key !== key);
    });

  // Đổi hội thoại → bỏ tệp đang chờ (tránh gửi nhầm khách)
  useEffect(() => {
    setPending((p) => {
      p.forEach((x) => x.preview && URL.revokeObjectURL(x.preview));
      return [];
    });
    setPanelSheet(false);
  }, [selectedId]);

  // ── Gửi tin ──
  const send = async (content?: string) => {
    const body = (content ?? text).trim();
    const files = content === undefined ? pending : [];
    if ((!body && !files.length) || !selectedId) return;
    setSending(true);
    try {
      if (files.length) {
        const fd = new FormData();
        if (body) fd.append('text', body);
        files.forEach((p) => fd.append('files', p.file, p.file.name));
        try {
          await api(`/api/chat/threads/${selectedId}/send`, { method: 'POST', body: fd });
        } finally {
          // Dù lỗi giữa chừng, phần đã gửi đã nằm trong lịch sử → làm mới để thấy
          await fetchNewMessages(selectedId).catch(() => {});
        }
        files.forEach((x) => x.preview && URL.revokeObjectURL(x.preview));
        setPending([]);
      } else {
        await api(`/api/chat/threads/${selectedId}/send`, { method: 'POST', body: { text: body } });
      }
      if (content === undefined) setText('');
      await fetchNewMessages(selectedId);
      scheduleReload();
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setSending(false);
    }
  };

  const patchThread = async (body: Record<string, unknown>) => {
    if (!selectedId) return;
    try {
      await api(`/api/chat/threads/${selectedId}`, { method: 'PATCH', body });
      refreshThreadInfo();
      scheduleReload();
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };

  /** Đánh dấu chưa đọc rồi đóng hội thoại (để mở lại không tự đánh dấu đã đọc) */
  const markUnread = async () => {
    const id = selectedId;
    if (!id) return;
    try {
      await api(`/api/chat/threads/${id}`, { method: 'PATCH', body: { unread: true } });
      setThreads((ts) => ts.map((t) => (t.Id === id ? { ...t, UnreadCount: Math.max(1, t.UnreadCount) } : t)));
      setSelectedId(null);
      scheduleReload();
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };

  const openContact = async (c: Contact) => {
    try {
      const { threadId } = await api<{ threadId: number }>(`/api/chat/contacts/${c.Id}`, { method: 'POST', body: { action: 'open-thread' } });
      setTab('threads');
      openThread(threadId);
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };

  const saveQuick = (list: string[]) => {
    setQuick(list);
    try {
      localStorage.setItem(QUICK_REPLIES_KEY, JSON.stringify(list));
    } catch {}
  };

  const selected = threads.find((t) => t.Id === selectedId);
  const headerName = threadInfo?.DisplayName || selected?.DisplayName || 'Khách hàng';
  const headerChannel: Channel = (threadInfo?.Channel || selected?.Channel || 'facebook') as Channel;
  const headerAccountName: string | null = threadInfo?.AccountName || selected?.AccountName || null;
  const headerAccountAvatar: string | null = threadInfo?.AccountAvatar || selected?.AccountAvatar || null;
  const isGroupThread = String(threadInfo?.PlatformThreadId || '').startsWith('g:') || !!selected?.IsGroup;

  // Nhóm tin theo ngày
  const grouped = useMemo(() => {
    const out: { day: string; items: Message[] }[] = [];
    for (const m of messages) {
      const day = new Date(m.SentAt).toLocaleDateString('vi-VN', { weekday: 'long', day: '2-digit', month: '2-digit', year: 'numeric' });
      const g = out[out.length - 1];
      if (g && g.day === day) g.items.push(m);
      else out.push({ day, items: [m] });
    }
    return out;
  }, [messages]);

  return (
    <div className="flex h-full bg-white">
      {/* ── Cột 1: danh sách ── */}
      <aside className={`w-full md:w-80 border-r border-slate-200 flex flex-col min-h-0 ${selectedId ? 'hidden md:flex' : 'flex'}`}>
        <div className="p-3 space-y-2 border-b border-slate-100">
          <div className="flex gap-1 overflow-x-auto">
            {(['all', 'facebook', 'zalo_oa', 'zalo_personal'] as const).map((c) => {
              const n = c === 'all' ? totalUnread : unreadByChannel[c] || 0;
              return (
                <button
                  key={c}
                  onClick={() => setChannel(c)}
                  className={`shrink-0 px-2.5 py-1 rounded-full text-[11px] border flex items-center gap-1 ${
                    channel === c ? 'bg-teal-600 text-white border-teal-600' : 'bg-white text-slate-600 border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  {c === 'all' ? 'Tất cả' : `${CHANNEL_META[c].icon} ${CHANNEL_META[c].short}`}
                  {n > 0 && <span className={`px-1 rounded-full text-[9px] ${channel === c ? 'bg-white/25' : 'bg-red-500 text-white'}`}>{n}</span>}
                </button>
              );
            })}
          </div>
          {channelAccounts.length > 1 && (
            <select
              value={accountId}
              onChange={(e) => setAccountId(Number(e.target.value))}
              className="w-full text-base md:text-[11px] border border-slate-200 rounded-lg px-2 py-1.5 bg-white"
              title="Lọc theo tài khoản nhận tin"
            >
              <option value={0}>Tất cả tài khoản ({channelAccounts.length})</option>
              {channelAccounts.map((a) => {
                const n = unreadByAccount[a.Id] || 0;
                return (
                  <option key={a.Id} value={a.Id}>
                    {CHANNEL_META[a.Channel].short} · {a.Name || a.Id}
                    {n ? ` (${n} chưa đọc)` : ''}
                  </option>
                );
              })}
            </select>
          )}
          <SearchInput value={search} onChange={setSearch} placeholder="Tìm tên, SĐT, nội dung…" className="w-full" />
          <div className="flex items-center justify-between">
            <div className="flex rounded-lg border border-slate-200 overflow-hidden text-[11px]">
              <button onClick={() => setTab('threads')} className={`px-2.5 py-1 ${tab === 'threads' ? 'bg-slate-800 text-white' : 'bg-white text-slate-600'}`}>
                Hội thoại
              </button>
              <button onClick={() => setTab('contacts')} className={`px-2.5 py-1 ${tab === 'contacts' ? 'bg-slate-800 text-white' : 'bg-white text-slate-600'}`}>
                Danh bạ
              </button>
            </div>
            <div className="flex items-center gap-1.5">
            <PushSettingsPopover />
            {tab === 'threads' && (
              <select
                value={filter}
                onChange={(e) => setFilter(e.target.value as any)}
                className="text-[11px] border border-slate-200 rounded-lg px-1.5 py-1 bg-white"
              >
                <option value="all">Tất cả</option>
                <option value="unread">Chưa đọc</option>
                <option value="mine">Tôi phụ trách</option>
                <option value="done">Đã xử lý xong</option>
              </select>
            )}
            </div>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto">
          {tab === 'threads' ? (
            loadingThreads ? (
              <div className="p-6 text-center text-xs text-slate-400">Đang tải…</div>
            ) : threads.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-400 space-y-2">
                <div>Chưa có hội thoại nào.</div>
                <button onClick={() => setActivePage('chat-settings')} className="text-teal-700 underline">
                  Kết nối kênh chat
                </button>
              </div>
            ) : (
              threads.map((t) => {
                const active = t.Id === selectedId;
                const unread = t.UnreadCount > 0;
                return (
                  <button
                    key={t.Id}
                    onClick={() => openThread(t.Id)}
                    className={`w-full text-left px-3 py-2.5 flex gap-2.5 border-b border-slate-50 ${active ? 'bg-teal-50' : 'hover:bg-slate-50'}`}
                  >
                    <Avatar url={t.AvatarUrl} name={t.DisplayName} channel={t.Channel} />
                    <div className="flex-1 min-w-0">
                      <div className="flex justify-between gap-2">
                        <span className={`text-xs truncate ${unread ? 'font-bold text-slate-900' : 'font-medium text-slate-700'}`}>
                          {t.CustomerName || t.DisplayName || 'Khách hàng'}
                        </span>
                        <span className="text-[10px] text-slate-400 shrink-0">{fmtTime(t.LastMessageAt)}</span>
                      </div>
                      <div className="flex justify-between gap-2 mt-0.5">
                        <span className={`text-[11px] truncate ${unread ? 'text-slate-800 font-medium' : 'text-slate-500'}`}>
                          {t.LastDirection === 'out' ? 'Bạn: ' : ''}
                          {t.LastMessage}
                        </span>
                        {unread && <span className="shrink-0 min-w-[18px] h-[18px] px-1 rounded-full bg-red-500 text-white text-[10px] flex items-center justify-center">{t.UnreadCount}</span>}
                      </div>
                      <div className="flex gap-1 mt-1 items-center min-w-0">
                        {t.IsGroup && <span className="text-[9px] text-slate-500 bg-slate-100 rounded px-1 py-px shrink-0">Nhóm</span>}
                        {multiAccount && (
                          <AccountTag
                            name={t.AccountName}
                            avatar={t.AccountAvatar}
                            channel={t.Channel}
                            className="text-[9px] text-slate-500 bg-slate-100 rounded px-1 py-px max-w-[55%]"
                          />
                        )}
                        {t.CustomerRank && (
                          <span className={`text-[9px] px-1 rounded border ${(RANK_META[t.CustomerRank] || RANK_META.regular).cls}`}>
                            {(RANK_META[t.CustomerRank] || RANK_META.regular).label}
                          </span>
                        )}
                        {t.AssignedTo && <span className="text-[9px] text-slate-400 truncate">👤 {t.AssignedTo}</span>}
                        {t.Status === 'done' && <span className="text-[9px] text-emerald-600">✓ xong</span>}
                      </div>
                    </div>
                  </button>
                );
              })
            )
          ) : contacts.length === 0 ? (
            <div className="p-6 text-center text-xs text-slate-400">Chưa có danh bạ. Vào Cài đặt kênh → Đồng bộ.</div>
          ) : (
            contacts.map((c) => (
              <button key={c.Id} onClick={() => openContact(c)} className="w-full text-left px-3 py-2 flex gap-2.5 items-center border-b border-slate-50 hover:bg-slate-50">
                <Avatar url={c.AvatarUrl} name={c.DisplayName} channel={c.Channel} size="w-8 h-8" />
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-medium text-slate-700 truncate">{c.DisplayName || 'Không tên'}</div>
                  <div className="text-[10px] text-slate-400 truncate">
                    {CHANNEL_META[c.Channel].short} · {c.AccountName}
                    {c.CustomerName ? ` · KH: ${c.CustomerName}` : ''}
                    {c.Phone ? ` · ${c.Phone}` : ''}
                  </div>
                </div>
              </button>
            ))
          )}
        </div>
      </aside>

      {/* ── Cột 2: hội thoại ── */}
      <section
        className={`relative flex-1 flex flex-col min-w-0 min-h-0 bg-slate-50 ${selectedId ? 'flex' : 'hidden md:flex'}`}
        onDragOver={(e) => {
          if (!selectedId || selected?.AccountActive === false || !e.dataTransfer.types.includes('Files')) return;
          e.preventDefault();
          setDragOver(true);
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node)) setDragOver(false);
        }}
        onDrop={(e) => {
          if (!dragOver) return;
          e.preventDefault();
          setDragOver(false);
          addFiles(e.dataTransfer.files);
        }}
      >
        {dragOver && (
          <div className="absolute inset-0 z-20 bg-teal-50/90 border-2 border-dashed border-teal-400 rounded-lg flex items-center justify-center text-teal-700 text-sm font-semibold pointer-events-none">
            📎 Thả ảnh / tệp vào đây để đính kèm
          </div>
        )}
        {!selectedId ? (
          <div className="flex-1 flex flex-col items-center justify-center text-slate-400 text-xs gap-2">
            <div className="text-4xl">💬</div>
            Chọn một hội thoại để bắt đầu trả lời
          </div>
        ) : (
          <>
            <div className="px-2 md:px-4 py-2 md:py-2.5 bg-white border-b border-slate-200 flex items-center gap-2 md:gap-3">
              <button onClick={() => setSelectedId(null)} className="md:hidden text-slate-500 text-xl px-2 py-1" aria-label="Quay lại danh sách">
                ←
              </button>
              <Avatar url={threadInfo?.ContactAvatar || selected?.AvatarUrl} name={headerName} channel={headerChannel} size="w-9 h-9" />
              <div className="flex-1 min-w-0">
                <div className="text-sm font-semibold text-slate-800 truncate">{headerName}</div>
                <div className="text-[11px] text-slate-500 flex items-center gap-1 min-w-0">
                  <span className={`px-1 rounded border shrink-0 ${CHANNEL_META[headerChannel].chip}`}>{CHANNEL_META[headerChannel].short}</span>
                  <AccountTag name={headerAccountName} avatar={headerAccountAvatar} channel={headerChannel} className="font-medium text-slate-600" />
                  {threadInfo?.AssignedTo ? <span className="truncate hidden sm:inline">· 👤 {threadInfo.AssignedTo}</span> : null}
                </div>
              </div>
              <div className="flex gap-1.5 shrink-0">
                <button
                  onClick={() =>
                    setOrderPrefill({
                      threadId: selectedId,
                      customerId: threadCustomer?.Id ?? null,
                      customerName: threadCustomer?.Name || threadInfo?.DisplayName || '',
                      phone: threadCustomer?.Phone || threadInfo?.ContactPhone || '',
                      address: threadCustomer?.Address || '',
                      customerPoints: Number(threadCustomer?.Points) || 0,
                    })
                  }
                  title="Tạo đơn"
                  className="text-[11px] px-2.5 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-700 text-white font-semibold"
                >
                  🧾<span className="hidden sm:inline"> Tạo đơn</span>
                </button>
                {threadInfo?.AssignedTo !== me && (
                  <button
                    onClick={() => patchThread({ assignTo: 'me' })}
                    title="Nhận xử lý"
                    className="text-[11px] px-2.5 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 bg-white"
                  >
                    ✋<span className="hidden sm:inline"> Nhận xử lý</span>
                  </button>
                )}
                <button
                  onClick={markUnread}
                  title="Đánh dấu chưa đọc"
                  className="text-[11px] px-2.5 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 bg-white"
                >
                  ●<span className="hidden sm:inline"> Chưa đọc</span>
                </button>
                <button
                  onClick={() => patchThread({ status: threadInfo?.Status === 'done' ? 'open' : 'done' })}
                  title={threadInfo?.Status === 'done' ? 'Mở lại' : 'Đánh dấu xong'}
                  className="text-[11px] px-2.5 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 bg-white"
                >
                  {threadInfo?.Status === 'done' ? '↺' : '✓'}
                  <span className="hidden sm:inline">{threadInfo?.Status === 'done' ? ' Mở lại' : ' Xong'}</span>
                </button>
                <button
                  onClick={() => setShowPanel((v) => !v)}
                  title="Hồ sơ khách"
                  className="hidden lg:block text-[11px] px-2.5 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 bg-white"
                >
                  👤
                </button>
                <button
                  onClick={() => setPanelSheet(true)}
                  title="Hồ sơ khách"
                  className="lg:hidden text-[11px] px-2.5 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 bg-white"
                >
                  👤
                </button>
              </div>
            </div>

            <div ref={scrollRef} className="flex-1 overflow-y-auto px-2.5 md:px-4 py-3 space-y-1 overscroll-contain">
              {hasMore && (
                <div className="text-center mb-2">
                  <button onClick={loadOlder} className="text-[11px] px-3 py-1 rounded-full bg-white border border-slate-200 text-slate-600 hover:bg-slate-100">
                    Tải tin nhắn cũ hơn
                  </button>
                </div>
              )}
              {loadingMsgs && <div className="text-center text-xs text-slate-400 py-6">Đang tải tin nhắn…</div>}
              {grouped.map((g) => (
                <div key={g.day} className="space-y-1">
                  <div className="text-center my-3">
                    <span className="text-[10px] text-slate-500 bg-slate-200/70 rounded-full px-2.5 py-0.5">{g.day}</span>
                  </div>
                  {g.items.map((m) => {
                    const out = m.Direction === 'out';
                    return (
                      m.MsgType === 'call' ? (
                        <div key={m.Id} className="flex justify-center my-1.5">
                          <span
                            className={`inline-flex items-center gap-1.5 text-[11px] px-3 py-1 rounded-full border ${
                              /nhỡ/i.test(m.Content || '') ? 'bg-red-50 border-red-200 text-red-700' : 'bg-white border-slate-200 text-slate-600'
                            }`}
                          >
                            📞 {out ? 'Gọi đi' : 'Khách gọi'} · {m.Content || 'Cuộc gọi'} ·{' '}
                            {new Date(m.SentAt).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })}
                          </span>
                        </div>
                      ) :
                      <div key={m.Id} className={`flex ${out ? 'justify-end' : 'justify-start'}`}>
                        <div className={`max-w-[85%] md:max-w-[75%] ${out ? 'items-end' : 'items-start'} flex flex-col`}>
                          {isGroupThread && !out && m.SenderName && (
                            <span className="text-[10px] text-slate-500 font-medium px-1 mb-0.5">{m.SenderName}</span>
                          )}
                          <div
                            className={`px-3 py-2 rounded-2xl text-[13px] leading-snug whitespace-pre-wrap break-words ${
                              out ? 'bg-teal-600 text-white rounded-br-md' : 'bg-white text-slate-800 border border-slate-200 rounded-bl-md'
                            }`}
                          >
                            {m.Attachments?.map((a, i) =>
                              a.type === 'image' || a.type === 'sticker' ? (
                                <a key={i} href={a.url} target="_blank" rel="noreferrer">
                                  {/* eslint-disable-next-line @next/next/no-img-element */}
                                  <img src={a.thumb || a.url} alt="" className="max-w-[240px] max-h-60 rounded-lg mb-1" />
                                </a>
                              ) : a.type === 'video' ? (
                                <video key={i} src={a.url} controls preload="metadata" className="max-w-[260px] max-h-64 rounded-lg mb-1 bg-black" />
                              ) : a.type === 'audio' ? (
                                <audio key={i} src={a.url} controls preload="none" className="max-w-[260px] mb-1" />
                              ) : (
                                <a key={i} href={a.url} target="_blank" rel="noreferrer" className="underline block mb-1">
                                  📎 {a.name || 'Tệp đính kèm'}
                                </a>
                              )
                            )}
                            {m.Content || (!m.Attachments?.length ? (m.MsgType === 'sticker' ? '[Sticker]' : '[Tin nhắn không hỗ trợ hiển thị]') : null)}
                          </div>
                          <span className="text-[10px] text-slate-400 mt-0.5 px-1">
                            {out && (
                              <>
                                {m.SentBy ? `${m.SentBy} · ` : 'Gửi từ app gốc · '}
                                {multiAccount && headerAccountName ? `${headerAccountName} · ` : ''}
                              </>
                            )}
                            {new Date(m.SentAt).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              ))}
              <div ref={bottomRef} />
            </div>

            {/* Composer */}
            <div className="bg-white border-t border-slate-200 p-2 md:p-3 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
              {!threadInfo || selected?.AccountActive === false ? (
                <div className="text-[11px] text-red-600">Tài khoản kênh này đã ngắt kết nối — không thể gửi tin.</div>
              ) : (
                <>
                  {multiAccount && (
                    <div className="mb-1.5 flex items-center gap-1 text-[10px] text-slate-500 min-w-0">
                      <span className="shrink-0">Gửi từ:</span>
                      <AccountTag name={headerAccountName} avatar={headerAccountAvatar} channel={headerChannel} className="font-semibold text-slate-700" />
                    </div>
                  )}
                  {showQuick && (
                    <div className="mb-2 flex flex-wrap gap-1.5">
                      {quick.map((q, i) => (
                        <span key={i} className="group inline-flex items-center gap-1 text-[11px] bg-slate-100 hover:bg-teal-50 border border-slate-200 rounded-full pl-2.5 pr-1 py-1">
                          <button onClick={() => setText((t) => (t ? t + ' ' : '') + q)} className="max-w-[260px] truncate text-left">
                            {q}
                          </button>
                          <button onClick={() => saveQuick(quick.filter((_, idx) => idx !== i))} className="text-slate-400 hover:text-red-500 px-1">
                            ×
                          </button>
                        </span>
                      ))}
                      {text.trim() && (
                        <button onClick={() => saveQuick([...quick, text.trim()])} className="text-[11px] text-teal-700 border border-dashed border-teal-300 rounded-full px-2.5 py-1">
                          + Lưu nội dung đang gõ làm mẫu
                        </button>
                      )}
                    </div>
                  )}
                  {pending.length > 0 && (
                    <div className="mb-2 flex flex-wrap gap-2">
                      {pending.map((p) => (
                        <div key={p.key} className="relative group">
                          {p.preview ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={p.preview} alt={p.file.name} title={p.file.name} className="w-16 h-16 object-cover rounded-lg border border-slate-200" />
                          ) : (
                            <div title={p.file.name} className="h-16 w-40 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1.5 flex flex-col justify-center">
                              <div className="text-[11px] font-medium text-slate-700 truncate">📎 {p.file.name}</div>
                              <div className="text-[10px] text-slate-400">{fmtSize(p.file.size)}</div>
                            </div>
                          )}
                          <button
                            onClick={() => removePending(p.key)}
                            disabled={sending}
                            title="Bỏ tệp này"
                            className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-slate-700 text-white text-[11px] leading-5 text-center hover:bg-red-600"
                          >
                            ×
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                  <input
                    ref={imageInputRef}
                    type="file"
                    accept="image/*,video/*"
                    multiple
                    className="hidden"
                    onChange={(e) => {
                      addFiles(e.target.files);
                      e.target.value = '';
                    }}
                  />
                  <input
                    ref={fileInputRef}
                    type="file"
                    multiple
                    className="hidden"
                    onChange={(e) => {
                      addFiles(e.target.files);
                      e.target.value = '';
                    }}
                  />
                  <div className="flex gap-1.5 md:gap-2 items-end">
                    <button onClick={() => setShowQuick((v) => !v)} title="Câu trả lời mẫu" className="px-2 md:px-2.5 py-2 rounded-lg border border-slate-200 hover:bg-slate-50 text-sm">
                      ⚡
                    </button>
                    <button
                      onClick={() => imageInputRef.current?.click()}
                      disabled={sending}
                      title="Gửi ảnh / video"
                      className="px-2 md:px-2.5 py-2 rounded-lg border border-slate-200 hover:bg-slate-50 text-sm disabled:opacity-40"
                    >
                      🖼
                    </button>
                    <button
                      onClick={() => fileInputRef.current?.click()}
                      disabled={sending}
                      title="Đính kèm tệp (tối đa 25 MB)"
                      className="px-2 md:px-2.5 py-2 rounded-lg border border-slate-200 hover:bg-slate-50 text-sm disabled:opacity-40"
                    >
                      📎
                    </button>
                    {aiFeatures.chatSuggest && (
                      <button
                        onClick={aiSuggest}
                        disabled={aiBusy || sending}
                        title={text.trim() ? 'AI viết lại ý bạn đang gõ cho lịch sự, đủ ý (chưa gửi)' : 'AI gợi ý câu trả lời (chưa gửi — sửa rồi bấm Gửi)'}
                        className="px-2 md:px-2.5 py-2 rounded-lg border border-teal-300 text-teal-700 bg-teal-50 hover:bg-teal-100 text-xs font-bold disabled:opacity-50 whitespace-nowrap"
                      >
                        {aiBusy ? '…' : text.trim() ? 'AI sửa' : 'AI'}
                      </button>
                    )}
                    <textarea
                      rows={1}
                      value={text}
                      onPaste={(e) => {
                        const files = Array.from(e.clipboardData.files || []);
                        if (files.length) {
                          e.preventDefault();
                          addFiles(files);
                        }
                      }}
                      onChange={(e) => setText(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                          e.preventDefault();
                          send();
                        }
                      }}
                      placeholder={aiBusy ? 'AI đang soạn…' : 'Nhập tin nhắn…'}
                      enterKeyHint="send"
                      className="flex-1 min-w-0 resize-none max-h-32 min-h-[38px] px-3 py-2 rounded-lg border border-slate-200 text-base md:text-[13px] focus:outline-none focus:ring-2 focus:ring-teal-500/30"
                    />
                    <button
                      disabled={sending || (!text.trim() && !pending.length)}
                      onClick={() => send()}
                      className="px-4 py-2 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-xs font-semibold disabled:opacity-40 whitespace-nowrap"
                    >
                      {sending ? (pending.length ? 'Đang tải…' : '…') : pending.length ? `Gửi (${pending.length})` : 'Gửi'}
                    </button>
                  </div>
                </>
              )}
            </div>
          </>
        )}
      </section>

      {/* ── Cột 3: khách hàng (lg+: cột cố định; nhỏ hơn: ngăn trượt từ phải) ── */}
      {selectedId && panelSheet && (
        <div className="lg:hidden fixed inset-0 z-40 bg-slate-900/40" onClick={() => setPanelSheet(false)} aria-hidden />
      )}
      {selectedId && (showPanel || panelSheet) && (
        <aside
          className={`border-l border-slate-200 bg-white overflow-y-auto ${
            panelSheet
              ? 'fixed inset-y-0 right-0 z-50 w-[88vw] max-w-sm shadow-xl lg:static lg:z-auto lg:w-80 lg:max-w-none lg:shadow-none'
              : 'hidden'
          } ${showPanel ? 'lg:block' : 'lg:hidden'}`}
        >
          <div className="lg:hidden sticky top-0 z-10 bg-white border-b border-slate-100 px-3 py-2 flex items-center justify-between">
            <span className="text-xs font-semibold text-slate-700">Hồ sơ khách</span>
            <button onClick={() => setPanelSheet(false)} className="text-slate-500 text-lg px-2" aria-label="Đóng">
              ×
            </button>
          </div>
          <CustomerPanel
            contactId={threadInfo?.ContactId ?? null}
            contactName={threadInfo?.DisplayName ?? null}
            contactPhone={threadInfo?.ContactPhone ?? null}
            customerId={threadInfo?.CustomerId ?? null}
            threadId={selectedId}
            refreshKey={panelKey}
            onLinked={() => {
              refreshThreadInfo();
              scheduleReload();
            }}
            onCreateOrder={(c) =>
              setOrderPrefill({
                threadId: selectedId,
                customerId: c?.id ?? null,
                customerName: c?.name || threadInfo?.DisplayName || '',
                phone: c?.phone || threadInfo?.ContactPhone || '',
                address: c?.address || '',
                customerPoints: c?.points || 0,
              })
            }
          />
          {threadInfo?.LastMessageAt && (
            <div className="px-4 pb-4 text-[10px] text-slate-400">Tin cuối: {fmtDateTime(threadInfo.LastMessageAt)}</div>
          )}
        </aside>
      )}

      {orderPrefill && (
        <ChatOrderModal
          prefill={orderPrefill}
          aiOrder={aiFeatures.chatOrder}
          onClose={() => setOrderPrefill(null)}
          onCreated={(r) => {
            setOrderPrefill(null);
            if (r.trelloError) toast(`Đã tạo đơn ${r.code} nhưng chưa tạo được thẻ Trello: ${r.trelloError}`, 'error');
            else toast(`Đã tạo đơn ${r.code}`, 'success');
            setPanelKey((k) => k + 1);
            if (selectedId) fetchNewMessages(selectedId);
          }}
        />
      )}
    </div>
  );
}
