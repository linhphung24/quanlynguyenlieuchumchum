'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import { useApp } from '@/contexts/AppContext';
import { CHANNEL_META, Channel, fmtDateTime, useChatApi, useChatStream } from './chatClient';
import AiSettingsCard from './AiSettingsCard';

interface Account {
  Id: number;
  Channel: Channel;
  ExternalId: string;
  Name: string;
  AvatarUrl: string | null;
  Status: string;
  LastError: string | null;
  LastSyncAt: string | null;
  ContactCount: number;
  ThreadCount: number;
  Live?: boolean;
}

interface Board {
  id: string;
  name: string;
  lists: { id: string; name: string }[];
}

const inputCls =
  'w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs focus:outline-none focus:ring-2 focus:ring-teal-500/30 focus:border-teal-400';

function CopyRow({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="flex items-center gap-2 text-[11px]">
      <span className="text-slate-500 w-28 shrink-0">{label}</span>
      <code className="flex-1 min-w-0 truncate bg-slate-50 border border-slate-200 rounded px-2 py-1 text-slate-700">{value}</code>
      <button
        type="button"
        onClick={() => {
          navigator.clipboard?.writeText(value);
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        }}
        className="px-2 py-1 rounded border border-slate-200 hover:bg-slate-50 text-slate-600 shrink-0"
      >
        {copied ? '✓' : 'Sao chép'}
      </button>
    </div>
  );
}

function openPopup(): Window | null {
  const w = 620;
  const h = 760;
  const left = window.screenX + (window.outerWidth - w) / 2;
  const top = window.screenY + (window.outerHeight - h) / 2;
  return window.open('about:blank', 'chat-oauth', `width=${w},height=${h},left=${left},top=${top}`);
}

export default function ChatSettingsPage() {
  const { toast, user } = useApp();
  const api = useChatApi();
  const isManager = user?.Role === 'admin' || user?.Role === 'manager';

  const [accounts, setAccounts] = useState<Account[]>([]);
  const [settings, setSettingsState] = useState<Record<string, any>>({});
  const [urls, setUrls] = useState<Record<string, string>>({});
  const [form, setForm] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [boards, setBoards] = useState<Board[]>([]);
  const [openCfg, setOpenCfg] = useState<{ facebook: boolean; zalo_oa: boolean }>({ facebook: false, zalo_oa: false });

  // QR Zalo cá nhân
  const [qr, setQr] = useState<{
    key: string;
    status: string;
    qrImage?: string | null;
    scannedName?: string | null;
    error?: string | null;
    accountName?: string | null;
    existing?: boolean;
  } | null>(null);
  const qrTimer = useRef<ReturnType<typeof setInterval> | null>(null);

  // Hộp thoại ngắt kết nối Zalo cá nhân (tuỳ chọn xoá lịch sử + danh bạ)
  const [disc, setDisc] = useState<{ account: Account; purge: boolean } | null>(null);

  const loadAccounts = useCallback(async () => {
    try {
      const d = await api<{ accounts: Account[] }>('/api/chat/accounts');
      setAccounts(d.accounts);
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  }, [api, toast]);

  const loadSettings = useCallback(async () => {
    if (!isManager) return;
    try {
      const d = await api<{ settings: Record<string, any>; urls: Record<string, string> }>('/api/chat/settings');
      setSettingsState(d.settings);
      setUrls(d.urls);
      setForm({
        fb_app_id: d.settings.fb_app_id || '',
        zalo_app_id: d.settings.zalo_app_id || '',
        trello_api_key: d.settings.trello_api_key || '',
        trello_board_id: d.settings.trello_board_id || '',
        trello_list_id: d.settings.trello_list_id || '',
        trello_enabled: d.settings.trello_enabled === '1' ? '1' : '0',
        customer_zalo_account_id: d.settings.customer_zalo_account_id || '',
      });
      setOpenCfg({ facebook: !d.settings.fb_app_id, zalo_oa: !d.settings.zalo_app_id });
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  }, [api, toast, isManager]);

  useEffect(() => {
    loadAccounts();
    loadSettings();
  }, [loadAccounts, loadSettings]);

  // Popup OAuth báo về khi xong
  useEffect(() => {
    const onMsg = (e: MessageEvent) => {
      if (e.data?.type === 'chat-oauth') {
        loadAccounts();
        if (e.data.ok) toast('Kết nối thành công!', 'success');
      }
    };
    window.addEventListener('message', onMsg);
    return () => window.removeEventListener('message', onMsg);
  }, [loadAccounts, toast]);

  useChatStream((ev) => {
    if (ev.type === 'account') loadAccounts();
  });

  useEffect(() => () => {
    if (qrTimer.current) clearInterval(qrTimer.current);
  }, []);

  const set = (k: string, v: string) => setForm((f) => ({ ...f, [k]: v }));

  const saveSettings = async (keys: string[], label: string) => {
    setBusy('save-' + label);
    try {
      const body: Record<string, string> = {};
      for (const k of keys) if (form[k] !== undefined) body[k] = form[k];
      await api('/api/chat/settings', { method: 'PUT', body });
      toast(`Đã lưu cấu hình ${label}`, 'success');
      // xoá ô secret đã nhập
      setForm((f) => {
        const n = { ...f };
        for (const k of keys) if (/secret|token$/.test(k) && k !== 'trello_api_key') n[k] = '';
        return n;
      });
      await loadSettings();
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(null);
    }
  };

  const connectOAuth = async (ch: 'facebook' | 'zalo-oa') => {
    const popup = openPopup();
    setBusy('oauth-' + ch);
    try {
      const d = await api<{ url: string }>(`/api/chat/${ch}/oauth/start`);
      if (popup) popup.location.href = d.url;
      else window.location.href = d.url;
    } catch (e) {
      popup?.close();
      toast((e as Error).message, 'error');
    } finally {
      setBusy(null);
    }
  };

  const startQr = async () => {
    if (qrTimer.current) clearInterval(qrTimer.current);
    setQr({ key: '', status: 'starting' });
    try {
      const { key } = await api<{ key: string }>('/api/chat/zalo-personal/login', { method: 'POST', body: {} });
      setQr({ key, status: 'starting' });
      qrTimer.current = setInterval(async () => {
        try {
          const s = await api<any>(`/api/chat/zalo-personal/login?key=${key}`);
          setQr({ key, ...s });
          if (['success', 'expired', 'declined', 'error'].includes(s.status)) {
            if (qrTimer.current) clearInterval(qrTimer.current);
            if (s.status === 'success') {
              toast(
                s.existing
                  ? `Đã kết nối lại Zalo "${s.accountName}"`
                  : `Đã thêm Zalo "${s.accountName}" — đang đồng bộ danh bạ và tin nhắn cũ…`,
                'success'
              );
              loadAccounts();
            }
          }
        } catch (e) {
          if (qrTimer.current) clearInterval(qrTimer.current);
          setQr({ key, status: 'error', error: (e as Error).message });
        }
      }, 1500);
    } catch (e) {
      setQr({ key: '', status: 'error', error: (e as Error).message });
    }
  };

  const closeQr = () => {
    if (qrTimer.current) clearInterval(qrTimer.current);
    setQr(null);
  };

  const disconnectAccount = async (a: Account, purge: boolean) => {
    setBusy(`disconnect-${a.Id}`);
    try {
      const r = await api<{ purged: { threads: number; contacts: number } | null }>(
        `/api/chat/accounts/${a.Id}${purge ? '?purge=1' : ''}`,
        { method: 'DELETE' }
      );
      toast(
        r.purged
          ? `Đã ngắt kết nối và xoá ${r.purged.threads} hội thoại, ${r.purged.contacts} liên hệ`
          : 'Đã ngắt kết nối',
        'info'
      );
      setDisc(null);
      await loadAccounts();
    } catch (e) {
      toast((e as Error).message, 'error');
      loadAccounts();
    } finally {
      setBusy(null);
    }
  };

  const accountAction = async (a: Account, action: 'sync' | 'reconnect' | 'disconnect') => {
    if (action === 'disconnect') {
      // Zalo cá nhân: hỏi thêm có xoá lịch sử + danh bạ không
      if (a.Channel === 'zalo_personal') setDisc({ account: a, purge: false });
      else if (confirm(`Ngắt kết nối "${a.Name}"? Lịch sử tin nhắn và danh bạ vẫn được giữ lại.`)) disconnectAccount(a, false);
      return;
    }
    setBusy(`${action}-${a.Id}`);
    try {
      const r = await api<any>(`/api/chat/accounts/${a.Id}`, { method: 'POST', body: { action } });
      toast(
        action === 'sync' ? `Đồng bộ xong: ${r.contacts} liên hệ, ${r.messages} tin nhắn` : 'Đã kết nối lại',
        'success'
      );
      await loadAccounts();
    } catch (e) {
      toast((e as Error).message, 'error');
      loadAccounts();
    } finally {
      setBusy(null);
    }
  };

  const loadBoards = async () => {
    setBusy('boards');
    try {
      const d = await api<{ boards: Board[] }>('/api/chat/trello/boards', {
        method: 'POST',
        body: { apiKey: form.trello_api_key, token: form.trello_token },
      });
      setBoards(d.boards);
      if (!d.boards.length) toast('Tài khoản Trello chưa có board nào', 'info');
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(null);
    }
  };

  useEffect(() => {
    if (isManager && settings.trello_api_key && settings.trello_token_set && !boards.length) {
      api<{ boards: Board[] }>('/api/chat/trello/boards', { method: 'POST', body: {} })
        .then((d) => setBoards(d.boards))
        .catch(() => {});
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings.trello_api_key, settings.trello_token_set]);

  const selectedBoard = boards.find((b) => b.id === form.trello_board_id);
  const zaloPersonalAccounts = accounts.filter((a) => a.Channel === 'zalo_personal');

  if (!isManager) {
    return (
      <div className="p-8 text-center text-sm text-slate-500">Chỉ Quản lý / Admin được cấu hình kết nối kênh.</div>
    );
  }

  return (
    <div className="h-full overflow-y-auto p-4 md:p-6 space-y-6 bg-slate-50">
      {/* Kênh đã kết nối */}
      <section className="bg-white rounded-2xl border border-slate-200 shadow-sm">
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
          <div>
            <h2 className="text-sm font-bold text-slate-800">Kênh đã kết nối</h2>
            <p className="text-[11px] text-slate-500 mt-0.5">Tin nhắn mới về realtime. Bấm “Đồng bộ” để tải danh bạ và tin nhắn cũ.</p>
          </div>
          <button onClick={loadAccounts} className="text-xs px-3 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50">
            ↻ Làm mới
          </button>
        </div>
        {accounts.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500">Chưa có kênh nào. Kết nối kênh đầu tiên ở bên dưới.</div>
        ) : (
          <div className="divide-y divide-slate-100">
            {accounts.map((a) => {
              const meta = CHANNEL_META[a.Channel];
              const ok = a.Status === 'connected' && (a.Channel !== 'zalo_personal' || a.Live);
              return (
                <div key={a.Id} className="px-5 py-3 flex flex-wrap items-center gap-3">
                  <div className="relative">
                    {a.AvatarUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={a.AvatarUrl} alt="" className="w-10 h-10 rounded-full object-cover border border-slate-200" />
                    ) : (
                      <div className="w-10 h-10 rounded-full bg-slate-100 flex items-center justify-center text-lg">{meta.icon}</div>
                    )}
                    <span className={`absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full border-2 border-white ${ok ? 'bg-emerald-500' : 'bg-red-500'}`} />
                  </div>
                  <div className="flex-1 min-w-[180px]">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold text-slate-800">{a.Name}</span>
                      <span className={`text-[10px] px-1.5 py-0.5 rounded border ${meta.chip}`}>{meta.short}</span>
                    </div>
                    <div className="text-[11px] text-slate-500 mt-0.5">
                      {a.ContactCount} liên hệ · {a.ThreadCount} hội thoại · Đồng bộ: {a.LastSyncAt ? fmtDateTime(a.LastSyncAt) : 'chưa'}
                    </div>
                    {!ok && a.LastError && <div className="text-[11px] text-red-600 mt-0.5">⚠ {a.LastError}</div>}
                  </div>
                  <div className="flex gap-2">
                    <button
                      disabled={!!busy}
                      onClick={() => accountAction(a, 'sync')}
                      className="text-xs px-3 py-1.5 rounded-lg bg-teal-600 hover:bg-teal-700 text-white disabled:opacity-50"
                    >
                      {busy === `sync-${a.Id}` ? 'Đang đồng bộ…' : '⇅ Đồng bộ'}
                    </button>
                    {a.Channel === 'zalo_personal' && !ok && (
                      <button
                        disabled={!!busy}
                        onClick={() => accountAction(a, 'reconnect')}
                        className="text-xs px-3 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 disabled:opacity-50"
                      >
                        Kết nối lại
                      </button>
                    )}
                    {a.Channel !== 'zalo_personal' && !ok && (
                      <button
                        disabled={!!busy}
                        onClick={() => connectOAuth(a.Channel === 'facebook' ? 'facebook' : 'zalo-oa')}
                        className="text-xs px-3 py-1.5 rounded-lg border border-slate-200 hover:bg-slate-50 disabled:opacity-50"
                      >
                        Cấp quyền lại
                      </button>
                    )}
                    <button
                      disabled={!!busy}
                      onClick={() => accountAction(a, 'disconnect')}
                      className="text-xs px-3 py-1.5 rounded-lg border border-red-200 text-red-600 hover:bg-red-50 disabled:opacity-50"
                    >
                      Ngắt
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Thêm kênh */}
      <div className="grid gap-4 lg:grid-cols-3">
        {/* Facebook */}
        <section className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 flex flex-col">
          <div className="flex items-center gap-2">
            <span className="text-2xl">💙</span>
            <div>
              <h3 className="text-sm font-bold text-slate-800">Facebook Messenger</h3>
              <p className="text-[11px] text-slate-500">Đăng nhập Facebook, chọn các Page cần nhận tin.</p>
            </div>
          </div>
          <button
            disabled={!settings.fb_app_id || !settings.fb_app_secret_set || !!busy}
            onClick={() => connectOAuth('facebook')}
            className="mt-4 w-full py-2.5 rounded-xl bg-[#1877f2] hover:bg-[#166fe5] text-white text-xs font-semibold disabled:opacity-40"
          >
            {busy === 'oauth-facebook' ? 'Đang mở…' : 'Đăng nhập Facebook & chọn Page'}
          </button>
          <button
            onClick={() => setOpenCfg((o) => ({ ...o, facebook: !o.facebook }))}
            className="mt-3 text-[11px] text-slate-500 hover:text-slate-700 text-left"
          >
            {openCfg.facebook ? '▾' : '▸'} Cấu hình Facebook App (làm 1 lần) {settings.fb_app_id ? '✓' : ''}
          </button>
          {openCfg.facebook && (
            <div className="mt-2 space-y-2">
              <input className={inputCls} placeholder="App ID" value={form.fb_app_id || ''} onChange={(e) => set('fb_app_id', e.target.value)} />
              <input
                className={inputCls}
                type="password"
                placeholder={settings.fb_app_secret_set ? 'App Secret (đã lưu — để trống nếu giữ nguyên)' : 'App Secret'}
                value={form.fb_app_secret || ''}
                onChange={(e) => set('fb_app_secret', e.target.value)}
              />
              <button
                disabled={!!busy}
                onClick={() => saveSettings(['fb_app_id', 'fb_app_secret'], 'Facebook')}
                className="w-full py-2 rounded-lg bg-slate-800 text-white text-xs font-semibold disabled:opacity-50"
              >
                Lưu
              </button>
              <div className="pt-2 space-y-1.5">
                <p className="text-[11px] text-slate-500">Khai báo trong Meta for Developers → App → Facebook Login & Webhooks:</p>
                <CopyRow label="OAuth Redirect URI" value={urls.fbCallback || ''} />
                <CopyRow label="Webhook URL" value={urls.fbWebhook || ''} />
                <CopyRow label="Verify token" value={urls.fbVerifyToken || ''} />
                <p className="text-[10px] text-slate-400">Webhook sẽ được tự đăng ký khi bạn kết nối (yêu cầu domain HTTPS).</p>
              </div>
            </div>
          )}
        </section>

        {/* Zalo OA */}
        <section className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 flex flex-col">
          <div className="flex items-center gap-2">
            <span className="text-2xl">🟦</span>
            <div>
              <h3 className="text-sm font-bold text-slate-800">Zalo Official Account</h3>
              <p className="text-[11px] text-slate-500">Đăng nhập Zalo của quản trị OA và bấm Cho phép.</p>
            </div>
          </div>
          <button
            disabled={!settings.zalo_app_id || !settings.zalo_app_secret_set || !!busy}
            onClick={() => connectOAuth('zalo-oa')}
            className="mt-4 w-full py-2.5 rounded-xl bg-[#0068ff] hover:bg-[#005ae0] text-white text-xs font-semibold disabled:opacity-40"
          >
            {busy === 'oauth-zalo-oa' ? 'Đang mở…' : 'Đăng nhập & cấp quyền Zalo OA'}
          </button>
          <button
            onClick={() => setOpenCfg((o) => ({ ...o, zalo_oa: !o.zalo_oa }))}
            className="mt-3 text-[11px] text-slate-500 hover:text-slate-700 text-left"
          >
            {openCfg.zalo_oa ? '▾' : '▸'} Cấu hình Zalo App (làm 1 lần) {settings.zalo_app_id ? '✓' : ''}
          </button>
          {openCfg.zalo_oa && (
            <div className="mt-2 space-y-2">
              <input className={inputCls} placeholder="App ID" value={form.zalo_app_id || ''} onChange={(e) => set('zalo_app_id', e.target.value)} />
              <input
                className={inputCls}
                type="password"
                placeholder={settings.zalo_app_secret_set ? 'Secret Key (đã lưu — để trống nếu giữ nguyên)' : 'Secret Key của App'}
                value={form.zalo_app_secret || ''}
                onChange={(e) => set('zalo_app_secret', e.target.value)}
              />
              <input
                className={inputCls}
                type="password"
                placeholder={settings.zalo_oa_secret_set ? 'OA Secret Key webhook (đã lưu)' : 'OA Secret Key (mục Webhook, khuyến nghị)'}
                value={form.zalo_oa_secret || ''}
                onChange={(e) => set('zalo_oa_secret', e.target.value)}
              />
              <button
                disabled={!!busy}
                onClick={() => saveSettings(['zalo_app_id', 'zalo_app_secret', 'zalo_oa_secret'], 'Zalo OA')}
                className="w-full py-2 rounded-lg bg-slate-800 text-white text-xs font-semibold disabled:opacity-50"
              >
                Lưu
              </button>
              <div className="pt-2 space-y-1.5">
                <p className="text-[11px] text-slate-500">Khai báo trong developers.zalo.me → App → Official Account:</p>
                <CopyRow label="Callback URL" value={urls.zaloCallback || ''} />
                <CopyRow label="Webhook URL" value={urls.zaloWebhook || ''} />
                <p className="text-[10px] text-slate-400">Bật các sự kiện webhook: user_send_*, oa_send_*, follow, unfollow, user_submit_info.</p>
              </div>
            </div>
          )}
        </section>

        {/* Zalo cá nhân */}
        <section className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 flex flex-col">
          <div className="flex items-center gap-2">
            <span className="text-2xl">💠</span>
            <div>
              <h3 className="text-sm font-bold text-slate-800">Zalo cá nhân</h3>
              <p className="text-[11px] text-slate-500">
                Quét mã QR bằng app Zalo trên điện thoại — giống đăng nhập Zalo Web. Kết nối được nhiều số Zalo, mỗi số quét 1 lần.
              </p>
            </div>
          </div>
          {zaloPersonalAccounts.length > 0 && (
            <div className="mt-3 space-y-1.5">
              {zaloPersonalAccounts.map((a) => {
                const ok = a.Status === 'connected' && a.Live;
                return (
                  <div key={a.Id} className="flex items-center gap-2 text-[11px] bg-slate-50 border border-slate-200 rounded-lg px-2 py-1.5">
                    {a.AvatarUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={a.AvatarUrl} alt="" className="w-6 h-6 rounded-full object-cover" />
                    ) : (
                      <span className="w-6 h-6 rounded-full bg-cyan-100 flex items-center justify-center">💠</span>
                    )}
                    <span className="flex-1 min-w-0 truncate font-medium text-slate-700">{a.Name}</span>
                    <span className={ok ? 'text-emerald-600' : 'text-red-600'}>{ok ? 'Đang chạy' : 'Mất kết nối'}</span>
                  </div>
                );
              })}
            </div>
          )}
          <button
            disabled={!!busy || (!!qr && !['expired', 'declined', 'error'].includes(qr.status))}
            onClick={startQr}
            className="mt-4 w-full py-2.5 rounded-xl bg-cyan-600 hover:bg-cyan-700 text-white text-xs font-semibold disabled:opacity-40"
          >
            {zaloPersonalAccounts.length ? '+ Thêm tài khoản Zalo khác (quét QR)' : '📱 Quét mã QR để đăng nhập'}
          </button>
          <div className="mt-3 text-[11px] leading-relaxed text-amber-800 bg-amber-50 border border-amber-200 rounded-lg p-2.5">
            ⚠ Dùng kết nối <b>không chính thức</b> của Zalo Web. Zalo có thể giới hạn hoặc khoá tài khoản nếu phát hiện. Nên dùng số Zalo
            riêng cho cửa hàng. Mở Zalo Web của cùng số đó ở trình duyệt khác sẽ làm ngắt phiên. Thêm số khác: quét QR bằng app Zalo đang
            đăng nhập đúng số đó.
          </div>
        </section>
      </div>

      {/* Tài khoản Zalo nhắn khách */}
      {isManager && (
        <section className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5">
          <h3 className="text-sm font-bold text-slate-800">Tài khoản Zalo nhắn khách</h3>
          <p className="text-[11px] text-slate-500 mt-1 mb-3">
            Ảnh bánh xong, ảnh lúc giao hàng, hóa đơn nháp... luôn gửi cho khách từ tài khoản này (tìm khách theo SĐT). Để &quot;Tự chọn&quot; = tài
            khoản Zalo có tên &quot;Chum Chum&quot;. Khách đặt qua Facebook vẫn được trả lời ở Facebook.
          </p>
          <div className="flex gap-2 max-w-lg">
            <select
              className={inputCls}
              value={form.customer_zalo_account_id || ''}
              onChange={(e) => set('customer_zalo_account_id', e.target.value)}
            >
              <option value="">Tự chọn (tài khoản tên &quot;Chum Chum&quot;)</option>
              {accounts
                .filter((a) => a.Channel === 'zalo_personal' || a.Channel === 'zalo_oa')
                .map((a) => (
                  <option key={a.Id} value={String(a.Id)}>
                    {a.Name} — {a.Channel === 'zalo_oa' ? 'Zalo OA' : 'Zalo cá nhân'}
                    {a.Status !== 'connected' ? ' (mất kết nối)' : ''}
                  </option>
                ))}
            </select>
            <button
              disabled={!!busy}
              onClick={() => saveSettings(['customer_zalo_account_id'], 'Tài khoản nhắn khách')}
              className="px-4 py-2 rounded-lg bg-slate-800 text-white text-xs font-semibold disabled:opacity-50 shrink-0"
            >
              Lưu
            </button>
          </div>
        </section>
      )}

      <AiSettingsCard />

      {/* Trello */}
      <section className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5">
        <div className="flex items-center gap-2 mb-4">
          <span className="text-2xl">📋</span>
          <div>
            <h3 className="text-sm font-bold text-slate-800">Trello (không bắt buộc)</h3>
            <p className="text-[11px] text-slate-500">
              Đơn hàng đã được theo dõi trên bảng Công việc bếp và app &quot;Chum Chum Bếp&quot;. Chỉ bật nếu vẫn muốn tạo thêm thẻ Trello cho mỗi đơn. Lấy API key và token tại{' '}
              <a href="https://trello.com/power-ups/admin" target="_blank" rel="noreferrer" className="text-teal-700 underline">
                trello.com/power-ups/admin
              </a>
              .
            </p>
          </div>
        </div>
        <label className="flex items-center gap-2 mb-3 text-xs text-slate-700">
          <input
            type="checkbox"
            checked={form.trello_enabled === '1'}
            onChange={(e) => set('trello_enabled', e.target.checked ? '1' : '0')}
          />
          Vẫn tạo thẻ Trello cho mỗi đơn mới
        </label>
        <div className="grid gap-3 md:grid-cols-2">
          <input className={inputCls} placeholder="API key" value={form.trello_api_key || ''} onChange={(e) => set('trello_api_key', e.target.value)} />
          <input
            className={inputCls}
            type="password"
            placeholder={settings.trello_token_set ? 'Token (đã lưu — để trống nếu giữ nguyên)' : 'Token'}
            value={form.trello_token || ''}
            onChange={(e) => set('trello_token', e.target.value)}
          />
          <div className="flex gap-2 md:col-span-2">
            <button
              disabled={!!busy}
              onClick={loadBoards}
              className="text-xs px-3 py-2 rounded-lg border border-slate-200 hover:bg-slate-50 disabled:opacity-50 shrink-0"
            >
              {busy === 'boards' ? 'Đang tải…' : '🔄 Tải board & list'}
            </button>
            <select
              className={inputCls}
              value={form.trello_board_id || ''}
              onChange={(e) => setForm((f) => ({ ...f, trello_board_id: e.target.value, trello_list_id: '' }))}
            >
              <option value="">— Chọn board —</option>
              {boards.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
            <select className={inputCls} value={form.trello_list_id || ''} onChange={(e) => set('trello_list_id', e.target.value)}>
              <option value="">— Chọn list nhận đơn —</option>
              {(selectedBoard?.lists || []).map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
              {!selectedBoard && form.trello_list_id && <option value={form.trello_list_id}>(list đã lưu)</option>}
            </select>
          </div>
        </div>
        <button
          disabled={!!busy}
          onClick={() => saveSettings(['trello_enabled', 'trello_api_key', 'trello_token', 'trello_board_id', 'trello_list_id'], 'Trello')}
          className="mt-3 px-4 py-2 rounded-lg bg-slate-800 text-white text-xs font-semibold disabled:opacity-50"
        >
          Lưu cấu hình Trello
        </button>
      </section>

      {/* Modal QR */}
      {qr && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4" onClick={closeQr}>
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-sm p-6 text-center" onClick={(e) => e.stopPropagation()}>
            <h3 className="text-sm font-bold text-slate-800">Đăng nhập Zalo cá nhân</h3>
            <p className="text-[11px] text-slate-500 mt-1">Mở Zalo trên điện thoại → biểu tượng QR → quét mã bên dưới.</p>
            <div className="my-4 flex items-center justify-center min-h-[240px]">
              {qr.status === 'starting' && <span className="w-8 h-8 border-2 border-cyan-500/30 border-t-cyan-600 rounded-full animate-spin" />}
              {qr.status === 'qr' && qr.qrImage && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={qr.qrImage} alt="QR Zalo" className="w-60 h-60 rounded-lg border border-slate-200" />
              )}
              {qr.status === 'scanned' && (
                <div className="text-sm text-slate-700">
                  📱 Đã quét bởi <b>{qr.scannedName}</b>
                  <br />
                  <span className="text-xs text-slate-500">Bấm “Đăng nhập” trên điện thoại để xác nhận…</span>
                </div>
              )}
              {qr.status === 'success' && (
                <div className="text-sm text-emerald-700 font-semibold text-center">
                  ✅ {qr.existing ? 'Đã kết nối lại' : 'Đã thêm'} tài khoản <b>{qr.accountName}</b>
                  {qr.existing && (
                    <div className="text-[11px] font-normal text-slate-500 mt-1">Số Zalo này đã có trong danh sách nên không tạo tài khoản mới.</div>
                  )}
                </div>
              )}
              {qr.status === 'expired' && <div className="text-sm text-amber-700">Mã QR đã hết hạn.</div>}
              {qr.status === 'declined' && <div className="text-sm text-red-600">Bạn đã từ chối đăng nhập trên điện thoại.</div>}
              {qr.status === 'error' && <div className="text-sm text-red-600">Lỗi: {qr.error}</div>}
            </div>
            <div className="flex gap-2 justify-center">
              {['expired', 'declined', 'error'].includes(qr.status) && (
                <button onClick={startQr} className="px-4 py-2 rounded-lg bg-cyan-600 text-white text-xs font-semibold">
                  Tạo mã mới
                </button>
              )}
              <button onClick={closeQr} className="px-4 py-2 rounded-lg border border-slate-200 text-xs">
                {qr.status === 'success' ? 'Xong' : 'Đóng'}
              </button>
            </div>
          </div>
        </div>
      )}

      {disc && (
        <div className="fixed inset-0 z-50 bg-black/40 flex items-center justify-center p-4" onClick={() => !busy && setDisc(null)}>
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-sm p-6" onClick={(e) => e.stopPropagation()}>
            <h3 className="text-sm font-bold text-slate-800">Ngắt kết nối “{disc.account.Name}”?</h3>
            <p className="text-[11px] text-slate-500 mt-1">
              Phiên đăng nhập sẽ bị xoá, không nhận/gửi tin qua tài khoản này nữa.
            </p>
            <label className="mt-4 flex items-start gap-2 p-3 rounded-lg border border-slate-200 cursor-pointer hover:bg-slate-50">
              <input
                type="checkbox"
                checked={disc.purge}
                onChange={(e) => setDisc({ ...disc, purge: e.target.checked })}
                className="mt-0.5 accent-red-600"
              />
              <span className="text-xs text-slate-700">
                Xoá luôn lịch sử tin nhắn và danh bạ
                <span className="block text-[11px] text-slate-500 mt-0.5">
                  {disc.account.ThreadCount} hội thoại · {disc.account.ContactCount} liên hệ. Đơn chat đã tạo vẫn được giữ.
                </span>
              </span>
            </label>
            {disc.purge && (
              <div className="mt-2 text-[11px] text-red-600">⚠ Không thể khôi phục sau khi xoá.</div>
            )}
            <div className="flex gap-2 justify-end mt-5">
              <button disabled={!!busy} onClick={() => setDisc(null)} className="px-4 py-2 rounded-lg border border-slate-200 text-xs disabled:opacity-50">
                Huỷ
              </button>
              <button
                disabled={!!busy}
                onClick={() => disconnectAccount(disc.account, disc.purge)}
                className="px-4 py-2 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-semibold disabled:opacity-50"
              >
                {busy ? 'Đang xử lý…' : disc.purge ? 'Ngắt & xoá dữ liệu' : 'Ngắt kết nối'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
