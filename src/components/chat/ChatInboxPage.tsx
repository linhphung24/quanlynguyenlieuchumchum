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
import OrderInvoiceModal from './OrderInvoiceModal';
import ThreadOrdersBar from './ThreadOrdersBar';
import PushSettingsPopover from './PushSettingsPopover';
import { Badge, btnIcon, btnPrimary, btnSecondary, Icon, SearchInput, Spinner } from '@/components/shared/ui';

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
        <div className={`${size} rounded-full bg-[#eadfd2] text-[#5b4a3b] flex items-center justify-center text-[13px] font-bold`}>
          {initialsOf(name)}
        </div>
      )}
      <span className={`absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full border-2 border-white ${CHANNEL_META[channel]?.dot}`} />
    </div>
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
  /** Đơn đang xem trước hóa đơn để gửi, gắn với đúng hội thoại lúc bấm */
  const [invoice, setInvoice] = useState<{ threadId: number; orderId: number } | null>(null);
  const [quick, setQuick] = useState<string[]>(DEFAULT_QUICK);
  const [showQuick, setShowQuick] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const composerRef = useRef<HTMLTextAreaElement>(null);
  const [showPanel, setShowPanel] = useState(true);
  // Màn hình hẹp (< xl): hồ sơ khách mở dạng ngăn trượt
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

  // Ô soạn tin cao theo nội dung (tối đa ~6 dòng)
  useEffect(() => {
    const el = composerRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 144)}px`;
  }, [text, selectedId, threadInfo]);

  // Menu "⋯" của hội thoại: bấm ra ngoài / Esc để đóng
  useEffect(() => {
    if (!menuOpen) return;
    const onDown = (e: MouseEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) setMenuOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [menuOpen]);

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

  const multiAccount = accounts.length > 1;
  useEffect(() => {
    if (accountId && accounts.length && !accounts.some((a) => a.Id === accountId)) setAccountId(0);
  }, [accountId, accounts]);
  // 1 ô chọn gộp cả kênh lẫn tài khoản: 'all' | 'c:<kênh>' | 'a:<tài khoản>'
  const source = accountId ? `a:${accountId}` : channel === 'all' ? 'all' : `c:${channel}`;
  const pickSource = (v: string) => {
    setAccountId(v.startsWith('a:') ? Number(v.slice(2)) : 0);
    setChannel(v.startsWith('c:') ? (v.slice(2) as Channel) : 'all');
  };
  const channelsInUse = (['facebook', 'zalo_oa', 'zalo_personal'] as Channel[]).filter((c) => accounts.some((a) => a.Channel === c));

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
      } else if (ev.type === 'order') {
        setPanelKey((k) => k + 1); // đơn đổi trạng thái / tiền vừa về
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
    setMenuOpen(false);
    setInvoice(null);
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

  const mine = threadInfo?.AssignedTo === me;
  const isDone = threadInfo?.Status === 'done';
  const toggleDone = () => patchThread({ status: isDone ? 'open' : 'done' });
  const unreadLabel = (n: number) => (n ? ` (${n} chưa đọc)` : '');
  const menuItem = 'w-full h-11 md:h-10 px-3.5 flex items-center gap-2.5 text-left text-sm font-medium hover:bg-[#f7f2ec]';

  return (
    <div className="flex h-full bg-white">
      {/* ── Cột 1: danh sách ── */}
      <aside className={`w-full md:w-72 lg:w-80 md:shrink-0 border-r border-[#e6dccf] flex flex-col min-h-0 ${selectedId ? 'hidden md:flex' : 'flex'}`}>
        <div className="px-3 pt-1 pb-3 space-y-2.5 border-b border-[#e6dccf]">
          <div className="flex items-center gap-4">
            {(
              [
                ['threads', 'Hội thoại'],
                ['contacts', 'Danh bạ'],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                onClick={() => setTab(k)}
                aria-pressed={tab === k}
                className={`h-11 text-[15px] border-b-2 ${tab === k ? 'font-extrabold text-[#1a0f07] border-[#1a0f07]' : 'font-medium text-[#5b4a3b] border-transparent hover:text-[#1a0f07]'}`}
              >
                {label}
              </button>
            ))}
            <div className="ml-auto">
              <PushSettingsPopover />
            </div>
          </div>
          <SearchInput value={search} onChange={setSearch} placeholder={tab === 'threads' ? 'Tìm tên, SĐT, nội dung' : 'Tìm tên, SĐT'} className="w-full" />
          {multiAccount && (
            <select
              value={source}
              onChange={(e) => pickSource(e.target.value)}
              aria-label="Lọc theo kênh và tài khoản"
              className="w-full h-9 text-base md:text-[13px] font-medium border border-[#ddd0c1] rounded-lg px-2.5 bg-white text-[#1a0f07] focus:outline-none focus:border-[#c8773a]"
            >
              <option value="all">Mọi kênh{unreadLabel(totalUnread)}</option>
              {channelsInUse.length > 1 && (
                <optgroup label="Theo kênh">
                  {channelsInUse.map((c) => (
                    <option key={c} value={`c:${c}`}>
                      {CHANNEL_META[c].short}
                      {unreadLabel(unreadByChannel[c] || 0)}
                    </option>
                  ))}
                </optgroup>
              )}
              <optgroup label="Theo tài khoản">
                {accounts.map((a) => (
                  <option key={a.Id} value={`a:${a.Id}`}>
                    {a.Name || a.Id} · {CHANNEL_META[a.Channel].short}
                    {unreadLabel(unreadByAccount[a.Id] || 0)}
                  </option>
                ))}
              </optgroup>
            </select>
          )}
          {tab === 'threads' && (
            <div className="flex gap-1 bg-[#f4efe8] rounded-lg p-1" role="group" aria-label="Lọc hội thoại">
              {(
                [
                  ['all', 'Tất cả'],
                  ['unread', 'Chưa đọc'],
                  ['mine', 'Của tôi'],
                  ['done', 'Đã xong'],
                ] as const
              ).map(([k, label]) => (
                <button
                  key={k}
                  onClick={() => setFilter(k)}
                  aria-pressed={filter === k}
                  className={`flex-1 h-9 md:h-8 rounded-md text-[13px] whitespace-nowrap ${filter === k ? 'bg-white font-bold text-[#1a0f07] shadow-sm' : 'font-medium text-[#5b4a3b] hover:text-[#1a0f07]'}`}
                >
                  {label}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="flex-1 overflow-y-auto">
          {tab === 'threads' ? (
            loadingThreads ? (
              <div className="p-6 text-[13px]">
                <Spinner label="Đang tải hội thoại" />
              </div>
            ) : threads.length === 0 ? (
              <div className="p-6 text-center text-sm text-[#5b4a3b] space-y-3">
                {accounts.length ? (
                  <p>{search || filter !== 'all' || source !== 'all' ? 'Không có hội thoại khớp bộ lọc.' : 'Chưa có khách nào nhắn tin.'}</p>
                ) : (
                  <>
                    <p>Chưa kết nối kênh chat nào nên chưa có tin nhắn.</p>
                    <button onClick={() => setActivePage('chat-settings')} className={`${btnSecondary} mx-auto`}>
                      Kết nối kênh chat
                    </button>
                  </>
                )}
              </div>
            ) : (
              threads.map((t) => {
                const active = t.Id === selectedId;
                const unread = t.UnreadCount > 0;
                return (
                  <button
                    key={t.Id}
                    onClick={() => openThread(t.Id)}
                    aria-current={active || undefined}
                    className={`w-full text-left pl-3 pr-3 py-3 flex gap-3 border-b border-[#f1e9df] ${active ? 'bg-[#f4efe8] shadow-[inset_4px_0_0_#c8773a]' : 'hover:bg-[#faf6f1]'}`}
                  >
                    <Avatar url={t.AvatarUrl} name={t.DisplayName} channel={t.Channel} size="w-11 h-11" />
                    <div className="flex-1 min-w-0">
                      <div className="flex items-baseline justify-between gap-2">
                        <span className={`text-sm truncate text-[#1a0f07] ${unread ? 'font-extrabold' : 'font-semibold'}`}>{t.CustomerName || t.DisplayName || 'Khách hàng'}</span>
                        <span className="text-xs text-[#7a6656] shrink-0">{fmtTime(t.LastMessageAt)}</span>
                      </div>
                      <div className="flex items-center justify-between gap-2 mt-0.5">
                        <span className={`text-[13px] truncate ${unread ? 'text-[#1a0f07] font-semibold' : 'text-[#5b4a3b]'}`}>
                          {t.LastDirection === 'out' ? 'Bạn: ' : ''}
                          {t.LastMessage}
                        </span>
                        {unread && (
                          <span className="shrink-0 min-w-[20px] h-5 px-1.5 rounded-full bg-[#8c1d16] text-white text-xs font-bold flex items-center justify-center tabular-nums">{t.UnreadCount}</span>
                        )}
                      </div>
                      <div className="flex gap-1.5 mt-1 items-center min-w-0 text-xs text-[#7a6656]">
                        {t.IsGroup && <Badge>Nhóm</Badge>}
                        {(t.CustomerRank === 'vip' || t.CustomerRank === 'diamond') && <Badge tone="amber">{RANK_META[t.CustomerRank].label}</Badge>}
                        {t.Status === 'done' && <Badge tone="green">Đã xong</Badge>}
                        <span className="truncate">
                          {multiAccount ? t.AccountName || CHANNEL_META[t.Channel]?.short : CHANNEL_META[t.Channel]?.short}
                          {t.AssignedTo ? ` · ${t.AssignedTo === me ? 'Tôi' : t.AssignedTo} phụ trách` : ''}
                        </span>
                      </div>
                    </div>
                  </button>
                );
              })
            )
          ) : contacts.length === 0 ? (
            <div className="p-6 text-center text-sm text-[#5b4a3b]">{search ? 'Không tìm thấy liên hệ nào.' : 'Chưa có danh bạ. Vào Cài đặt kênh chat rồi bấm Đồng bộ.'}</div>
          ) : (
            contacts.map((c) => (
              <button key={c.Id} onClick={() => openContact(c)} className="w-full text-left px-3 py-2.5 flex gap-3 items-center border-b border-[#f1e9df] hover:bg-[#faf6f1]">
                <Avatar url={c.AvatarUrl} name={c.DisplayName} channel={c.Channel} />
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-semibold text-[#1a0f07] truncate">{c.CustomerName || c.DisplayName || 'Không tên'}</div>
                  <div className="text-xs text-[#7a6656] truncate">
                    {c.Phone ? `${c.Phone} · ` : ''}
                    {c.AccountName || CHANNEL_META[c.Channel].short}
                    {c.CustomerName && c.DisplayName && c.CustomerName !== c.DisplayName ? ` · ${c.DisplayName}` : ''}
                  </div>
                </div>
              </button>
            ))
          )}
        </div>
      </aside>

      {/* ── Cột 2: hội thoại ── */}
      <section
        className={`relative flex-1 flex flex-col min-w-0 min-h-0 bg-[#f4efe8] ${selectedId ? 'flex' : 'hidden md:flex'}`}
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
          <div className="absolute inset-2 z-20 bg-[#f4efe8]/95 border-2 border-dashed border-[#c8773a] rounded-2xl flex items-center justify-center text-[#1a0f07] text-base font-bold pointer-events-none">
            Thả ảnh hoặc tệp vào đây
          </div>
        )}
        {!selectedId ? (
          <div className="flex-1 flex items-center justify-center text-[#5b4a3b] text-sm">Chọn một hội thoại để trả lời</div>
        ) : (
          <>
            <header className="px-2 md:px-4 h-16 bg-white border-b border-[#e6dccf] flex items-center gap-2 md:gap-3">
              <button
                onClick={() => setSelectedId(null)}
                className="md:hidden h-11 w-9 shrink-0 flex items-center justify-center rounded-lg text-[#1a0f07] rotate-180"
                aria-label="Quay lại danh sách"
              >
                <Icon name="chevronRight" size={22} />
              </button>
              <Avatar url={threadInfo?.ContactAvatar || selected?.AvatarUrl} name={headerName} channel={headerChannel} />
              <div className="flex-1 min-w-0">
                <h2 className="text-base font-extrabold text-[#1a0f07] truncate leading-tight">{headerName}</h2>
                <p className="text-xs text-[#7a6656] truncate mt-0.5">
                  {CHANNEL_META[headerChannel].short}
                  {headerAccountName && headerAccountName !== CHANNEL_META[headerChannel].short ? ` · ${headerAccountName}` : ''}
                </p>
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
                  className={btnPrimary}
                >
                  Tạo đơn
                </button>
                <button onClick={toggleDone} disabled={!threadInfo} title={isDone ? 'Mở lại hội thoại' : 'Đánh dấu đã xử lý xong'} aria-label={isDone ? 'Mở lại' : 'Xong'} className={`${btnSecondary} !hidden sm:!flex`}>
                  <Icon name={isDone ? 'undo' : 'check'} size={16} />
                  <span className="hidden 2xl:inline">{isDone ? 'Mở lại' : 'Xong'}</span>
                </button>
                <button
                  onClick={() => setShowPanel((v) => !v)}
                  title={showPanel ? 'Ẩn hồ sơ khách' : 'Hiện hồ sơ khách'}
                  aria-label="Hồ sơ khách"
                  aria-pressed={showPanel}
                  className={`${btnIcon} !hidden xl:!flex ${showPanel ? '!bg-[#f1e9df] !text-[#1a0f07]' : ''}`}
                >
                  <Icon name="user" size={16} />
                </button>
                <button onClick={() => setPanelSheet(true)} title="Hồ sơ khách" aria-label="Hồ sơ khách" className={`${btnIcon} xl:!hidden`}>
                  <Icon name="user" size={16} />
                </button>
                <div className="relative" ref={menuRef}>
                  <button onClick={() => setMenuOpen((v) => !v)} aria-label="Thao tác khác" aria-haspopup="menu" aria-expanded={menuOpen} className={btnIcon}>
                    <Icon name="dots" size={18} />
                  </button>
                  {menuOpen && (
                    <div role="menu" className="absolute right-0 top-full mt-1 z-30 w-60 py-1 bg-white border border-[#ddd0c1] rounded-xl shadow-xl text-[#1a0f07]">
                      {!mine && (
                        <button
                          role="menuitem"
                          className={menuItem}
                          onClick={() => {
                            setMenuOpen(false);
                            patchThread({ assignTo: 'me' });
                          }}
                        >
                          <Icon name="user" size={16} /> Nhận xử lý
                        </button>
                      )}
                      <button
                        role="menuitem"
                        className={`${menuItem} sm:hidden`}
                        onClick={() => {
                          setMenuOpen(false);
                          toggleDone();
                        }}
                      >
                        <Icon name={isDone ? 'undo' : 'check'} size={16} /> {isDone ? 'Mở lại hội thoại' : 'Đánh dấu xong'}
                      </button>
                      <button
                        role="menuitem"
                        className={menuItem}
                        onClick={() => {
                          setMenuOpen(false);
                          markUnread();
                        }}
                      >
                        <Icon name="bell" size={16} /> Đánh dấu chưa đọc
                      </button>
                    </div>
                  )}
                </div>
              </div>
            </header>
            {threadInfo && !mine && !isDone && (
              <div className="px-3 md:px-4 py-1.5 bg-white border-b border-[#e6dccf] flex items-center justify-between gap-3 text-[13px] text-[#5b4a3b]">
                <span className="truncate">
                  {threadInfo.AssignedTo ? (
                    <>
                      <b className="text-[#1a0f07]">{threadInfo.AssignedTo}</b> đang phụ trách
                    </>
                  ) : (
                    'Chưa có ai phụ trách'
                  )}
                </span>
                <button onClick={() => patchThread({ assignTo: 'me' })} className="h-8 px-2 -mr-2 rounded-md shrink-0 font-bold text-[#1a0f07] underline underline-offset-4 decoration-[#c8773a] decoration-2 hover:bg-[#f7f2ec]">
                  {threadInfo.AssignedTo ? 'Nhận thay' : 'Nhận xử lý'}
                </button>
              </div>
            )}

            {selected?.AccountActive !== false && (
              <ThreadOrdersBar threadId={selectedId} refreshKey={panelKey} onSendInvoice={(orderId) => setInvoice({ threadId: selectedId, orderId })} />
            )}

            <div ref={scrollRef} className="flex-1 overflow-y-auto px-3 md:px-5 py-3 overscroll-contain">
              {hasMore && (
                <div className="flex justify-center mb-2">
                  <button onClick={loadOlder} className={btnSecondary}>
                    Tải tin cũ hơn
                  </button>
                </div>
              )}
              {loadingMsgs && (
                <div className="py-6 text-[13px]">
                  <Spinner label="Đang tải tin nhắn" />
                </div>
              )}
              {!loadingMsgs && !messages.length && <p className="py-10 text-center text-sm text-[#5b4a3b]">Chưa có tin nhắn nào.</p>}
              {grouped.map((g) => (
                <div key={g.day}>
                  <div className="text-center my-4 text-xs font-medium text-[#7a6656]">{g.day}</div>
                  {g.items.map((m, idx) => {
                    const out = m.Direction === 'out';
                    const time = new Date(m.SentAt).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });
                    if (m.MsgType === 'call') {
                      const missed = /nhỡ/i.test(m.Content || '');
                      return (
                        <div key={m.Id} className="flex justify-center my-2">
                          <span className={`inline-flex items-center gap-1.5 text-[13px] font-medium px-3 py-1.5 rounded-lg ${missed ? 'bg-[#fbd9d6] text-[#8c1d16]' : 'bg-white text-[#5b4a3b]'}`}>
                            <Icon name="phone" /> {out ? 'Gọi đi' : 'Khách gọi'} · {m.Content || 'Cuộc gọi'} · {time}
                          </span>
                        </div>
                      );
                    }
                    // Tin liền nhau của cùng người trong 5 phút → gộp cụm, chỉ ghi người gửi + giờ ở tin cuối cụm
                    const same = (a?: Message) =>
                      !!a &&
                      a.MsgType !== 'call' &&
                      a.Direction === m.Direction &&
                      a.SentBy === m.SentBy &&
                      a.SenderName === m.SenderName &&
                      Math.abs(new Date(a.SentAt).getTime() - new Date(m.SentAt).getTime()) < 5 * 60000;
                    const first = !same(g.items[idx - 1]);
                    const last = !same(g.items[idx + 1]);
                    return (
                      <div key={m.Id} className={`flex ${out ? 'justify-end' : 'justify-start'} ${last ? 'mb-3' : 'mb-1'}`}>
                        <div className={`max-w-[86%] md:max-w-[75%] ${out ? 'items-end' : 'items-start'} flex flex-col min-w-0`}>
                          {isGroupThread && !out && first && m.SenderName && <span className="text-xs text-[#5b4a3b] font-bold px-1 mb-1">{m.SenderName}</span>}
                          <div
                            title={fmtDateTime(m.SentAt)}
                            className={`max-w-full px-3.5 py-2 rounded-2xl text-[15px] md:text-sm leading-relaxed whitespace-pre-wrap break-words text-[#1a0f07] ${out ? 'bg-[#eed3b8]' : 'bg-white'} ${
                              last ? (out ? 'rounded-br-md' : 'rounded-bl-md') : ''
                            }`}
                          >
                            {m.Attachments?.map((a, i) =>
                              a.type === 'image' || a.type === 'sticker' ? (
                                <a key={i} href={a.url} target="_blank" rel="noreferrer">
                                  {/* eslint-disable-next-line @next/next/no-img-element */}
                                  <img src={a.thumb || a.url} alt={a.type === 'sticker' ? 'Nhãn dán' : 'Ảnh đính kèm'} className="max-w-full w-auto max-h-60 rounded-lg my-1" />
                                </a>
                              ) : a.type === 'video' ? (
                                <video key={i} src={a.url} controls preload="metadata" className="max-w-full max-h-64 rounded-lg my-1 bg-black" />
                              ) : a.type === 'audio' ? (
                                <audio key={i} src={a.url} controls preload="none" className="max-w-full my-1" />
                              ) : (
                                <a key={i} href={a.url} target="_blank" rel="noreferrer" className="flex items-center gap-1.5 underline underline-offset-2 my-1 break-all">
                                  <span className="shrink-0">
                                    <Icon name="clip" size={16} />
                                  </span>
                                  {a.name || 'Tệp đính kèm'}
                                </a>
                              )
                            )}
                            {m.Content || (!m.Attachments?.length ? (m.MsgType === 'sticker' ? '[Nhãn dán]' : '[Không hiển thị được tin này]') : null)}
                          </div>
                          {last && (
                            <span className="text-xs text-[#7a6656] mt-1 px-1">
                              {out ? `${m.SentBy || 'Gửi từ app gốc'} · ` : ''}
                              {time}
                            </span>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              ))}
              <div ref={bottomRef} />
            </div>

            {/* Ô soạn tin */}
            <div className="bg-white border-t border-[#e6dccf] p-2 md:p-3 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
              {!threadInfo ? (
                <div className="h-11" />
              ) : selected?.AccountActive === false ? (
                <div className="flex flex-wrap items-center justify-between gap-2 text-sm text-[#8c1d16] font-medium">
                  Tài khoản này đã ngắt kết nối nên chưa gửi được tin.
                  <button onClick={() => setActivePage('chat-settings')} className={btnSecondary}>
                    Mở cài đặt kênh
                  </button>
                </div>
              ) : (
                <>
                  {showQuick && (
                    <div className="mb-2 max-h-56 overflow-y-auto border border-[#ddd0c1] rounded-xl divide-y divide-[#f1e9df]">
                      {quick.map((q, i) => (
                        <div key={i} className="flex items-center hover:bg-[#faf6f1]">
                          <button
                            onClick={() => {
                              setText((t) => (t ? t + ' ' : '') + q);
                              setShowQuick(false);
                              composerRef.current?.focus();
                            }}
                            className="flex-1 min-w-0 px-3 py-2.5 text-left text-[13px] text-[#1a0f07]"
                          >
                            {q}
                          </button>
                          <button onClick={() => saveQuick(quick.filter((_, idx) => idx !== i))} aria-label="Xoá câu mẫu này" title="Xoá câu mẫu này" className="h-10 w-10 shrink-0 flex items-center justify-center text-[#7a6656] hover:text-[#8c1d16]">
                            <Icon name="trash" />
                          </button>
                        </div>
                      ))}
                      <button
                        disabled={!text.trim()}
                        onClick={() => saveQuick([...quick, text.trim()])}
                        className="w-full px-3 py-2.5 text-left text-[13px] font-bold text-[#1a0f07] disabled:font-normal disabled:text-[#7a6656] flex items-center gap-1.5"
                      >
                        {text.trim() ? (
                          <>
                            <Icon name="plus" /> Lưu nội dung đang gõ làm câu mẫu
                          </>
                        ) : (
                          'Gõ nội dung vào ô bên dưới để lưu thêm câu mẫu'
                        )}
                      </button>
                    </div>
                  )}
                  {pending.length > 0 && (
                    <div className="mb-2 flex flex-wrap gap-2.5 pt-1.5">
                      {pending.map((p) => (
                        <div key={p.key} className="relative">
                          {p.preview ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img src={p.preview} alt={p.file.name} title={p.file.name} className="w-16 h-16 object-cover rounded-lg border border-[#ddd0c1]" />
                          ) : (
                            <div title={p.file.name} className="h-16 w-40 rounded-lg border border-[#ddd0c1] bg-[#faf6f1] px-3 flex flex-col justify-center">
                              <div className="text-[13px] font-semibold text-[#1a0f07] truncate">{p.file.name}</div>
                              <div className="text-xs text-[#7a6656]">{fmtSize(p.file.size)}</div>
                            </div>
                          )}
                          <button
                            onClick={() => removePending(p.key)}
                            disabled={sending}
                            title="Bỏ tệp này"
                            aria-label={`Bỏ tệp ${p.file.name}`}
                            className="absolute -top-2 -right-2 w-6 h-6 rounded-full bg-[#1a0f07] text-white flex items-center justify-center hover:bg-[#8c1d16]"
                          >
                            <Icon name="x" size={12} />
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
                  <div className="rounded-xl border border-[#ddd0c1] focus-within:border-[#c8773a] focus-within:ring-2 focus-within:ring-[#c8773a]/20">
                    <textarea
                      ref={composerRef}
                      rows={1}
                      value={text}
                      aria-label="Nội dung tin nhắn"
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
                      placeholder={aiBusy ? 'AI đang soạn' : multiAccount && headerAccountName ? `Trả lời từ ${headerAccountName}` : 'Nhập tin nhắn'}
                      enterKeyHint="send"
                      className="block w-full resize-none max-h-36 px-3 pt-2.5 pb-1 bg-transparent text-base md:text-sm text-[#1a0f07] placeholder-[#7a6656] focus:outline-none"
                    />
                    <div className="flex items-center gap-1 p-1.5">
                      {(
                        [
                          ['image', 'Gửi ảnh hoặc video', () => imageInputRef.current?.click()],
                          ['clip', 'Đính kèm tệp (tối đa 25 MB)', () => fileInputRef.current?.click()],
                        ] as const
                      ).map(([icon, label, fn]) => (
                        <button key={icon} onClick={fn} disabled={sending} title={label} aria-label={label} className="h-10 w-10 md:h-9 md:w-9 rounded-lg flex items-center justify-center text-[#5b4a3b] hover:bg-[#f4efe8] hover:text-[#1a0f07] disabled:opacity-40">
                          <Icon name={icon} size={18} />
                        </button>
                      ))}
                      <button
                        onClick={() => setShowQuick((v) => !v)}
                        aria-expanded={showQuick}
                        className={`h-10 md:h-9 px-2.5 rounded-lg text-[13px] font-semibold whitespace-nowrap ${showQuick ? 'bg-[#f1e9df] text-[#1a0f07]' : 'text-[#5b4a3b] hover:bg-[#f4efe8] hover:text-[#1a0f07]'}`}
                      >
                        Câu mẫu
                      </button>
                      {aiFeatures.chatSuggest && (
                        <button
                          onClick={aiSuggest}
                          disabled={aiBusy || sending}
                          title={text.trim() ? 'AI viết lại ý bạn đang gõ cho lịch sự, đủ ý (chưa gửi)' : 'AI gợi ý câu trả lời (chưa gửi, sửa rồi bấm Gửi)'}
                          className="h-10 md:h-9 px-2.5 rounded-lg text-[13px] font-semibold text-[#5b4a3b] hover:bg-[#f4efe8] hover:text-[#1a0f07] disabled:opacity-50 whitespace-nowrap"
                        >
                          {aiBusy ? 'Đang soạn' : text.trim() ? 'AI sửa' : 'AI gợi ý'}
                        </button>
                      )}
                      <button disabled={sending || (!text.trim() && !pending.length)} onClick={() => send()} className={`${btnPrimary} ml-auto whitespace-nowrap`}>
                        {sending ? 'Đang gửi' : pending.length ? `Gửi ${pending.length} tệp` : 'Gửi'}
                      </button>
                    </div>
                  </div>
                </>
              )}
            </div>
          </>
        )}
      </section>

      {/* ── Cột 3: khách hàng (xl+: cột cố định; nhỏ hơn: ngăn trượt từ phải) ── */}
      {selectedId && panelSheet && (
        <div className="xl:hidden fixed inset-0 z-40 bg-slate-900/40" onClick={() => setPanelSheet(false)} aria-hidden />
      )}
      {selectedId && (showPanel || panelSheet) && (
        <aside
          className={`border-l border-[#e6dccf] bg-white overflow-y-auto xl:w-80 xl:shrink-0 ${
            panelSheet
              ? 'fixed inset-y-0 right-0 z-50 w-[88vw] max-w-sm shadow-xl xl:static xl:z-auto xl:w-80 xl:max-w-none xl:shadow-none'
              : 'hidden'
          } ${showPanel ? 'xl:block' : 'xl:hidden'}`}
        >
          <div className="xl:hidden sticky top-0 z-10 bg-white border-b border-slate-100 px-3 py-2 flex items-center justify-between">
            <span className="text-base font-extrabold text-[#1a0f07]">Hồ sơ khách</span>
            <button onClick={() => setPanelSheet(false)} className={btnIcon} aria-label="Đóng">
              <Icon name="x" />
            </button>
          </div>
          <CustomerPanel
            contactId={threadInfo?.ContactId ?? null}
            contactName={threadInfo?.DisplayName ?? null}
            contactPhone={threadInfo?.ContactPhone ?? null}
            customerId={threadInfo?.CustomerId ?? null}
            threadId={selectedId}
            refreshKey={panelKey}
            onSendInvoice={selected?.AccountActive === false ? undefined : (orderId) => setInvoice({ threadId: selectedId, orderId })}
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
            <div className="px-4 pb-4 text-xs text-slate-500">Tin cuối: {fmtDateTime(threadInfo.LastMessageAt)}</div>
          )}
        </aside>
      )}

      {invoice && (
        <OrderInvoiceModal
          key={`${invoice.threadId}-${invoice.orderId}`}
          threadId={invoice.threadId}
          orderId={invoice.orderId}
          recipient={`${headerName} qua ${CHANNEL_META[headerChannel].short}`}
          isGroup={isGroupThread}
          onClose={() => setInvoice(null)}
          onSent={() => {
            setInvoice(null);
            setPanelSheet(false);
            setPanelKey((k) => k + 1);
            if (selectedId) fetchNewMessages(selectedId);
            scheduleReload();
          }}
        />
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
