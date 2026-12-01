'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { useApp } from '@/contexts/AppContext';
import { useChatApi } from '@/components/chat/chatClient';
import {
  Badge,
  Icon,
  Modal,
  SearchInput,
  Spinner,
  btnPrimary,
  btnSecondary,
  fmtMoney,
  inputCls,
  labelCls,
  selectedRowCls,
  tdCls,
  thCls,
  theadCls,
} from '@/components/shared/ui';
import { fmtDate } from '@/lib/utils';

interface Account {
  Id: number;
  Phone: string;
  FullName: string;
  Email: string | null;
  Birthday: string | null;
  Address: string | null;
  CustomerId: number | null;
  CustomerCode: string | null;
  Points: number | null;
  IsActive: boolean;
  CreatedAt: string;
  LastLoginAt: string | null;
  PhoneVerifiedAt: string | null;
  OrderCount: number | null;
  DoneCount: number | null;
  TotalSpent: number | null;
  LastOrderAt: string | null;
}
interface Order {
  code: string;
  status: string;
  statusText: string;
  items: { name: string; qty: number; price: number }[];
  total: number;
  deliveryMethod: string;
  deliveryAt: string | null;
  cakeMessage: string;
  receiver: string;
  phone: string;
  createdAt: string;
}

const STATUS_TONE: Record<string, 'neutral' | 'green' | 'red' | 'amber' | 'blue'> = {
  new: 'amber',
  confirmed: 'neutral',
  making: 'neutral',
  delivering: 'neutral',
  done: 'green',
  cancelled: 'red',
};

const fmtDt = (d: string | null) =>
  d ? new Date(d).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—';

/** Tài khoản khách đăng ký trên cửa hàng online + lịch sử đơn đặt khi đã đăng nhập. */
export default function ShopCustomersTab({ canEdit }: { canEdit: boolean }) {
  const { toast } = useApp();
  const api = useChatApi();
  const [search, setSearch] = useState('');
  const [list, setList] = useState<Account[] | null>(null);
  const [selected, setSelected] = useState<number | null>(null);
  const [orders, setOrders] = useState<Order[] | null>(null);
  const [resetFor, setResetFor] = useState<Account | null>(null);
  const [newPw, setNewPw] = useState('');
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const r = await api<{ accounts: Account[] }>(`/api/shop-admin/customers?search=${encodeURIComponent(search.trim())}`);
      setList(r.accounts.map((a) => ({ ...a, IsActive: !!a.IsActive })));
    } catch (e) {
      toast('Lỗi: ' + (e as Error).message, 'error');
      setList([]);
    }
  }, [api, toast, search]);

  useEffect(() => {
    const t = setTimeout(load, 300);
    return () => clearTimeout(t);
  }, [load]);

  useEffect(() => {
    if (!selected) return setOrders(null);
    let alive = true;
    setOrders(null);
    api<{ orders: Order[] }>(`/api/shop-admin/customers?id=${selected}`)
      .then((r) => alive && setOrders(r.orders))
      .catch((e) => {
        toast('Lỗi: ' + (e as Error).message, 'error');
        if (alive) setOrders([]);
      });
    return () => {
      alive = false;
    };
  }, [selected, api, toast]);

  const act = async (body: Record<string, unknown>, ok: string) => {
    setBusy(true);
    try {
      await api('/api/shop-admin/customers', { method: 'POST', body });
      toast(ok, 'success');
      await load();
      return true;
    } catch (e) {
      toast('Lỗi: ' + (e as Error).message, 'error');
      return false;
    } finally {
      setBusy(false);
    }
  };

  const sel = list?.find((a) => a.Id === selected) || null;

  return (
    <div className="flex-1 min-h-0 flex flex-col lg:flex-row">
      <section className="flex-1 min-w-0 flex flex-col min-h-0">
        <div className="px-4 py-2 bg-white border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
          <SearchInput value={search} onChange={setSearch} placeholder="Tìm tên, SĐT, email..." />
          <span className="text-[11px] text-slate-500">
            {list ? `${list.length} tài khoản` : ''} · Khách tự đăng ký bằng SĐT (xác minh mã qua Zalo). Mỗi tài khoản gắn 1 khách trong mục Khách hàng (tích điểm).
          </span>
        </div>
        <div className="flex-1 overflow-auto custom-scrollbar">
          {!list ? (
            <Spinner />
          ) : (
            <table className="w-full text-xs">
              <thead className={theadCls}>
                <tr>
                  <th className={thCls + ' text-left'}>Khách</th>
                  <th className={thCls + ' text-left'}>Liên hệ</th>
                  <th className={thCls + ' text-right'}>Đơn</th>
                  <th className={thCls + ' text-right'}>Đã mua</th>
                  <th className={thCls + ' text-left'}>Đơn gần nhất</th>
                  <th className={thCls + ' text-left'}>Đăng ký</th>
                </tr>
              </thead>
              <tbody>
                {list.map((a) => (
                  <tr key={a.Id} onClick={() => setSelected(a.Id)} className={`border-b border-slate-100 cursor-pointer hover:bg-slate-50 ${selected === a.Id ? selectedRowCls : ''}`}>
                    <td className={tdCls}>
                      <div className="font-medium text-slate-900 flex items-center gap-1.5">
                        {a.FullName} {!a.IsActive && <Badge tone="red">Đã khoá</Badge>}
                      </div>
                      <div className="text-slate-400">{a.CustomerCode || 'Chưa gắn khách CRM'}</div>
                    </td>
                    <td className={tdCls}>
                      <div className="tabular-nums flex items-center gap-1.5">
                        {a.Phone} {a.PhoneVerifiedAt ? <Badge tone="green">Đã xác minh</Badge> : <Badge tone="amber">Chưa xác minh</Badge>}
                      </div>
                      {a.Email && <div className="text-slate-400">{a.Email}</div>}
                    </td>
                    <td className={tdCls + ' text-right tabular-nums'}>{a.OrderCount || 0}</td>
                    <td className={tdCls + ' text-right tabular-nums'}>{fmtMoney(Number(a.TotalSpent) || 0)}</td>
                    <td className={tdCls}>{a.LastOrderAt ? fmtDate(a.LastOrderAt) : '—'}</td>
                    <td className={tdCls}>{fmtDate(a.CreatedAt)}</td>
                  </tr>
                ))}
                {list.length === 0 && (
                  <tr>
                    <td colSpan={6} className="text-center text-slate-400 py-12">
                      Chưa có tài khoản khách nào
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          )}
        </div>
      </section>

      {sel && (
        <aside className="lg:w-[26rem] shrink-0 border-t lg:border-t-0 lg:border-l border-slate-200 bg-white flex flex-col min-h-0 max-h-[60vh] lg:max-h-none">
          <div className="px-4 py-3 border-b border-slate-100 flex items-start justify-between gap-2">
            <div className="min-w-0 text-xs">
              <div className="text-sm font-semibold text-slate-900">{sel.FullName}</div>
              <div className="text-slate-500 tabular-nums">{sel.Phone}{sel.Email ? ` · ${sel.Email}` : ''}</div>
              {sel.Address && <div className="text-slate-500">{sel.Address}</div>}
              <div className="text-slate-400 mt-1">
                Sinh nhật: {sel.Birthday ? fmtDate(sel.Birthday) : '—'} · Đăng nhập gần nhất: {fmtDt(sel.LastLoginAt)}
                {sel.Points != null && ` · Điểm: ${sel.Points}`}
              </div>
            </div>
            <button className="text-slate-400 hover:text-slate-700" onClick={() => setSelected(null)} title="Đóng">
              <Icon name="x" />
            </button>
          </div>
          {canEdit && (
            <div className="px-4 py-2 border-b border-slate-100 flex gap-2">
              <button className={btnSecondary} onClick={() => (setResetFor(sel), setNewPw(''))}>
                <Icon name="key" /> Đặt lại mật khẩu
              </button>
              <button
                className={btnSecondary}
                disabled={busy}
                onClick={() => {
                  if (sel.IsActive && !confirm(`Khoá tài khoản ${sel.Phone}? Khách sẽ bị đăng xuất và không đặt bánh được.`)) return;
                  act({ action: 'set_active', id: sel.Id, active: !sel.IsActive }, sel.IsActive ? 'Đã khoá tài khoản' : 'Đã mở khoá');
                }}
              >
                <Icon name={sel.IsActive ? 'lock' : 'unlock'} /> {sel.IsActive ? 'Khoá' : 'Mở khoá'}
              </button>
            </div>
          )}
          <div className="flex-1 overflow-auto custom-scrollbar">
            <div className="px-4 pt-3 pb-1 text-[11px] uppercase tracking-wide text-slate-500">Lịch sử đơn (web + đơn chat của khách nếu đã xác minh)</div>
            {!orders ? (
              <Spinner />
            ) : orders.length === 0 ? (
              <p className="px-4 py-6 text-xs text-slate-400">Chưa có đơn nào.</p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {orders.map((o) => (
                  <li key={o.code} className="px-4 py-2.5 text-xs space-y-0.5">
                    <div className="flex justify-between gap-2">
                      <span className="font-medium text-slate-900">{o.code}</span>
                      <Badge tone={STATUS_TONE[o.status] || 'neutral'}>{o.statusText}</Badge>
                    </div>
                    {o.items.map((i, idx) => (
                      <div key={idx} className="text-slate-600">
                        {i.qty} × {i.name} <span className="text-slate-400">({fmtMoney(i.price)})</span>
                      </div>
                    ))}
                    {o.cakeMessage && <div className="text-slate-500">Chữ: “{o.cakeMessage}”</div>}
                    <div className="flex justify-between text-slate-500">
                      <span>
                        {o.deliveryMethod === 'delivery' ? 'Giao' : 'Lấy'} {fmtDt(o.deliveryAt)}
                        {o.receiver && o.phone !== sel.Phone ? ` · Người nhận: ${o.receiver} ${o.phone}` : ''}
                      </span>
                      <span className="font-medium text-slate-800 tabular-nums">{fmtMoney(o.total)}</span>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </aside>
      )}

      {resetFor && (
        <Modal
          title={`Đặt lại mật khẩu — ${resetFor.FullName}`}
          subtitle={`${resetFor.Phone} · khách bị đăng xuất khỏi mọi máy`}
          onClose={() => setResetFor(null)}
          footer={
            <>
              <button className={btnSecondary} onClick={() => setResetFor(null)}>
                Huỷ
              </button>
              <button
                className={btnPrimary}
                disabled={busy || newPw.length < 6}
                onClick={async () => {
                  if (await act({ action: 'reset_password', id: resetFor.Id, password: newPw }, 'Đã đặt lại mật khẩu — báo khách mật khẩu mới')) setResetFor(null);
                }}
              >
                Lưu mật khẩu
              </button>
            </>
          }
        >
          <div className="p-4 space-y-2">
            <label className={labelCls}>Mật khẩu mới (≥ 6 ký tự)</label>
            <input className={inputCls} autoFocus value={newPw} onChange={(e) => setNewPw(e.target.value)} />
            <p className="text-[11px] text-slate-500">Khách có thể tự đặt lại bằng mã Zalo ("Quên mật khẩu?"). Chỉ dùng khi khách không nhận được mã — chỉ báo mật khẩu cho đúng chủ số điện thoại.</p>
          </div>
        </Modal>
      )}
    </div>
  );
}
