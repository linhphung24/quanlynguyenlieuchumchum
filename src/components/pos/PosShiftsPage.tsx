'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { foldText } from '@/lib/searchText';
import { useApp } from '@/contexts/AppContext';
import { toLocalDateStr, ceilMoney } from '@/lib/utils';
import { Badge, Icon, Kpi, KpiGrid, Spinner, fmtMoney, fmtQty, pageCls, SearchInput } from '@/components/shared/ui';
import EditPaidOrderModal from './EditPaidOrderModal';
import { tBtnPrimary, tBtnSecondary, tChip, tIconBtn, tInput } from './posUi';
import { canReviewSales } from '@/lib/constants';
import { companyHeaderHtml, escHtml, printA4, signHtml } from '@/lib/printA4';
import type { CompanyInfo } from '@/types';
import DateInput from '@/components/shared/DateInput';
import TaskDrawer from '@/components/production/TaskDrawer';
import StepModal from '@/components/production/StepModal';
import { usePeople } from '@/components/production/PeoplePicker';
import type { Task, WorkflowStep } from '@/components/production/taskTypes';
import { STOCKTAKE_ACTION_LABELS, STOCKTAKE_STATE_LABELS, type StocktakeDiff, type StocktakeReview, type StocktakeState } from '@/lib/production/stocktakeRules';

// Mệnh giá — giữ khớp DENOMINATIONS ở src/lib/pos/shifts.ts
const DENOMINATIONS = [500000, 200000, 100000, 50000, 20000, 10000, 5000, 2000, 1000];
const emptyDenoms = () => Object.fromEntries(DENOMINATIONS.map((d) => [d, 0])) as Record<number, number>;

// Giờ ca / đơn POS lưu bằng GETDATE() (giờ VN, không múi giờ) → driver trả về như UTC.
// Đọc theo UTC để hiện đúng giờ VN (trước đây toLocaleString cộng thêm 7 tiếng).
const two = (n: number) => String(n).padStart(2, '0');
const fmtDateTime = (v?: string | null) => {
  if (!v) return '—';
  const d = new Date(v);
  return `${two(d.getUTCHours())}:${two(d.getUTCMinutes())} ${two(d.getUTCDate())}/${two(d.getUTCMonth() + 1)}/${d.getUTCFullYear()}`;
};
const fmtTime = (v?: string | null) => {
  if (!v) return '—';
  const d = new Date(v);
  return `${two(d.getUTCHours())}:${two(d.getUTCMinutes())}`;
};
const signed = (n: number) => (n > 0 ? `+${fmtMoney(n)}` : fmtMoney(n));
const METHOD_LABEL: Record<string, string> = { cash: 'Tiền mặt', qr_transfer: 'Chuyển khoản', card: 'Thẻ' };

const theadT = 'sticky top-0 z-10 bg-white text-slate-700 text-sm border-b-2 border-[#1a0f07]';
const thT = 'px-3 py-2.5 font-semibold';
const tdT = 'px-3 py-3';

interface ShiftOrder {
  Id: number;
  OrderCode: string;
  TableName: string | null;
  CustomerName: string | null;
  PaymentMethod: string;
  FinalAmount: number;
  CashReceived: number;
  TransactionRef: string | null;
  PaidAt: string;
  EditCount: number;
  LastEditedBy: string | null;
  ManualTransfer: number;
}

interface ShiftReport {
  shift: any;
  summary: {
    openingCash: number;
    totalOrders: number;
    cancelledOrders: number;
    cancelledAmount: number;
    discountTotal: number;
    cashSales: number;
    qrSales: number;
    otherSales: number;
    totalSales: number;
    paidIn: number;
    paidOut: number;
    expectedCash: number;
    closingCashActual: number | null;
    cashDifference: number | null;
    qrOrders: number;
    manualQrOrders: number;
    manualQrAmount: number;
    transferActual: number | null;
    transferDifference: number | null;
    editedOrders: number;
  };
  denominations: Record<string, number> | null;
  itemStats: { ProductName: string; Unit: string; TotalQty: number; TotalAmount: number }[];
  movements: {
    Id: number;
    Type: 'in' | 'out';
    Amount: number;
    Reason: string;
    CreatedBy: string;
    CreatedAt: string;
    /** 'cash' = thu/chi két cũ (web), 'expense' = phiếu chi bán hàng lập trên app */
    Source?: 'cash' | 'expense';
    Code?: string | null;
    Status?: string | null;
  }[];
  orders: ShiftOrder[];
  /** Kiểm kê thành phẩm cuối ca (null = chưa chốt ca / không có món theo dõi tồn) */
  stocktake?: ShiftStocktake | null;
}

interface ShiftStocktake {
  taskId: number;
  code: string;
  state: StocktakeState;
  total: number;
  matched: number;
  diffs: StocktakeDiff[];
  countedBy: string | null;
  reason: string;
  review: StocktakeReview | null;
}
const STOCKTAKE_TONE = { counting: 'neutral', matched: 'green', pending: 'red', resolved: 'amber' } as const;
const stocktakeSummary = (s: ShiftStocktake) =>
  s.state === 'counting' ? `${s.total} món, tổ bán hàng chưa kiểm xong` : `${s.total} món, ${s.matched} khớp, ${s.diffs.length} lệch`;
const stocktakeActionOf = (s: ShiftStocktake, d: StocktakeDiff) => {
  const l = s.review?.lines.find((x) => x.menuItemId === d.menuItemId && x.name === d.name);
  return l ? STOCKTAKE_ACTION_LABELS[l.action] : 'Chờ xử lý';
};

function DiffBadge({ diff }: { diff: number | null | undefined }) {
  if (diff === null || diff === undefined) return <span className="text-slate-600">—</span>;
  if (diff === 0) return <Badge tone="green">Khớp</Badge>;
  return diff > 0 ? <Badge tone="amber">Thừa {fmtMoney(diff)}</Badge> : <Badge tone="red">Thiếu {fmtMoney(-diff)}</Badge>;
}

/** Huỷ đơn treo chưa thanh toán (CHỈ admin — server kiểm tra lại). Trả danh sách đơn treo mới, null nếu bỏ / lỗi. */
async function cancelPendingOrderReq(o: any, toast: (m: string, t?: any) => void): Promise<any[] | null> {
  const reason = window.prompt(
    `Huỷ đơn ${o.OrderCode} (${o.TableName || 'Mang về'}, ${ceilMoney(Number(o.FinalAmount) || 0).toLocaleString('vi-VN')}đ)?\nNhập lý do huỷ:`
  );
  if (reason === null) return null;
  if (!reason.trim()) {
    toast('Vui lòng ghi lý do huỷ', 'error');
    return null;
  }
  try {
    const res = await fetch('/api/pos/shifts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'cancel_pending', orderId: o.Id, reason: reason.trim() }),
    });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Lỗi huỷ đơn');
    toast(data.message || 'Đã huỷ đơn', 'success');
    return data.pendingOrders || [];
  } catch (e) {
    toast((e as Error).message, 'error');
    return null;
  }
}

export default function PosShiftsPage() {
  const { user, toast, setActivePage, hasPermission } = useApp();
  const canOperate = hasPermission('Menu_POSShifts', 'create');
  const [stocktakeOf, setStocktakeOf] = useState<{ taskId: number; shiftId: number } | null>(null);
  // Sửa đơn đã thanh toán: chỉ Quản lý / Kế toán / Thủ kho (theo vai trò)
  const canEditOrders = canReviewSales(user?.Role);
  // Huỷ đơn treo chưa thanh toán: CHỈ admin
  const isAdmin = user?.Role === 'admin';
  const [tab, setTab] = useState<'current' | 'history'>('current');
  const [section, setSection] = useState<'orders' | 'items' | 'cash'>('orders');

  // Ca hiện tại
  const [loading, setLoading] = useState(true);
  const [shift, setShift] = useState<any>(null);
  const [movements, setMovements] = useState<ShiftReport['movements']>([]);
  const [pendingOrders, setPendingOrders] = useState<any[]>([]);
  const [itemStats, setItemStats] = useState<ShiftReport['itemStats']>([]);
  const [orders, setOrders] = useState<ShiftOrder[]>([]);
  const [lastClosingCash, setLastClosingCash] = useState<number | null>(null);
  const [paidOutside, setPaidOutside] = useState<{ count: number; amount: number }>({ count: 0, amount: 0 });

  // Mở ca
  const [openingCash, setOpeningCash] = useState<number>(0);
  const [openingNotes, setOpeningNotes] = useState('');
  const [opening, setOpening] = useState(false);

  // Hộp thoại
  const [showClose, setShowClose] = useState(false);
  const [report, setReport] = useState<ShiftReport | null>(null);
  const [editOrderId, setEditOrderId] = useState<number | null>(null);

  // Lịch sử
  const [historyFrom, setHistoryFrom] = useState(() => {
    const d = new Date();
    return toLocalDateStr(new Date(d.getFullYear(), d.getMonth(), 1));
  });
  const [historyTo, setHistoryTo] = useState(() => toLocalDateStr(new Date()));
  const [history, setHistory] = useState<any[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);

  const fetchCurrent = useCallback(async () => {
    try {
      const res = await fetch('/api/pos/shifts');
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Lỗi tải ca bán hàng');
      setShift(data.activeShift);
      setMovements(data.movements || []);
      setPendingOrders(data.pendingOrders || []);
      if (!data.activeShift) {
        setItemStats([]);
        setOrders([]);
        setLastClosingCash(data.lastClosingCash ?? null);
        setOpeningCash(Number(data.lastClosingCash) || 0);
        setPaidOutside(data.paidOutsideShift || { count: 0, amount: 0 });
      } else {
        const rep = await fetch(`/api/pos/reports/shift/${data.activeShift.Id}`);
        if (rep.ok) {
          const r = await rep.json();
          setItemStats(r.itemStats || []);
          setOrders(r.orders || []);
        }
      }
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  const fetchHistory = useCallback(async () => {
    setHistoryLoading(true);
    try {
      const qs = new URLSearchParams({ history: '1', from: historyFrom, to: historyTo });
      const res = await fetch(`/api/pos/shifts?${qs}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Lỗi tải lịch sử ca');
      setHistory(data.shifts || []);
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setHistoryLoading(false);
    }
  }, [historyFrom, historyTo, toast]);

  useEffect(() => {
    fetchCurrent();
  }, [fetchCurrent]);

  useEffect(() => {
    if (tab === 'history') fetchHistory();
  }, [tab, fetchHistory]);

  const openReport = async (shiftId: number) => {
    try {
      const res = await fetch(`/api/pos/reports/shift/${shiftId}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Lỗi tải báo cáo ca');
      setReport(data);
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };

  const handleOpenShift = async () => {
    if (openingCash < 0) {
      toast('Tiền đầu ca không hợp lệ', 'error');
      return;
    }
    setOpening(true);
    try {
      const res = await fetch('/api/pos/shifts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'open', openingCash, notes: openingNotes }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Lỗi mở ca bán hàng');
      toast('Đã mở ca bán hàng', 'success');
      setOpeningNotes('');
      await fetchCurrent();
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setOpening(false);
    }
  };

  const tabBtn = (id: 'current' | 'history', label: string) => (
    <button
      type="button"
      onClick={() => setTab(id)}
      className={`min-h-11 px-4 text-sm font-semibold border-b-2 touch-manipulation ${
        tab === id ? 'border-[#1a0f07] text-slate-900' : 'border-transparent text-slate-600 hover:text-slate-800'
      }`}
    >
      {label}
    </button>
  );

  return (
    <div className={pageCls}>
      {/* Toolbar */}
      <div className="px-4 py-2 bg-white border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          {tab === 'current' && shift && canOperate && (
            <>
              <button type="button" className={tBtnPrimary} onClick={() => setShowClose(true)}>
                <Icon name="lock" size={16} /> Chốt ca
              </button>
            </>
          )}
          {tab === 'current' && shift && (
            <button type="button" className={tBtnSecondary} onClick={() => openReport(shift.Id)}>
              <Icon name="receipt" size={16} /> Báo cáo ca
            </button>
          )}
          {tab === 'history' && (
            <>
              <span className="text-sm text-slate-600">Từ</span>
              <DateInput value={historyFrom} onChange={(e) => setHistoryFrom(e.target.value)} className={tInput} />
              <span className="text-sm text-slate-600">đến</span>
              <DateInput value={historyTo} onChange={(e) => setHistoryTo(e.target.value)} className={tInput} />
            </>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2 [&_button]:whitespace-nowrap">
          <div className="flex items-center mr-1">
            {tabBtn('current', 'Ca hiện tại')}
            {tabBtn('history', 'Lịch sử ca')}
          </div>
          <button type="button" className={tBtnSecondary} onClick={() => setActivePage('pos-revenue-report')}>
            <Icon name="chart" size={16} /> Doanh thu
          </button>
          <button
            type="button"
            className={`${tIconBtn} border border-slate-300 bg-white text-slate-600 hover:bg-slate-50`}
            title="Tải lại"
            onClick={() => (tab === 'current' ? fetchCurrent() : fetchHistory())}
          >
            <Icon name="refresh" size={18} />
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto custom-scrollbar">
        {tab === 'history' ? (
          <HistoryTable rows={history} loading={historyLoading} onView={openReport} />
        ) : loading ? (
          <div className="py-16 text-sm">
            <Spinner label="Đang tải thông tin ca..." />
          </div>
        ) : !shift ? (
          /* ============ CHƯA MỞ CA ============ */
          <div className="max-w-md mx-auto my-10 bg-white border border-slate-200 rounded-2xl p-6 space-y-4">
            <div>
              <h3 className="text-base font-semibold text-slate-900">Chưa mở ca bán hàng</h3>
              <p className="text-sm text-slate-600 mt-0.5">Đếm tiền mặt đang có trong két rồi mở ca mới.</p>
            </div>

            {paidOutside.count > 0 && (
              <div className="text-sm text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2 flex gap-2">
                <Icon name="alert" />
                <span>
                  Hôm nay có <b>{paidOutside.count}</b> đơn ({fmtMoney(paidOutside.amount)}đ) thanh toán khi chưa mở ca. Các đơn này không thuộc ca
                  nào. Hãy mở ca trước khi bán.
                </span>
              </div>
            )}

            <div>
              <label className="block text-sm text-slate-600 mb-1">Tiền mặt đầu ca trong két (đ)</label>
              <input
                type="number"
                inputMode="numeric"
                min={0}
                step={1000}
                value={openingCash || ''}
                onChange={(e) => setOpeningCash(Math.max(0, Number(e.target.value) || 0))}
                className={`${tInput} w-full tabular-nums text-lg`}
                placeholder="0"
              />
              {lastClosingCash !== null && (
                <p className="text-xs text-slate-600 mt-1">Tiền thực tế lúc chốt ca trước: {fmtMoney(lastClosingCash)}đ</p>
              )}
            </div>
            <div>
              <label className="block text-sm text-slate-600 mb-1">Thu ngân</label>
              <input type="text" disabled value={user?.FullName || user?.Username || ''} className={`${tInput} w-full bg-slate-50 text-slate-600`} />
            </div>
            <div>
              <label className="block text-sm text-slate-600 mb-1">Ghi chú mở ca</label>
              <input
                type="text"
                value={openingNotes}
                onChange={(e) => setOpeningNotes(e.target.value)}
                placeholder="VD: Ca sáng 06:30 - 14:30"
                className={`${tInput} w-full`}
              />
            </div>
            {canOperate ? (
              <button type="button" onClick={handleOpenShift} disabled={opening} className={`${tBtnPrimary} w-full min-h-12`}>
                <Icon name="unlock" size={16} /> {opening ? 'Đang mở ca...' : 'Mở ca bán hàng'}
              </button>
            ) : (
              <p className="text-xs text-slate-600 text-center">Tài khoản chỉ có quyền xem, không mở ca được.</p>
            )}
          </div>
        ) : (
          /* ============ CA ĐANG MỞ ============ */
          <>
            {/* Gợi ý trong ô tối thiểu 12px cho màn quầy */}
            <div className="pt-3 [&_p:last-child]:text-xs">
            <KpiGrid cols={5}>
              <Kpi
                label="Ca đang mở"
                value={<span className="text-sm">{shift.ShiftCode}</span>}
                hint={`${shift.CashierName} · mở ${fmtTime(shift.OpenedAt)} · đầu ca ${fmtMoney(shift.OpeningCash)}`}
              />
              <Kpi
                label={`Doanh thu (${shift.TotalOrders || 0} đơn)`}
                value={fmtMoney(shift.LiveTotalSales)}
                hint={`TM ${fmtMoney(shift.LiveCashSales)} · CK ${fmtMoney(shift.LiveQRSales)}${shift.LiveOtherSales ? ` · Thẻ ${fmtMoney(shift.LiveOtherSales)}` : ''}`}
              />
              <Kpi
                label={`Chuyển khoản phải nhận (${shift.QROrders || 0} đơn)`}
                value={fmtMoney(shift.LiveQRSales)}
                hint={
                  shift.ManualQROrders
                    ? `${shift.ManualQROrders} đơn xác nhận tay (${fmtMoney(shift.ManualQRAmount)}), kiểm tra app ngân hàng`
                    : 'Đối chiếu với app ngân hàng khi chốt ca'
                }
                tone={shift.ManualQROrders ? 'text-[#a35f2c]' : 'text-slate-900'}
                onClick={() => setSection('orders')}
              />
              <Kpi
                label="Thu / chi tiền két"
                value={signed((shift.TotalPaidIn || 0) - (shift.TotalPaidOut || 0))}
                hint={`Nộp vào ${fmtMoney(shift.TotalPaidIn)} · Chi ra ${fmtMoney(shift.TotalPaidOut)}`}
                onClick={() => setSection('cash')}
              />
              <Kpi
                label="Tiền mặt phải có trong két"
                value={fmtMoney(shift.ExpectedCash)}
                hint="Đầu ca + DT tiền mặt + nộp vào − chi ra"
                tone="text-[#a35f2c]"
              />
            </KpiGrid>
            </div>

            {pendingOrders.length > 0 && (
              <div className="mx-4 mt-3 text-sm text-[#a35f2c] bg-[#fdf6ec] border border-[#ecd3b8] rounded-xl px-3 py-2">
                <div className="flex gap-2">
                  <Icon name="alert" />
                  <span>
                    Còn <b>{pendingOrders.length}</b> đơn chưa thanh toán (
                    {pendingOrders
                      .slice(0, 5)
                      .map((o) => o.TableName || o.OrderCode)
                      .join(', ')}
                    {pendingOrders.length > 5 ? '…' : ''}). Đơn thanh toán sau khi chốt sẽ tính cho ca kế tiếp.
                  </span>
                </div>
                {isAdmin && (
                  <ul className="mt-2 space-y-1">
                    {pendingOrders.map((o) => (
                      <li key={o.Id} className="flex items-center justify-between gap-3 bg-white/70 rounded-lg pl-3 pr-1 py-1">
                        <span className="min-w-0 truncate">
                          {o.TableName || 'Mang về'} · {o.OrderCode} · <span className="tabular-nums">{fmtMoney(o.FinalAmount)}</span>
                          {o.CreatedAt && <span className="text-slate-600"> · tạo {fmtDateTime(o.CreatedAt)}</span>}
                        </span>
                        <button
                          type="button"
                          className="shrink-0 min-h-10 px-3 rounded-lg border border-red-200 text-red-600 bg-white hover:bg-red-50 text-sm font-medium"
                          onClick={async () => {
                            const next = await cancelPendingOrderReq(o, toast);
                            if (next) setPendingOrders(next);
                          }}
                        >
                          Huỷ đơn
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}

            <div className="px-4 pt-3 flex gap-2 overflow-x-auto no-scrollbar [&>button]:shrink-0 [&>button]:whitespace-nowrap">
              <button type="button" className={tChip(section === 'orders')} onClick={() => setSection('orders')}>
                Đơn đã thanh toán ({orders.length})
              </button>
              <button type="button" className={tChip(section === 'items')} onClick={() => setSection('items')}>
                Món bán ({itemStats.length})
              </button>
              <button type="button" className={tChip(section === 'cash')} onClick={() => setSection('cash')}>
                Chi két / phiếu chi ({movements.length})
              </button>
            </div>

            <div className="p-4">
              {section === 'orders' && (
                <OrdersTable orders={orders} canEdit={canEditOrders} onEdit={(id) => setEditOrderId(id)} />
              )}

              {section === 'items' && (
                <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                  <table className="w-full text-sm">
                    <thead className={theadT}>
                      <tr>
                        <th className={`${thT} text-left`}>Món</th>
                        <th className={`${thT} text-left`}>ĐVT</th>
                        <th className={`${thT} text-right`}>SL</th>
                        <th className={`${thT} text-right`}>Thành tiền</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {itemStats.length === 0 ? (
                        <tr>
                          <td colSpan={4} className="py-10 text-center text-slate-600">
                            Chưa có đơn nào thanh toán trong ca
                          </td>
                        </tr>
                      ) : (
                        itemStats.map((it, i) => (
                          <tr key={i}>
                            <td className={`${tdT} text-slate-800`}>{it.ProductName}</td>
                            <td className={`${tdT} text-slate-600`}>{it.Unit}</td>
                            <td className={`${tdT} text-right tabular-nums`}>{fmtMoney(it.TotalQty)}</td>
                            <td className={`${tdT} text-right tabular-nums`}>{fmtMoney(it.TotalAmount)}</td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                  {itemStats.length > 0 && (
                    <p className="px-3 py-2 text-xs text-slate-600 border-t border-slate-100">
                      Thành tiền sau chiết khấu từng món, chưa trừ giảm giá cả đơn ({fmtMoney(shift.LiveDiscount)}đ).
                    </p>
                  )}
                </section>
              )}

              {section === 'cash' && (
                <section className="bg-white border border-slate-200 rounded-xl overflow-hidden max-w-2xl">
                  <table className="w-full text-sm">
                    <tbody className="divide-y divide-slate-100">
                      {movements.length === 0 ? (
                        <tr>
                          <td className="py-10 text-center text-slate-600">
                            Chưa có phiếu chi nào. Phiếu chi bán hàng lập trên app điện thoại (chụp ảnh hàng hóa + biên nhận).
                          </td>
                        </tr>
                      ) : (
                        movements.map((m) => (
                          <tr key={`${m.Source || 'cash'}-${m.Id}`}>
                            <td className={tdT}>
                              <p className="text-slate-800">{m.Reason}</p>
                              <p className="text-xs text-slate-600">
                                {fmtTime(m.CreatedAt)} · {m.CreatedBy}
                              </p>
                            </td>
                            <td className={`${tdT} text-right tabular-nums whitespace-nowrap ${m.Type === 'in' ? 'text-emerald-700' : 'text-rose-700'}`}>
                              {m.Type === 'in' ? '+' : '−'}
                              {fmtMoney(m.Amount)}
                            </td>
                            <td className="pr-3 w-28 text-right">
                              {m.Source === 'expense' && <ExpenseStatusBadge status={m.Status} />}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </section>
              )}
            </div>
          </>
        )}
      </div>

      {showClose && shift && (
        <CloseShiftModal
          shift={shift}
          orders={orders}
          pendingOrders={pendingOrders}
          onPendingChange={setPendingOrders}
          onClose={() => setShowClose(false)}
          onClosed={async (rep) => {
            setShowClose(false);
            setReport(rep);
            await fetchCurrent();
          }}
        />
      )}

      {report && (
        <ZReportModal
          report={report}
          onClose={() => setReport(null)}
          onEditOrder={canEditOrders ? (id) => setEditOrderId(id) : undefined}
          onOpenTask={hasPermission('Menu_ProductionTasks', 'view') ? (id) => setStocktakeOf({ taskId: id, shiftId: report.shift.Id }) : undefined}
        />
      )}

      {stocktakeOf && (
        <StocktakeTaskDrawer
          taskId={stocktakeOf.taskId}
          onClose={async () => {
            const { shiftId } = stocktakeOf;
            setStocktakeOf(null);
            await openReport(shiftId);
            if (tab === 'history') await fetchHistory();
          }}
        />
      )}

      {editOrderId && (
        <EditPaidOrderModal
          orderId={editOrderId}
          onClose={() => setEditOrderId(null)}
          onSaved={async () => {
            setEditOrderId(null);
            await fetchCurrent();
            if (report) await openReport(report.shift.Id);
            if (tab === 'history') await fetchHistory();
          }}
        />
      )}
    </div>
  );
}

/* ======================= Đơn đã thanh toán trong ca ======================= */
function OrdersTable({ orders, canEdit, onEdit }: { orders: ShiftOrder[]; canEdit: boolean; onEdit: (id: number) => void }) {
  const [filter, setFilter] = useState<'' | 'cash' | 'qr_transfer' | 'manual' | 'edited'>('');
  const [q, setQ] = useState('');
  const shown = useMemo(() => {
    const s = foldText(q.trim());
    return orders.filter(
      (o) =>
        (!filter ||
          (filter === 'manual' ? o.ManualTransfer : filter === 'edited' ? o.EditCount > 0 : o.PaymentMethod === filter)) &&
        (!s || foldText(`${o.OrderCode} ${o.TableName || ''} ${o.CustomerName || ''} ${o.TransactionRef || ''}`).includes(s))
    );
  }, [orders, filter, q]);
  const total = shown.reduce((a, o) => a + Number(o.FinalAmount || 0), 0);
  const count = (f: typeof filter) =>
    orders.filter((o) => (f === 'manual' ? o.ManualTransfer : f === 'edited' ? o.EditCount > 0 : o.PaymentMethod === f)).length;

  return (
    <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
      <div className="p-3 border-b border-slate-100 flex flex-wrap items-center gap-2">
        <button type="button" className={tChip(filter === '')} onClick={() => setFilter('')}>
          Tất cả
        </button>
        <button type="button" className={tChip(filter === 'cash')} onClick={() => setFilter('cash')}>
          Tiền mặt ({count('cash')})
        </button>
        <button type="button" className={tChip(filter === 'qr_transfer')} onClick={() => setFilter('qr_transfer')}>
          Chuyển khoản ({count('qr_transfer')})
        </button>
        <button type="button" className={tChip(filter === 'manual')} onClick={() => setFilter('manual')}>
          CK xác nhận tay ({count('manual')})
        </button>
        <button type="button" className={tChip(filter === 'edited')} onClick={() => setFilter('edited')}>
          Đã sửa ({count('edited')})
        </button>
        <div className="flex-1 min-w-[160px]"><SearchInput value={q} onChange={setQ} placeholder="Tìm mã đơn, bàn, khách, mã GD..." className="w-full" size="touch" /></div>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className={theadT}>
            <tr>
              <th className={`${thT} text-left`}>Giờ</th>
              <th className={`${thT} text-left`}>Đơn</th>
              <th className={`${thT} text-left`}>Thanh toán</th>
              <th className={`${thT} text-right`}>Số tiền</th>
              {canEdit && <th className={thT} />}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {shown.map((o) => (
              <tr key={o.Id} className="hover:bg-slate-50">
                <td className={`${tdT} text-slate-600 whitespace-nowrap`}>{fmtTime(o.PaidAt)}</td>
                <td className={tdT}>
                  <p className="tabular-nums text-slate-800">{o.OrderCode}</p>
                  <p className="text-xs text-slate-600">
                    {o.TableName || 'Mang về'}
                    {o.CustomerName ? ` · ${o.CustomerName}` : ''}
                    {o.EditCount > 0 && <span className="text-[#a35f2c]"> · đã sửa {o.EditCount} lần{o.LastEditedBy ? ` (${o.LastEditedBy})` : ''}</span>}
                  </p>
                </td>
                <td className={tdT}>
                  <p className={o.PaymentMethod === 'qr_transfer' ? 'text-blue-700' : o.PaymentMethod === 'cash' ? 'text-emerald-700' : 'text-slate-700'}>
                    {METHOD_LABEL[o.PaymentMethod] || o.PaymentMethod}
                  </p>
                  {o.PaymentMethod === 'qr_transfer' && (
                    <p className="text-xs">
                      {o.ManualTransfer ? (
                        <span className="text-[#a35f2c]">Xác nhận tay, chưa có giao dịch ngân hàng</span>
                      ) : (
                        <span className="text-slate-600">Tự xác nhận · {o.TransactionRef}</span>
                      )}
                    </p>
                  )}
                </td>
                <td className={`${tdT} text-right tabular-nums font-semibold`}>{fmtMoney(o.FinalAmount)}</td>
                {canEdit && (
                  <td className={`${tdT} text-right`}>
                    <button type="button" className={tBtnSecondary} onClick={() => onEdit(o.Id)}>
                      <Icon name="edit" size={16} /> Sửa
                    </button>
                  </td>
                )}
              </tr>
            ))}
            {!shown.length && (
              <tr>
                <td colSpan={5} className="py-10 text-center text-slate-600">
                  Không có đơn
                </td>
              </tr>
            )}
          </tbody>
          {shown.length > 0 && (
            <tfoot className="bg-slate-50 border-t border-slate-200 font-semibold">
              <tr>
                <td className={tdT} colSpan={3}>
                  Cộng {shown.length} đơn
                </td>
                <td className={`${tdT} text-right tabular-nums`}>{fmtMoney(total)}</td>
                {canEdit && <td />}
              </tr>
            </tfoot>
          )}
        </table>
      </div>
    </section>
  );
}

/* ======================= Lịch sử ca ======================= */
function HistoryTable({ rows, loading, onView }: { rows: any[]; loading: boolean; onView: (id: number) => void }) {
  const totals = useMemo(
    () =>
      rows.reduce(
        (a, r) => ({
          orders: a.orders + (r.TotalOrders || 0),
          sales: a.sales + Number(r.TotalSales || 0),
          diff: a.diff + Number(r.CashDifference || 0),
          trDiff: a.trDiff + Number(r.TransferDifference || 0),
        }),
        { orders: 0, sales: 0, diff: 0, trDiff: 0 }
      ),
    [rows]
  );
  if (loading)
    return (
      <div className="py-16 text-sm">
        <Spinner />
      </div>
    );
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm bg-white">
        <thead className={theadT}>
          <tr>
            <th className={`${thT} text-left`}>Mã ca</th>
            <th className={`${thT} text-left`}>Thu ngân</th>
            <th className={`${thT} text-left`}>Mở / chốt</th>
            <th className={`${thT} text-right`}>Số đơn</th>
            <th className={`${thT} text-right`}>Doanh thu</th>
            <th className={`${thT} text-right`}>Lệch tiền mặt</th>
            <th className={`${thT} text-right`}>Chuyển khoản</th>
            <th className={`${thT} text-right`}>Lệch CK</th>
            <th className={`${thT} text-left`}>Kiểm kê</th>
            <th className={thT} />
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {rows.length === 0 ? (
            <tr>
              <td colSpan={10} className="py-10 text-center text-slate-600">
                Không có ca nào đã chốt trong khoảng này
              </td>
            </tr>
          ) : (
            rows.map((r) => (
              <tr key={r.Id} className="hover:bg-slate-50 cursor-pointer" onDoubleClick={() => onView(r.Id)}>
                <td className={`${tdT} tabular-nums text-slate-800`}>{r.ShiftCode}</td>
                <td className={tdT}>
                  <p className="text-slate-800">{r.CashierName}</p>
                  {r.ClosedBy && r.ClosedBy !== r.CashierName && <p className="text-xs text-slate-600">Chốt bởi {r.ClosedBy}</p>}
                </td>
                <td className={`${tdT} text-slate-600 text-xs`}>
                  <p>{fmtDateTime(r.OpenedAt)}</p>
                  <p>{fmtDateTime(r.ClosedAt)}</p>
                </td>
                <td className={`${tdT} text-right tabular-nums`}>{r.TotalOrders}</td>
                <td className={`${tdT} text-right tabular-nums`}>{fmtMoney(r.TotalSales)}</td>
                <td className={`${tdT} text-right`}>
                  <DiffBadge diff={r.CashDifference === null ? null : Number(r.CashDifference)} />
                </td>
                <td className={`${tdT} text-right tabular-nums`}>{fmtMoney(r.TotalQRSales)}</td>
                <td className={`${tdT} text-right`}>
                  {r.TransferDifference === null ? (
                    <span className="text-xs text-slate-600">Chưa đối soát</span>
                  ) : (
                    <DiffBadge diff={Number(r.TransferDifference)} />
                  )}
                </td>
                <td className={tdT}>
                  {r.StocktakeState ? (
                    <Badge tone={STOCKTAKE_TONE[r.StocktakeState as StocktakeState]}>
                      {r.StocktakeState === 'pending' ? `Lệch ${r.StocktakeDiffs} món, chờ xử lý` : STOCKTAKE_STATE_LABELS[r.StocktakeState as StocktakeState]}
                    </Badge>
                  ) : (
                    <span className="text-xs text-slate-600">Không có</span>
                  )}
                </td>
                <td className={`${tdT} text-right`}>
                  <button type="button" className={tBtnSecondary} onClick={() => onView(r.Id)}>
                    <Icon name="receipt" size={16} /> Xem
                  </button>
                </td>
              </tr>
            ))
          )}
        </tbody>
        {rows.length > 0 && (
          <tfoot className="bg-slate-50 border-t border-slate-200 font-semibold">
            <tr>
              <td className={tdT} colSpan={3}>
                Cộng {rows.length} ca
              </td>
              <td className={`${tdT} text-right tabular-nums`}>{totals.orders}</td>
              <td className={`${tdT} text-right tabular-nums`}>{fmtMoney(totals.sales)}</td>
              <td className={`${tdT} text-right tabular-nums ${totals.diff < 0 ? 'text-rose-700' : ''}`}>{signed(totals.diff)}</td>
              <td />
              <td className={`${tdT} text-right tabular-nums ${totals.trDiff < 0 ? 'text-rose-700' : ''}`}>{signed(totals.trDiff)}</td>
              <td />
              <td />
            </tr>
          </tfoot>
        )}
      </table>
    </div>
  );
}

/* ======================= Khung hộp thoại cỡ cảm ứng ======================= */
function TouchModal({
  title,
  subtitle,
  onClose,
  children,
  footer,
  width = 'sm:max-w-lg',
}: {
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  onClose: () => void;
  children: React.ReactNode;
  footer?: React.ReactNode;
  width?: string;
}) {
  return (
    <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-stretch sm:items-center justify-center sm:p-4">
      <div className={`bg-white w-full ${width} sm:rounded-2xl shadow-2xl flex flex-col max-h-[100dvh] sm:max-h-[94vh] overflow-hidden`}>
        <div className="px-5 py-3 border-b border-slate-200 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <h2 className="text-base font-semibold text-slate-900 truncate">{title}</h2>
            {subtitle && <p className="text-xs text-slate-600 truncate">{subtitle}</p>}
          </div>
          <button type="button" onClick={onClose} className={`${tIconBtn} bg-slate-100 hover:bg-slate-200 text-slate-600`} title="Đóng">
            <Icon name="x" size={18} />
          </button>
        </div>
        <div className="flex-1 overflow-y-auto custom-scrollbar">{children}</div>
        {footer && <div className="px-5 py-3 border-t border-slate-200 grid grid-cols-2 gap-3">{footer}</div>}
      </div>
    </div>
  );
}

/* ======================= Phiếu chi bán hàng (lập trên app) ======================= */
const EXPENSE_STATUS: Record<string, { label: string; cls: string }> = {
  pending: { label: 'Chờ KT duyệt', cls: 'text-[#a35f2c] bg-[#fdf6ec]' },
  approved: { label: 'KT đã duyệt', cls: 'text-emerald-700 bg-emerald-50' },
  rejected: { label: 'KT từ chối', cls: 'text-rose-700 bg-rose-50' },
};
function ExpenseStatusBadge({ status }: { status?: string | null }) {
  const st = EXPENSE_STATUS[status || ''] || { label: status || '', cls: 'text-slate-600 bg-slate-100' };
  return <span className={`inline-block px-2 py-0.5 rounded text-xs font-medium whitespace-nowrap ${st.cls}`}>{st.label}</span>;
}

/* ======================= Chốt ca ======================= */
function CloseShiftModal({
  shift,
  orders,
  pendingOrders,
  onPendingChange,
  onClose,
  onClosed,
}: {
  shift: any;
  orders: ShiftOrder[];
  pendingOrders: any[];
  onPendingChange?: (list: any[]) => void;
  onClose: () => void;
  onClosed: (report: ShiftReport) => void;
}) {
  const { toast, user } = useApp();
  const isAdmin = user?.Role === 'admin';
  const [denoms, setDenoms] = useState<Record<number, number>>(emptyDenoms);
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [pending, setPending] = useState<any[]>(pendingOrders);
  const [confirmPending, setConfirmPending] = useState(false);
  const [confirmZero, setConfirmZero] = useState(false);
  const [transferActual, setTransferActual] = useState('');
  const [skipTransfer, setSkipTransfer] = useState(false);
  const [showTransfers, setShowTransfers] = useState(false);

  const counted = useMemo(() => DENOMINATIONS.reduce((s, d) => s + d * (denoms[d] || 0), 0), [denoms]);
  const expected = Number(shift.ExpectedCash) || 0;
  const diff = counted - expected;
  const expectedTransfer = Number(shift.LiveQRSales) || 0;
  const transferDiff = transferActual === '' ? null : (Number(transferActual) || 0) - expectedTransfer;
  const transferOrders = orders.filter((o) => o.PaymentMethod === 'qr_transfer');
  const needZeroConfirm = counted === 0 && expected > 0;
  const needTransfer = expectedTransfer > 0 && !skipTransfer && transferActual === '';
  const blocked = (pending.length > 0 && !confirmPending) || (needZeroConfirm && !confirmZero) || needTransfer;

  const submit = async () => {
    if ((diff !== 0 || (transferDiff !== null && transferDiff !== 0)) && !notes.trim()) {
      toast('Có chênh lệch. Vui lòng ghi lý do', 'error');
      return;
    }
    setSaving(true);
    try {
      const res = await fetch('/api/pos/shifts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          action: 'close',
          denominations: denoms,
          transferActual: skipTransfer || transferActual === '' ? null : Number(transferActual) || 0,
          notes,
          confirmPending,
        }),
      });
      const data = await res.json();
      if (res.status === 409 && data.pendingOrders) {
        setPending(data.pendingOrders);
        setConfirmPending(false);
        toast(data.error, 'error');
        return;
      }
      if (!res.ok) throw new Error(data.error || 'Lỗi chốt ca');
      toast(data.stocktake?.code ? `Đã chốt ca. Giao việc kiểm kê ${data.stocktake.code} cho Tổ bán hàng` : 'Đã chốt ca bán hàng', 'success');
      onClosed(data.report);
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const step = (d: number, delta: number) => setDenoms((p) => ({ ...p, [d]: Math.max(0, (p[d] || 0) + delta) }));

  return (
    <TouchModal
      title={`Chốt ca ${shift.ShiftCode}`}
      subtitle="Đếm tiền mặt trong két + đối chiếu tiền chuyển khoản với app ngân hàng"
      onClose={onClose}
      width="sm:max-w-2xl"
      footer={
        <>
          <button type="button" className={tBtnSecondary} onClick={onClose}>
            Huỷ
          </button>
          <button type="button" className={tBtnPrimary} onClick={submit} disabled={saving || blocked}>
            <Icon name="lock" size={16} /> {saving ? 'Đang chốt...' : 'Chốt ca, in báo cáo'}
          </button>
        </>
      }
    >
      <div className="p-5 space-y-5">
        {pending.length > 0 && (
          <div className="text-sm text-[#a35f2c] bg-[#fdf6ec] border border-[#ecd3b8] rounded-xl px-4 py-3 space-y-2">
            <p className="font-semibold">Còn {pending.length} đơn chưa thanh toán:</p>
            <ul className="max-h-40 overflow-y-auto custom-scrollbar space-y-0.5">
              {pending.map((o) => (
                <li key={o.Id} className="flex items-center justify-between gap-2">
                  <span>
                    {o.TableName || 'Mang về'} · {o.OrderCode}
                  </span>
                  <span className="flex items-center gap-2">
                    <span className="tabular-nums">{fmtMoney(o.FinalAmount)}</span>
                    {isAdmin && (
                      <button
                        type="button"
                        className="min-h-9 px-2.5 rounded-lg border border-red-200 text-red-600 bg-white hover:bg-red-50 text-xs font-medium"
                        onClick={async () => {
                          const next = await cancelPendingOrderReq(o, toast);
                          if (next) {
                            setPending(next);
                            onPendingChange?.(next);
                          }
                        }}
                      >
                        Huỷ đơn
                      </button>
                    )}
                  </span>
                </li>
              ))}
            </ul>
            <label className="flex items-center gap-3 min-h-11 cursor-pointer">
              <input type="checkbox" className="w-5 h-5" checked={confirmPending} onChange={(e) => setConfirmPending(e.target.checked)} />
              <span>Vẫn chốt ca. Các đơn này khi thanh toán sẽ tính cho ca sau</span>
            </label>
          </div>
        )}

        {/* ---- Tiền mặt ---- */}
        <section className="space-y-3">
          <h3 className="text-sm font-semibold text-slate-800">1. Tiền mặt trong két</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            {DENOMINATIONS.map((d) => (
              <div key={d} className="flex items-center justify-between gap-2 border border-slate-200 rounded-xl pl-3 pr-1 py-1">
                <span className="tabular-nums text-sm text-slate-700 w-20">{fmtMoney(d)}</span>
                <div className="flex items-center gap-1">
                  <button type="button" className={`${tIconBtn} bg-slate-100 text-slate-700`} onClick={() => step(d, -1)}>
                    −
                  </button>
                  <input
                    type="number"
                    inputMode="numeric"
                    min={0}
                    value={denoms[d] || ''}
                    placeholder="0"
                    onChange={(e) => setDenoms((p) => ({ ...p, [d]: Math.max(0, Math.floor(Number(e.target.value) || 0)) }))}
                    className={`${tInput} w-16 text-center tabular-nums px-1`}
                  />
                  <button type="button" className={`${tIconBtn} bg-slate-100 text-slate-900`} onClick={() => step(d, 1)}>
                    +
                  </button>
                </div>
              </div>
            ))}
          </div>
          <div className="border border-slate-200 rounded-xl divide-y divide-slate-100 text-sm">
            <Row label="Tiền đầu ca" value={fmtMoney(shift.OpeningCash)} />
            <Row label="Doanh thu tiền mặt" value={`+${fmtMoney(shift.LiveCashSales)}`} />
            <Row label="Nộp tiền vào két" value={`+${fmtMoney(shift.TotalPaidIn)}`} />
            <Row label="Chi tiền từ két" value={`−${fmtMoney(shift.TotalPaidOut)}`} />
            <Row label="Tiền mặt phải có" value={fmtMoney(expected)} strong />
            <Row label="Tiền thực tế đếm được" value={fmtMoney(counted)} strong />
            <div className="px-4 py-2.5 flex items-center justify-between">
              <span className="text-slate-600">Chênh lệch tiền mặt</span>
              <DiffBadge diff={diff} />
            </div>
          </div>
          {needZeroConfirm && (
            <label className="flex items-center gap-3 min-h-11 text-sm text-rose-700 cursor-pointer">
              <input type="checkbox" className="w-5 h-5" checked={confirmZero} onChange={(e) => setConfirmZero(e.target.checked)} />
              <span>Chưa nhập tờ tiền nào. Xác nhận két thực sự trống (thiếu {fmtMoney(expected)}đ)</span>
            </label>
          )}
        </section>

        {/* ---- Chuyển khoản ---- */}
        <section className="space-y-3">
          <h3 className="text-sm font-semibold text-slate-800">2. Tiền chuyển khoản</h3>
          <div className="border border-slate-200 rounded-xl divide-y divide-slate-100 text-sm">
            <Row
              label={`Chuyển khoản theo phần mềm (${transferOrders.length} đơn)`}
              value={fmtMoney(expectedTransfer)}
              strong
              hint={shift.ManualQROrders ? `${shift.ManualQROrders} đơn thu ngân xác nhận tay (${fmtMoney(shift.ManualQRAmount)}), kiểm kỹ` : undefined}
            />
            <div className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2">
              <span className="text-slate-600">Thực nhận theo app / sao kê ngân hàng</span>
              <input
                type="number"
                inputMode="numeric"
                min={0}
                value={transferActual}
                onChange={(e) => {
                  setTransferActual(e.target.value);
                  setSkipTransfer(false);
                }}
                placeholder={expectedTransfer ? String(expectedTransfer) : '0'}
                className={`${tInput} w-44 text-right tabular-nums`}
              />
            </div>
            <div className="px-4 py-2.5 flex flex-wrap items-center justify-between gap-2">
              <span className="text-slate-600">Chênh lệch chuyển khoản</span>
              {transferDiff === null ? <span className="text-xs text-slate-600">Chưa nhập</span> : <DiffBadge diff={transferDiff} />}
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            {expectedTransfer > 0 && (
              <button type="button" className={tBtnSecondary} onClick={() => (setTransferActual(String(expectedTransfer)), setSkipTransfer(false))}>
                Khớp đúng {fmtMoney(expectedTransfer)}
              </button>
            )}
            {transferOrders.length > 0 && (
              <button type="button" className={tBtnSecondary} onClick={() => setShowTransfers((v) => !v)}>
                {showTransfers ? 'Ẩn' : 'Xem'} {transferOrders.length} đơn chuyển khoản
              </button>
            )}
            {expectedTransfer > 0 && (
              <label className="flex items-center gap-3 min-h-11 px-2 text-sm text-slate-600 cursor-pointer">
                <input
                  type="checkbox"
                  className="w-5 h-5"
                  checked={skipTransfer}
                  onChange={(e) => {
                    setSkipTransfer(e.target.checked);
                    if (e.target.checked) setTransferActual('');
                  }}
                />
                Chưa đối soát được (để sau)
              </label>
            )}
          </div>
          {showTransfers && (
            <div className="border border-slate-200 rounded-xl divide-y divide-slate-100 text-sm max-h-56 overflow-y-auto custom-scrollbar">
              {transferOrders.map((o) => (
                <div key={o.Id} className="px-4 py-2 flex justify-between gap-3">
                  <span>
                    {fmtTime(o.PaidAt)} · {o.OrderCode} · {o.TableName || 'Mang về'}
                    <span className={`block text-xs ${o.ManualTransfer ? 'text-[#a35f2c]' : 'text-slate-600'}`}>
                      {o.ManualTransfer ? 'Xác nhận tay' : `Tự xác nhận · ${o.TransactionRef}`}
                    </span>
                  </span>
                  <span className="tabular-nums font-semibold">{fmtMoney(o.FinalAmount)}</span>
                </div>
              ))}
            </div>
          )}
          {transferDiff !== null && transferDiff !== 0 && (
            <p className="text-xs text-slate-600">
              Lệch chuyển khoản thường do bấm nhầm Tiền mặt / Chuyển khoản. Sửa đơn ở tab “Đơn đã thanh toán” (sau khi chốt vẫn sửa được, quản lý) để
              số liệu ca tự tính lại.
            </p>
          )}
        </section>

        <div>
          <label className="block text-sm text-slate-600 mb-1">
            Ghi chú chốt ca {(diff !== 0 || (transferDiff !== null && transferDiff !== 0)) && <span className="text-rose-600">(bắt buộc khi có chênh lệch)</span>}
          </label>
          <textarea
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Lý do chênh lệch, bàn giao cho ai..."
            className="w-full px-3 py-2 rounded-xl border border-slate-300 text-base focus:outline-none focus:border-[#c8773a]"
          />
        </div>
      </div>
    </TouchModal>
  );
}

function Row({ label, value, strong, hint }: { label: string; value: string; strong?: boolean; hint?: string }) {
  return (
    <div className="px-4 py-2 flex items-center justify-between gap-3">
      <span className={strong ? 'font-semibold text-slate-800' : 'text-slate-600'}>
        {label}
        {hint && <span className="block text-xs font-normal text-[#a35f2c]">{hint}</span>}
      </span>
      <span className={`tabular-nums ${strong ? 'font-semibold text-slate-900' : 'text-slate-700'}`}>{value}</span>
    </div>
  );
}

/** Phiếu kiểm kê của ca, mở ngay trong trang Chốt ca (nằm trên hộp báo cáo). */
function StocktakeTaskDrawer({ taskId, onClose }: { taskId: number; onClose: () => void }) {
  const { user, hasPermission } = useApp();
  const people = usePeople();
  const [step, setStep] = useState<{ task: Task; step: WorkflowStep } | null>(null);
  const [version, setVersion] = useState(0);
  return (
    <div className="relative z-[60]">
      <TaskDrawer
        key={version}
        taskId={taskId}
        workers={people.workers}
        groups={people.groups}
        rights={{ view: true, edit: hasPermission('Menu_ProductionTasks', 'edit'), create: hasPermission('Menu_ProductionTasks', 'create') }}
        me={user?.FullName || user?.Username || ''}
        onClose={onClose}
        onChanged={() => {}}
        onStep={(task, s) => setStep({ task, step: s })}
      />
      {step && (
        <StepModal
          task={step.task}
          step={step.step}
          onClose={() => setStep(null)}
          onDone={() => {
            setStep(null);
            setVersion((v) => v + 1);
          }}
        />
      )}
    </div>
  );
}

/* ======================= Báo cáo chốt ca (Z-Report) ======================= */
const esc = escHtml;

function buildZReportLines(r: ShiftReport) {
  const s = r.summary;
  const closed = r.shift.Status === 'closed';
  const lines: { label: string; value: string; strong?: boolean; sep?: boolean }[] = [];
  const add = (label: string, value: string, strong = false) => lines.push({ label, value, strong });
  const sep = () => lines.push({ label: '', value: '', sep: true });

  add('Thu ngân', r.shift.CashierName);
  if (r.shift.ClosedBy && r.shift.ClosedBy !== r.shift.CashierName) add('Người chốt', r.shift.ClosedBy);
  add('Mở ca', fmtDateTime(r.shift.OpenedAt));
  add('Chốt ca', closed ? fmtDateTime(r.shift.ClosedAt) : 'Chưa chốt (tạm tính)');
  sep();
  add('Số đơn đã thanh toán', String(s.totalOrders));
  if (s.editedOrders > 0) add('Trong đó đơn đã sửa', String(s.editedOrders));
  if (s.cancelledOrders > 0) add(`Đơn huỷ (${s.cancelledOrders})`, fmtMoney(s.cancelledAmount));
  if (s.discountTotal > 0) add('Giảm giá đơn', fmtMoney(s.discountTotal));
  add('Doanh thu tiền mặt', fmtMoney(s.cashSales));
  add(`Doanh thu chuyển khoản (${s.qrOrders} đơn)`, fmtMoney(s.qrSales));
  if (s.otherSales > 0) add('Doanh thu khác (thẻ...)', fmtMoney(s.otherSales));
  add('TỔNG DOANH THU', fmtMoney(s.totalSales), true);
  sep();
  add('Tiền đầu ca', fmtMoney(s.openingCash));
  add('+ Doanh thu tiền mặt', fmtMoney(s.cashSales));
  add('+ Nộp tiền vào két', fmtMoney(s.paidIn));
  add('− Chi tiền từ két', fmtMoney(s.paidOut));
  add('Tiền mặt phải có', fmtMoney(s.expectedCash), true);
  if (closed) {
    add('Tiền mặt thực tế', fmtMoney(s.closingCashActual || 0), true);
    add('Chênh lệch tiền mặt', signed(s.cashDifference || 0), true);
  }
  sep();
  add('Chuyển khoản theo phần mềm', fmtMoney(s.qrSales));
  if (s.manualQrOrders > 0) add(`  trong đó xác nhận tay (${s.manualQrOrders})`, fmtMoney(s.manualQrAmount));
  if (closed) {
    if (s.transferActual === null) add('Chuyển khoản thực nhận', 'Chưa đối soát');
    else {
      add('Chuyển khoản thực nhận', fmtMoney(s.transferActual), true);
      add('Chênh lệch chuyển khoản', signed(s.transferDifference || 0), true);
    }
  }
  return lines;
}

/** Biên bản chốt ca khổ A4 (in máy in văn phòng). */
function buildShiftA4Html(
  r: ShiftReport,
  lines: ReturnType<typeof buildZReportLines>,
  denomRows: { d: number; n: number }[],
  company: CompanyInfo | null
) {
  const closed = r.shift.Status === 'closed';
  // Nhóm các dòng tổng hợp theo dấu phân cách: thông tin ca · doanh thu · tiền mặt · chuyển khoản
  const groups: (typeof lines)[] = [[]];
  for (const l of lines) {
    if (l.sep) groups.push([]);
    else groups[groups.length - 1].push(l);
  }
  const titles = ['I. Thông tin ca', 'II. Doanh thu', 'III. Đối soát tiền mặt', 'IV. Đối soát chuyển khoản'];
  const kv = (g: typeof lines) =>
    `<table class="kv">${g
      .map((l) => `<tr${l.strong ? ' class="b"' : ''}><td>${esc(l.label.trim())}</td><td class="r">${esc(l.value)}</td></tr>`)
      .join('')}</table>`;
  let sec = 4;
  const next = () => ['V', 'VI', 'VII', 'VIII', 'IX', 'X'][sec++ - 4];
  const parts: string[] = groups.filter((g) => g.length).map((g, i) => `<h3>${titles[i] || ''}</h3>${kv(g)}`);

  if (denomRows.length) {
    const total = denomRows.reduce((t, x) => t + x.d * x.n, 0);
    parts.push(`<h3>${next()}. Bảng kê tiền mặt</h3><table><thead><tr><th style="width:40px">STT</th><th>Mệnh giá</th><th>Số tờ</th><th>Thành tiền</th></tr></thead><tbody>${denomRows
      .map((x, i) => `<tr><td class="c">${i + 1}</td><td class="r">${fmtMoney(x.d)}</td><td class="r">${x.n}</td><td class="r">${fmtMoney(x.d * x.n)}</td></tr>`)
      .join('')}<tr class="b"><td colspan="3" class="c">Cộng</td><td class="r">${fmtMoney(total)}</td></tr></tbody></table>`);
  }
  if (r.movements.length) {
    parts.push(`<h3>${next()}. Thu / chi tiền két</h3><table><thead><tr><th style="width:40px">STT</th><th>Thời gian</th><th>Nội dung</th><th>Người lập</th><th>Thu</th><th>Chi</th></tr></thead><tbody>${r.movements
      .map(
        (m, i) =>
          `<tr><td class="c">${i + 1}</td><td>${esc(fmtDateTime(m.CreatedAt))}</td><td>${esc(m.Code ? `${m.Code} · ${m.Reason}` : m.Reason)}</td><td>${esc(
            m.CreatedBy
          )}</td><td class="r">${m.Type === 'in' ? fmtMoney(m.Amount) : ''}</td><td class="r">${m.Type === 'out' ? fmtMoney(m.Amount) : ''}</td></tr>`
      )
      .join('')}</tbody></table>`);
  }
  if (r.stocktake) {
    const s = r.stocktake;
    parts.push(
      `<h3>${next()}. Kiểm kê thành phẩm (${esc(s.code)})</h3><p>${esc(stocktakeSummary(s))}. ${esc(STOCKTAKE_STATE_LABELS[s.state])}.${
        s.countedBy ? ` Người kiểm: ${esc(s.countedBy)}.` : ''
      }${s.reason ? ` Lý do lệch: ${esc(s.reason)}.` : ''}</p>${
        s.diffs.length
          ? `<table><thead><tr><th style="width:40px">STT</th><th>Tên món</th><th>Theo dữ liệu</th><th>Thực tế</th><th>Chênh</th><th>Cách xử lý</th></tr></thead><tbody>${s.diffs
              .map(
                (d, i) =>
                  `<tr><td class="c">${i + 1}</td><td>${esc(d.name)}</td><td class="r">${fmtQty(d.qty)}</td><td class="r">${fmtQty(d.counted)}</td><td class="r">${
                    d.delta > 0 ? '+' : ''
                  }${fmtQty(d.delta)}</td><td>${esc(stocktakeActionOf(s, d))}</td></tr>`
              )
              .join('')}</tbody></table>`
          : ''
      }${s.review ? `<p>Ý kiến quản lý: ${esc(s.review.note)} (${esc(s.review.by)})</p>` : ''}`
    );
  }
  if (r.itemStats.length) {
    const tQty = r.itemStats.reduce((t, x) => t + Number(x.TotalQty || 0), 0);
    const tAmt = r.itemStats.reduce((t, x) => t + Number(x.TotalAmount || 0), 0);
    parts.push(`<h3>${next()}. Món bán trong ca</h3><table><thead><tr><th style="width:40px">STT</th><th>Tên món</th><th>ĐVT</th><th>Số lượng</th><th>Thành tiền</th></tr></thead><tbody>${r.itemStats
      .map(
        (it, i) =>
          `<tr><td class="c">${i + 1}</td><td>${esc(it.ProductName)}</td><td class="c">${esc(it.Unit || '')}</td><td class="r">${fmtMoney(
            Number(it.TotalQty)
          )}</td><td class="r">${fmtMoney(Number(it.TotalAmount))}</td></tr>`
      )
      .join('')}<tr class="b"><td colspan="3" class="c">Cộng</td><td class="r">${fmtMoney(tQty)}</td><td class="r">${fmtMoney(tAmt)}</td></tr></tbody></table>`);
  }
  if (r.orders?.length) {
    const tAmt = r.orders.reduce((t, o) => t + Number(o.FinalAmount || 0), 0);
    parts.push(`<h3>${next()}. Danh sách đơn đã thanh toán</h3><table><thead><tr><th style="width:40px">STT</th><th>Mã đơn</th><th>Giờ</th><th>Bàn / khách</th><th>Hình thức</th><th>Số tiền</th></tr></thead><tbody>${r.orders
      .map(
        (o, i) =>
          `<tr><td class="c">${i + 1}</td><td>${esc(o.OrderCode)}${o.EditCount > 0 ? ' <i>(đã sửa)</i>' : ''}</td><td class="c">${esc(fmtTime(o.PaidAt))}</td><td>${esc(
            [o.TableName || 'Mang về', o.CustomerName].filter(Boolean).join(' · ')
          )}</td><td>${esc(METHOD_LABEL[o.PaymentMethod] || o.PaymentMethod)}${o.ManualTransfer ? ' (xác nhận tay)' : ''}</td><td class="r">${fmtMoney(
            Number(o.FinalAmount)
          )}</td></tr>`
      )
      .join('')}<tr class="b"><td colspan="5" class="c">Cộng</td><td class="r">${fmtMoney(tAmt)}</td></tr></tbody></table>`);
  }

  const d = closed && r.shift.ClosedAt ? new Date(r.shift.ClosedAt) : new Date(Date.now() + 7 * 3600 * 1000);
  return `${companyHeaderHtml(company)}
<h1>Biên bản chốt ca bán hàng</h1>
<p class="sub">${closed ? '' : '(Ca đang mở — số liệu tạm tính) '}Mã ca: ${esc(r.shift.ShiftCode)}</p>
<p class="no">Từ ${esc(fmtDateTime(r.shift.OpenedAt))} đến ${esc(closed ? fmtDateTime(r.shift.ClosedAt) : 'nay')}</p>
${parts.join('\n')}
${r.shift.Notes ? `<h3>Ghi chú</h3><p>${esc(r.shift.Notes)}</p>` : ''}
<p class="date">Ngày ${d.getUTCDate()} tháng ${d.getUTCMonth() + 1} năm ${d.getUTCFullYear()}</p>
${signHtml([
  { title: 'Thu ngân giao ca', name: r.shift.CashierName },
  { title: 'Quản lý nhận ca', name: r.shift.ClosedBy && r.shift.ClosedBy !== r.shift.CashierName ? r.shift.ClosedBy : '' },
  { title: 'Kế toán' },
])}`;
}

function ZReportModal({
  report,
  onClose,
  onEditOrder,
  onOpenTask,
}: {
  report: ShiftReport;
  onClose: () => void;
  onEditOrder?: (id: number) => void;
  onOpenTask?: (taskId: number) => void;
}) {
  const { toast } = useApp();
  const lines = buildZReportLines(report);
  const closed = report.shift.Status === 'closed';
  const [showOrders, setShowOrders] = useState(false);
  const denomRows = report.denominations
    ? DENOMINATIONS.filter((d) => report.denominations![String(d)]).map((d) => ({
        d,
        n: report.denominations![String(d)],
      }))
    : [];

  const print = () => {
    const ok = printA4(`Bien ban chot ca ${report.shift.ShiftCode}`, (company) => buildShiftA4Html(report, lines, denomRows, company));
    if (!ok) toast('Trình duyệt chặn cửa sổ in, hãy cho phép pop-up', 'error');
  };

  return (
    <TouchModal
      title={`Báo cáo chốt ca ${report.shift.ShiftCode}`}
      subtitle={closed ? `Chốt lúc ${fmtDateTime(report.shift.ClosedAt)}` : 'Ca đang mở, số liệu tạm tính'}
      onClose={onClose}
      width="sm:max-w-lg"
      footer={
        <>
          <button type="button" className={tBtnSecondary} onClick={onClose}>
            Đóng
          </button>
          <button type="button" className={tBtnPrimary} onClick={print}>
            <Icon name="print" size={16} /> In biên bản (A4)
          </button>
        </>
      }
    >
      <div className="p-5 text-sm space-y-4">
        <div className="divide-y divide-slate-100 border border-slate-200 rounded-xl">
          {lines
            .filter((l) => !l.sep)
            .map((l, i) => (
              <div key={i} className="px-4 py-2 flex justify-between gap-3">
                <span className={l.strong ? 'font-semibold text-slate-800' : 'text-slate-600'}>{l.label}</span>
                <span className={`tabular-nums text-right ${l.strong ? 'font-semibold text-slate-900' : 'text-slate-700'}`}>{l.value}</span>
              </div>
            ))}
        </div>

        {denomRows.length > 0 && (
          <div>
            <p className="font-semibold text-slate-700 mb-1">Bảng kê tiền mặt</p>
            <div className="grid grid-cols-2 gap-x-4 text-slate-600">
              {denomRows.map((x) => (
                <div key={x.d} className="flex justify-between tabular-nums">
                  <span>
                    {fmtMoney(x.d)} × {x.n}
                  </span>
                  <span>{fmtMoney(x.d * x.n)}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {report.stocktake && (
          <div className="border border-slate-200 rounded-xl p-4">
            <div className="flex items-center justify-between gap-2">
              <p className="font-semibold text-slate-800">Kiểm kê thành phẩm</p>
              <Badge tone={STOCKTAKE_TONE[report.stocktake.state]}>{STOCKTAKE_STATE_LABELS[report.stocktake.state]}</Badge>
            </div>
            <p className="mt-1 text-slate-600">
              {stocktakeSummary(report.stocktake)}
              {report.stocktake.countedBy ? ` · ${report.stocktake.countedBy} kiểm` : ''}
            </p>
            {report.stocktake.reason && <p className="mt-1 text-slate-600">Lý do lệch: {report.stocktake.reason}</p>}
            {report.stocktake.diffs.map((d) => (
              <div key={`${d.menuItemId}-${d.name}`} className="mt-2 flex justify-between gap-3">
                <span>
                  {d.name}: {fmtQty(d.qty)} → {fmtQty(d.counted)}
                  <span className="block text-xs text-slate-600">{stocktakeActionOf(report.stocktake!, d)}</span>
                </span>
                <span className="tabular-nums font-semibold text-rose-700">
                  {d.delta > 0 ? 'Thừa' : 'Thiếu'} {fmtQty(Math.abs(d.delta))}
                </span>
              </div>
            ))}
            {report.stocktake.review && (
              <p className="mt-2 text-slate-600">
                {report.stocktake.review.by}: {report.stocktake.review.note}
              </p>
            )}
            {onOpenTask && (
              <button type="button" className={`${tBtnSecondary} w-full mt-3`} onClick={() => onOpenTask(report.stocktake!.taskId)}>
                {report.stocktake.state === 'pending' ? 'Xử lý lệch' : 'Xem phiếu kiểm kê'}
              </button>
            )}
          </div>
        )}

        {report.movements.length > 0 && (
          <div>
            <p className="font-semibold text-slate-700 mb-1">Chi tiền két / phiếu chi</p>
            {report.movements.map((m) => (
              <div key={`${m.Source || 'cash'}-${m.Id}`} className="flex justify-between gap-3 text-slate-600">
                <span>
                  {m.Reason} <span className="text-slate-600">· {m.CreatedBy}</span>
                </span>
                <span className={`tabular-nums ${m.Type === 'in' ? 'text-emerald-700' : 'text-rose-700'}`}>
                  {m.Type === 'in' ? '+' : '−'}
                  {fmtMoney(m.Amount)}
                </span>
              </div>
            ))}
          </div>
        )}

        {report.shift.Notes && (
          <p className="text-slate-600">
            <span className="font-semibold text-slate-700">Ghi chú: </span>
            {report.shift.Notes}
          </p>
        )}

        {report.orders?.length > 0 && (
          <div className="space-y-2">
            <button type="button" className={`${tBtnSecondary} w-full`} onClick={() => setShowOrders((v) => !v)}>
              {showOrders ? 'Ẩn' : 'Xem'} {report.orders.length} đơn của ca{onEditOrder ? ' / sửa đơn' : ''}
            </button>
            {showOrders && (
              <div className="border border-slate-200 rounded-xl divide-y divide-slate-100 max-h-72 overflow-y-auto custom-scrollbar">
                {report.orders.map((o) => (
                  <div key={o.Id} className="px-3 py-2 flex items-center justify-between gap-2">
                    <span className="min-w-0">
                      <span className="tabular-nums">{o.OrderCode}</span>
                      <span className="block text-xs text-slate-600">
                        {fmtTime(o.PaidAt)} · {METHOD_LABEL[o.PaymentMethod] || o.PaymentMethod}
                        {o.EditCount > 0 ? ' · đã sửa' : ''}
                      </span>
                    </span>
                    <span className="flex items-center gap-2">
                      <span className="tabular-nums font-semibold">{fmtMoney(o.FinalAmount)}</span>
                      {onEditOrder && (
                        <button type="button" className={tBtnSecondary} onClick={() => onEditOrder(o.Id)}>
                          Sửa
                        </button>
                      )}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        <p className="text-xs text-slate-600">{report.itemStats.length} món. Chi tiết món và danh sách đơn in kèm trong biên bản A4.</p>
      </div>
    </TouchModal>
  );
}
