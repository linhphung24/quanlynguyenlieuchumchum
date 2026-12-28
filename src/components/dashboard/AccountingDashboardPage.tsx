'use client';

import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { fmtDate, toLocalDateStr } from '@/lib/utils';
import { useApp } from '@/contexts/AppContext';
import CashVoucherModal from '@/components/vouchers/CashVoucherModal';
import { PeriodPicker, usePeriod } from '@/components/shared/period';
import { Icon, IconName, Kpi, KpiGrid, Spinner, btnIcon, btnPrimary, btnSecondary, cardCls, fmtMoney, toolbarCls } from '@/components/shared/ui';

interface DashboardData {
  period: { fromDate: string; toDate: string };
  cashFlow: {
    openingBalance: number;
    totalThu: number;
    totalChi: number;
    netCash: number;
    closingBalance: number;
    dailyData: { date: string; thu: number; chi: number; net: number }[];
  };
  debt: {
    totalPayable: number;
    totalPurchased: number;
    totalPaid: number;
    suppliersInDebtCount: number;
    topSuppliers: { id: number; name: string; phone: string; debt: number }[];
  };
  inventory: {
    totalStockValue: number;
    totalItems: number;
    lowStockCount: number;
    totalImportInPeriod: number;
    totalExportInPeriod: number;
  };
  recentActivities: {
    recentVouchers: {
      id: number;
      code: string;
      date: string;
      type: 'thu' | 'chi';
      partner: string;
      reason: string;
      amount: number;
    }[];
    pendingInvoicesCount: number;
    periodLock: {
      isLocked: boolean;
      lockedBy?: string;
      lockedAt?: string;
    };
  };
}

interface Bucket {
  key: string;
  short: string;
  full: string;
  thu: number;
  chi: number;
}

// Cặp màu đã kiểm tra phân biệt được với người mù màu
const THU = '#0f7a5c';
const CHI = '#c8773a';

const compact = (n: number) =>
  n >= 1e9 ? `${(n / 1e9).toLocaleString('vi-VN', { maximumFractionDigits: 1 })} tỷ` : n >= 1e6 ? `${(n / 1e6).toLocaleString('vi-VN', { maximumFractionDigits: 1 })} tr` : n >= 1e3 ? `${Math.round(n / 1e3)}k` : String(Math.round(n));

/** Kỳ ≤ 31 ngày gom theo ngày, dài hơn gom theo tháng. Không vẽ những ngày chưa tới. */
function toBuckets(daily: { date: string; thu: number; chi: number }[], from: string, to: string): { buckets: Bucket[]; byDay: boolean } {
  const parse = (d: string) => new Date(`${d}T00:00:00`);
  const today = toLocalDateStr(new Date());
  const last = daily.reduce((m, d) => (d.date > m ? d.date : m), today);
  const end = to < last ? to : last;
  const byDay = (parse(to).getTime() - parse(from).getTime()) / 864e5 < 31.5;
  const map = new Map<string, Bucket>();
  for (const d = parse(from); toLocalDateStr(d) <= end && map.size < 400; byDay ? d.setDate(d.getDate() + 1) : d.setMonth(d.getMonth() + 1, 1)) {
    const iso = toLocalDateStr(d);
    const key = byDay ? iso : iso.slice(0, 7);
    map.set(key, {
      key,
      short: byDay ? String(d.getDate()) : `T${d.getMonth() + 1}`,
      full: byDay ? fmtDate(iso) : `Tháng ${d.getMonth() + 1}/${d.getFullYear()}`,
      thu: 0,
      chi: 0,
    });
  }
  for (const d of daily) {
    const b = map.get(byDay ? d.date : d.date.slice(0, 7));
    if (b) {
      b.thu += Number(d.thu) || 0;
      b.chi += Number(d.chi) || 0;
    }
  }
  return { buckets: Array.from(map.values()), byDay };
}

export default function AccountingDashboardPage() {
  const { setActivePage, toast } = useApp();
  const period = usePeriod('this_month');
  const { from, to } = period;
  const [loading, setLoading] = useState(true);
  const [data, setData] = useState<DashboardData | null>(null);
  // Phiếu đang lập: `prefill` = điền sẵn NCC + số nợ khi bấm "Trả tiền"
  const [voucher, setVoucher] = useState<{ type: 'thu' | 'chi'; prefill?: any } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch(`/api/accounting-dashboard?fromDate=${from}&toDate=${to}`);
      const d = await res.json();
      if (!res.ok) throw new Error(d.error || 'Không tải được số liệu');
      setData(d);
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setLoading(false);
    }
  }, [from, to, toast]);

  useEffect(() => {
    load();
  }, [load]);

  const paySupplier = (s: { id: number; name: string; debt: number }) =>
    setVoucher({
      type: 'chi',
      prefill: {
        Id: 0,
        Type: 'chi',
        VoucherDate: toLocalDateStr(new Date()),
        Code: '',
        Partner: s.name,
        SupplierId: s.id,
        Receiver: s.name,
        Reason: `Chi thanh toán tiền hàng cho ${s.name}`,
        Amount: s.debt,
        PaymentMethod: 'Tiền mặt',
      },
    });

  const cash = data?.cashFlow;
  const lock = data?.recentActivities.periodLock;
  const pending = data?.recentActivities.pendingInvoicesCount || 0;
  const low = data?.inventory.lowStockCount || 0;
  const closing = cash?.closingBalance || 0;

  return (
    <div className="flex flex-col h-[calc(100vh-4rem)] bg-[#f4efe8] text-[#1a0f07] overflow-y-auto overflow-x-hidden custom-scrollbar">
      <div className={toolbarCls}>
        <div className="flex flex-wrap items-center gap-2">
          <button onClick={() => setVoucher({ type: 'thu' })} className={btnPrimary}>
            <Icon name="plus" /> Phiếu thu
          </button>
          <button onClick={() => setVoucher({ type: 'chi' })} className={btnPrimary}>
            <Icon name="minus" /> Phiếu chi
          </button>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <PeriodPicker period={period} />
          <button onClick={load} disabled={loading} title="Nạp lại" aria-label="Nạp lại" className={btnIcon}>
            <span className={loading ? 'animate-spin' : ''}>
              <Icon name="refresh" />
            </span>
          </button>
        </div>
      </div>

      {!data ? (
        <div className="py-20 text-[13px]">{loading ? <Spinner /> : <p className="text-center text-slate-600">Chưa có số liệu. Bấm nạp lại để thử lần nữa.</p>}</div>
      ) : (
        <>
          <KpiGrid cols={4}>
            <Kpi
              label="Tồn quỹ tiền mặt"
              value={`${fmtMoney(closing)} ₫`}
              hint={`Đến ${fmtDate(to)}`}
              variant={closing < 0 ? 'danger' : 'warn'}
              onClick={() => setActivePage('cash-report')}
            />
            <Kpi label="Thu trong kỳ" value={`${fmtMoney(cash!.totalThu)} ₫`} hint="Từ phiếu thu" variant={cash!.totalThu ? 'good' : 'plain'} />
            <Kpi label="Chi trong kỳ" value={`${fmtMoney(cash!.totalChi)} ₫`} hint="Từ phiếu chi" />
            <Kpi
              label="Còn nợ nhà cung cấp"
              value={`${fmtMoney(data.debt.totalPayable)} ₫`}
              hint={`${data.debt.suppliersInDebtCount} nhà cung cấp`}
              onClick={() => setActivePage('debts')}
            />
          </KpiGrid>

          <div className="grid grid-cols-1 xl:grid-cols-12 gap-3 px-4 md:px-5 pb-5 items-start">
            <div className="xl:col-span-7 space-y-3 min-w-0">
              <CashChart daily={cash!.dailyData} from={data.period.fromDate} to={data.period.toDate} onOpenBook={() => setActivePage('cash-report')} />

              <section className={cardCls}>
                <CardHead title="Phiếu thu chi mới nhất" action="Xem tất cả" onAction={() => setActivePage('vouchers')} />
                {data.recentActivities.recentVouchers.length === 0 ? (
                  <p className="px-5 pb-5 text-[13px] text-slate-600">Chưa có phiếu nào.</p>
                ) : (
                  <ul className="divide-y divide-slate-100 pb-1">
                    {data.recentActivities.recentVouchers.map((v) => (
                      <li key={v.id} className="px-5 py-2.5 flex items-start justify-between gap-4 text-[13px]">
                        <div className="min-w-0">
                          <p className="font-semibold truncate">{v.partner || 'Chưa ghi đối tượng'}</p>
                          <p className="text-xs text-slate-600 truncate">
                            {[v.code, v.date && fmtDate(v.date), v.reason].filter(Boolean).join(' · ')}
                          </p>
                        </div>
                        <span className={`shrink-0 font-semibold tabular-nums ${v.type === 'thu' ? 'text-emerald-700' : ''}`}>
                          {v.type === 'thu' ? '+' : '−'}
                          {fmtMoney(v.amount)} ₫
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </div>

            <div className="xl:col-span-5 space-y-3 min-w-0">
              <section className={cardCls}>
                <CardHead title="Cần xử lý" />
                <ul className="divide-y divide-slate-100 pb-1">
                  <TodoRow
                    icon="receipt"
                    title={pending ? `${pending} phiếu kho chờ duyệt` : 'Không có phiếu kho chờ duyệt'}
                    note={pending ? 'Duyệt xong mới ghi sổ kho và công nợ' : undefined}
                    urgent={pending > 0}
                    onClick={() => setActivePage('invoices')}
                  />
                  <TodoRow
                    icon="alert"
                    title={low ? `${low} mặt hàng hết hoặc dưới định mức` : 'Không có mặt hàng dưới định mức'}
                    urgent={low > 0}
                    onClick={() => setActivePage('report-min-stock')}
                  />
                  <TodoRow
                    icon={lock?.isLocked ? 'lock' : 'unlock'}
                    title={`Kỳ ${to.slice(5, 7)}/${to.slice(0, 4)} ${lock?.isLocked ? 'đã khoá sổ' : 'chưa khoá sổ'}`}
                    note={lock?.isLocked ? `Khoá bởi ${lock.lockedBy || 'kế toán'}` : 'Vẫn thêm, sửa chứng từ được'}
                    onClick={() => setActivePage('reports')}
                  />
                </ul>
              </section>

              <section className={cardCls}>
                <CardHead title="Nợ nhà cung cấp lớn nhất" action="Sổ công nợ" onAction={() => setActivePage('debts')} />
                {data.debt.topSuppliers.length === 0 ? (
                  <p className="px-5 pb-5 text-[13px] text-slate-600">Không còn nợ nhà cung cấp nào.</p>
                ) : (
                  <ul className="divide-y divide-slate-100 pb-1">
                    {data.debt.topSuppliers.map((s) => (
                      <li key={s.id} className="px-5 py-2 flex items-center gap-3 text-[13px]">
                        <span className="flex-1 min-w-0">
                          <span className="block truncate font-semibold">{s.name}</span>
                          <span className="block text-xs text-slate-600 tabular-nums">{fmtMoney(s.debt)} ₫</span>
                        </span>
                        <button className={`${btnSecondary} shrink-0`} onClick={() => paySupplier(s)}>
                          Trả tiền
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              <section className={cardCls}>
                <CardHead title="Kho nguyên liệu" action="Tồn theo nhóm" onAction={() => setActivePage('report-stock-group')} />
                <dl className="px-5 pb-4 text-[13px] space-y-2">
                  <Line label={`Giá trị tồn theo lô, ${data.inventory.totalItems} mặt hàng`} value={data.inventory.totalStockValue} strong />
                  <Line label="Nhập trong kỳ" value={data.inventory.totalImportInPeriod} />
                  <Line label="Xuất trong kỳ" value={data.inventory.totalExportInPeriod} />
                </dl>
                <button onClick={() => setActivePage('report-stock-reconcile')} className="px-5 pb-4 text-[13px] font-semibold underline underline-offset-2">
                  Đối chiếu tồn kho
                </button>
              </section>
            </div>
          </div>
        </>
      )}

      {voucher && <CashVoucherModal isOpen onClose={() => setVoucher(null)} onSaved={load} initialType={voucher.type} editingVoucher={voucher.prefill || null} />}
    </div>
  );
}

function CardHead({ title, action, onAction }: { title: string; action?: string; onAction?: () => void }) {
  return (
    <div className="px-5 pt-4 pb-2 flex items-baseline justify-between gap-3">
      <h2 className="text-[15px] font-extrabold">{title}</h2>
      {action && (
        <button onClick={onAction} className="text-[13px] font-semibold text-[#5b4a3b] hover:text-[#1a0f07] underline underline-offset-2">
          {action}
        </button>
      )}
    </div>
  );
}

function Line({ label, value, strong }: { label: string; value: number; strong?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-4">
      <dt className="text-slate-600">{label}</dt>
      <dd className={`tabular-nums whitespace-nowrap ${strong ? 'text-[15px] font-extrabold' : 'font-semibold'}`}>{fmtMoney(value)} ₫</dd>
    </div>
  );
}

function TodoRow({ icon, title, note, urgent, onClick }: { icon: IconName; title: string; note?: string; urgent?: boolean; onClick: () => void }) {
  return (
    <li>
      <button onClick={onClick} className="w-full px-5 py-2.5 flex items-center gap-3 text-left hover:bg-[#f7f2ec]">
        <span className={`h-9 w-9 shrink-0 rounded-lg flex items-center justify-center ${urgent ? 'bg-[#ffe7c7] text-[#6b3a10]' : 'bg-[#f4efe8] text-[#5b4a3b]'}`}>
          <Icon name={icon} size={16} />
        </span>
        <span className="flex-1 min-w-0">
          <span className={`block text-[13px] ${urgent ? 'font-bold' : 'font-semibold'}`}>{title}</span>
          {note && <span className="block text-xs text-slate-600">{note}</span>}
        </span>
        <span className="text-[#7a6656]">
          <Icon name="chevronRight" />
        </span>
      </button>
    </li>
  );
}

/** Cột đôi thu / chi theo ngày hoặc theo tháng, rê chuột / chạm / Tab vào cột để xem số. */
function CashChart({ daily, from, to, onOpenBook }: { daily: { date: string; thu: number; chi: number }[]; from: string; to: string; onOpenBook: () => void }) {
  const { buckets, byDay } = useMemo(() => toBuckets(daily, from, to), [daily, from, to]);
  const [active, setActive] = useState<string | null>(null);
  const raw = Math.max(...buckets.map((b) => Math.max(b.thu, b.chi)), 0);
  const pow = Math.pow(10, Math.floor(Math.log10(raw || 1)));
  const max = [1, 2, 2.5, 5, 10].map((k) => k * pow).find((v) => v >= raw) || raw;
  const hit = buckets.find((b) => b.key === active);
  const labelEvery = buckets.length > 16 ? 5 : 1;

  return (
    <section className={cardCls}>
      <CardHead title={byDay ? 'Thu chi theo ngày' : 'Thu chi theo tháng'} action="Sổ quỹ" onAction={onOpenBook} />
      {raw === 0 ? (
        <p className="px-5 pb-5 text-[13px] text-slate-600">Chưa có phiếu thu chi trong kỳ này.</p>
      ) : (
        <div className="px-5 pb-4">
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px] min-h-[2.75rem] sm:min-h-[1.5rem]" aria-live="polite">
            {(
              [
                ['Thu', THU, hit?.thu],
                ['Chi', CHI, hit?.chi],
              ] as const
            ).map(([name, color, val]) => (
              <span key={name} className="flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-sm" style={{ background: color }} />
                {name}
                {hit && <b className="tabular-nums">{fmtMoney(val || 0)} ₫</b>}
              </span>
            ))}
            <span className="text-slate-600">{hit ? hit.full : 'Chạm vào cột để xem số'}</span>
          </div>
          <div className="mt-2 flex gap-2">
            <div className="h-44 w-12 shrink-0 flex flex-col justify-between text-right text-xs text-slate-600 tabular-nums -my-2" aria-hidden>
              <span>{compact(max)}</span>
              <span>{compact(max / 2)}</span>
              <span>0</span>
            </div>
            <div className="flex-1 min-w-0">
              <div className="relative h-40 flex" onMouseLeave={() => setActive(null)}>
                {[0, 50, 100].map((t) => (
                  <span key={t} className="absolute inset-x-0 border-t border-[#efe6db]" style={{ top: `${t}%` }} aria-hidden />
                ))}
                {buckets.map((b) => (
                  <button
                    key={b.key}
                    onMouseEnter={() => setActive(b.key)}
                    onFocus={() => setActive(b.key)}
                    onClick={() => setActive(b.key)}
                    aria-label={`${b.full}: thu ${fmtMoney(b.thu)} đồng, chi ${fmtMoney(b.chi)} đồng`}
                    className={`relative flex-1 min-w-0 h-full flex items-end justify-center gap-[2px] px-px ${active === b.key ? 'bg-[#f4efe8]' : ''}`}
                  >
                    {([b.thu, b.chi] as const).map((v, i) => (
                      <span
                        key={i}
                        className="block w-1/2 max-w-[14px] rounded-t-[4px]"
                        style={{ height: v ? `max(2px, ${(v / max) * 100}%)` : 0, background: i ? CHI : THU }}
                      />
                    ))}
                  </button>
                ))}
              </div>
              <div className="flex mt-1.5 text-xs text-slate-600 tabular-nums" aria-hidden>
                {buckets.map((b, i) => (
                  <span key={b.key} className="flex-1 min-w-0 text-center whitespace-nowrap overflow-visible">
                    {i % labelEvery === 0 ? b.short : ''}
                  </span>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
