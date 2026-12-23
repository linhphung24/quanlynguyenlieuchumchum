'use client';

import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { CashVoucher, CashVoucherDetail, CompanyInfo } from '@/types';
import { useApp } from '@/contexts/AppContext';
import { getAccountName } from '@/lib/accounts';
import { fmtDate } from '@/lib/utils';
import CashVoucherModal from './CashVoucherModal';
import VoucherPrintModal from './VoucherPrintModal';
import SupplierPicker from '@/components/shared/SupplierPicker';
import { FilterMenu, ToolMenu } from '@/components/shared/controls';
import { PeriodPicker, usePeriod } from '@/components/shared/period';
import {
  Icon,
  Kpi,
  KpiGrid,
  SearchInput,
  Spinner,
  btnIcon,
  btnPrimary,
  btnSecondary,
  fmtMoney,
  inputCls,
  labelCls,
  pageCls,
  selectedRowCls,
  tdCls,
  tfootCls,
  thCls,
  theadCls,
  toolbarCls,
} from '@/components/shared/ui';

export default function CashVouchersPage() {
  const { toast, setActivePage } = useApp();
  const period = usePeriod('this_month');
  const { from, to } = period;

  const [vouchers, setVouchers] = useState<CashVoucher[]>([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<CashVoucher | null>(null);
  const [details, setDetails] = useState<CashVoucherDetail[]>([]);
  // Id phiếu của `details`: tránh hiện / in định khoản của phiếu vừa chọn trước đó
  const [detailsOf, setDetailsOf] = useState<number | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false); // điện thoại: mở phiếu toàn màn
  const [companyInfo, setCompanyInfo] = useState<CompanyInfo | null>(null);

  const [filterType, setFilterType] = useState('');
  const [keyword, setKeyword] = useState('');
  const [supplierFilter, setSupplierFilter] = useState<number | null>(null);

  const [modal, setModal] = useState<{ type: 'thu' | 'chi'; voucher: CashVoucher | null } | null>(null);
  const [printOpen, setPrintOpen] = useState(false);

  const loadVouchers = useCallback(async () => {
    setLoading(true);
    try {
      const params = new URLSearchParams({ fromDate: from, toDate: to });
      if (keyword) params.set('keyword', keyword);
      if (supplierFilter) params.set('supplierId', String(supplierFilter));
      if (filterType) params.set('type', filterType);
      const res = await fetch(`/api/cash-vouchers?${params}`);
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Không tải được phiếu thu chi');
      const list: CashVoucher[] = data.vouchers || [];
      setVouchers(list);
      setSelected((cur) => list.find((v) => v.Id === cur?.Id) || list[0] || null);
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setLoading(false);
    }
  }, [from, to, keyword, supplierFilter, filterType, toast]);

  useEffect(() => {
    loadVouchers();
  }, [loadVouchers]);

  useEffect(() => {
    if (!selected) return;
    let alive = true;
    fetch(`/api/cash-vouchers/${selected.Id}`)
      .then((res) => res.json())
      .then((data) => {
        if (!alive) return;
        setDetails(data.details || []);
        setDetailsOf(selected.Id);
      })
      .catch((err) => console.error(err));
    return () => {
      alive = false;
    };
  }, [selected]);

  useEffect(() => {
    fetch('/api/company-info')
      .then((res) => res.json())
      .then((d) => setCompanyInfo(d.info || null))
      .catch((err) => console.error(err));
  }, []);

  const totals = useMemo(() => {
    let thu = 0;
    let chi = 0;
    for (const v of vouchers) {
      if (v.Type === 'thu') thu += v.Amount;
      else chi += v.Amount;
    }
    return { thu, chi, net: thu - chi };
  }, [vouchers]);

  const handleDelete = async () => {
    if (!selected || !confirm(`Xoá phiếu ${selected.Code}? Sổ quỹ và công nợ sẽ tính lại.`)) return;
    try {
      const res = await fetch(`/api/cash-vouchers/${selected.Id}`, { method: 'DELETE' });
      if (!res.ok) {
        const d = await res.json();
        throw new Error(d.error || 'Không xoá được phiếu');
      }
      toast(`Đã xoá phiếu ${selected.Code}`, 'success');
      setSheetOpen(false);
      loadVouchers();
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };

  const openEdit = (v: CashVoucher) => setModal({ type: v.Type, voucher: v });
  const detailsReady = !!selected && detailsOf === selected.Id;
  const lines = detailsReady ? details : [];

  return (
    <div className={`${pageCls} print:h-auto print:overflow-visible print:bg-white print:p-0 print:m-0 print:block`}>
      <div className="print:hidden no-print flex flex-col flex-none md:flex-1 md:min-h-0">
        <div className={toolbarCls}>
          <div className="flex flex-wrap items-center gap-2">
            <button onClick={() => setModal({ type: 'thu', voucher: null })} className={btnPrimary}>
              <Icon name="plus" /> Phiếu thu
            </button>
            <button onClick={() => setModal({ type: 'chi', voucher: null })} className={btnPrimary}>
              <Icon name="minus" /> Phiếu chi
            </button>
            <button onClick={() => setActivePage('cash-report')} className={btnSecondary}>
              <Icon name="book" /> Sổ quỹ
            </button>
            <button onClick={loadVouchers} title="Nạp lại" aria-label="Nạp lại" className={btnIcon}>
              <Icon name="refresh" />
            </button>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <PeriodPicker period={period} />
            <select value={filterType} onChange={(e) => setFilterType(e.target.value)} className={inputCls} aria-label="Loại phiếu">
              <option value="">Thu và chi</option>
              <option value="thu">Chỉ phiếu thu</option>
              <option value="chi">Chỉ phiếu chi</option>
            </select>
            <FilterMenu count={supplierFilter ? 1 : 0} onClear={() => setSupplierFilter(null)}>
              <div>
                <label className={labelCls}>Nhà cung cấp</label>
                <SupplierPicker value={supplierFilter} onChange={(id) => setSupplierFilter(id)} className="w-full" />
              </div>
            </FilterMenu>
            <SearchInput value={keyword} onChange={setKeyword} placeholder="Số phiếu, đối tượng, lý do" className="w-52" />
          </div>
        </div>

        <KpiGrid cols={3}>
          <Kpi label="Tổng thu" value={`${fmtMoney(totals.thu)} ₫`} hint={period.label} variant={totals.thu ? 'good' : 'plain'} />
          <Kpi label="Tổng chi" value={`${fmtMoney(totals.chi)} ₫`} hint={period.label} />
          <Kpi label="Thu trừ chi" value={`${fmtMoney(totals.net)} ₫`} hint="Chưa cộng tồn quỹ đầu kỳ" />
        </KpiGrid>

        <div className="flex-none md:flex-1 flex flex-col md:min-h-0">
          <div className="flex-none md:flex-[60] md:min-h-0 md:overflow-y-auto custom-scrollbar bg-white">
            <table className="w-full text-left text-[13px] border-collapse">
              <thead className={theadCls}>
                <tr>
                  <th className={`${thCls} md:pl-5 w-28 hidden md:table-cell`}>Ngày</th>
                  <th className={`${thCls} md:w-28`}>Số phiếu</th>
                  <th className={`${thCls} hidden md:table-cell`}>Đối tượng</th>
                  <th className={`${thCls} hidden lg:table-cell`}>Lý do</th>
                  <th className={`${thCls} w-32 text-right hidden md:table-cell`}>Thu</th>
                  <th className={`${thCls} w-32 text-right hidden md:table-cell`}>Chi</th>
                  <th className={`${thCls} w-36 text-right md:hidden`}>Số tiền</th>
                  <th className={`${thCls} w-32 hidden xl:table-cell`}>Hình thức</th>
                  <th className={`${thCls} w-36 hidden xl:table-cell`}>Người lập</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {vouchers.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="p-8 text-center text-slate-500">
                      {loading ? <Spinner /> : 'Không có phiếu nào khớp bộ lọc.'}
                    </td>
                  </tr>
                ) : (
                  vouchers.map((v) => {
                    const isSelected = selected?.Id === v.Id;
                    const isThu = v.Type === 'thu';
                    const person = v.Receiver && v.Receiver !== v.Partner ? v.Receiver : '';
                    return (
                      <tr
                        key={v.Id}
                        onClick={() => {
                          setSelected(v);
                          setSheetOpen(true);
                        }}
                        onDoubleClick={() => openEdit(v)}
                        aria-selected={isSelected}
                        className={`cursor-pointer align-top ${isSelected ? selectedRowCls : 'hover:bg-slate-50'}`}
                      >
                        <td className={`${tdCls} md:pl-5 hidden md:table-cell text-slate-600 tabular-nums`}>{v.VoucherDate ? fmtDate(v.VoucherDate) : ''}</td>
                        <td className={tdCls}>
                          <span className="font-semibold tabular-nums whitespace-nowrap">{v.Code}</span>
                          <span className="block md:hidden text-xs text-slate-500 mt-0.5">
                            {v.VoucherDate ? fmtDate(v.VoucherDate) : ''} · {v.Partner || 'Chưa ghi đối tượng'}
                          </span>
                          {v.Reason && <span className="block md:hidden text-xs text-slate-600 mt-0.5">{v.Reason}</span>}
                        </td>
                        <td className={`${tdCls} hidden md:table-cell max-w-[18rem]`}>
                          <span className="block truncate font-medium">{v.Partner || <span className="font-normal text-slate-500">Chưa ghi</span>}</span>
                          {person && (
                            <span className="block text-xs text-slate-500 truncate">
                              {isThu ? 'Người nộp' : 'Người nhận'}: {person}
                            </span>
                          )}
                          {v.Reason && <span className="block lg:hidden text-xs text-slate-600 truncate">{v.Reason}</span>}
                        </td>
                        <td className={`${tdCls} hidden lg:table-cell max-w-[22rem] truncate text-slate-600`}>{v.Reason}</td>
                        <td className={`${tdCls} hidden md:table-cell text-right tabular-nums font-semibold text-emerald-700`}>{isThu ? fmtMoney(v.Amount) : ''}</td>
                        <td className={`${tdCls} hidden md:table-cell text-right tabular-nums font-semibold`}>{isThu ? '' : fmtMoney(v.Amount)}</td>
                        <td className={`${tdCls} md:hidden text-right tabular-nums font-semibold whitespace-nowrap ${isThu ? 'text-emerald-700' : ''}`}>
                          {isThu ? '+' : '−'}
                          {fmtMoney(v.Amount)}
                        </td>
                        <td className={`${tdCls} hidden xl:table-cell text-slate-600`}>{v.PaymentMethod}</td>
                        <td className={`${tdCls} hidden xl:table-cell max-w-[9rem] truncate text-slate-600`}>{v.CreatedBy}</td>
                      </tr>
                    );
                  })
                )}
              </tbody>
              {vouchers.length > 0 && (
                <tfoot className={tfootCls}>
                  <tr className="font-semibold">
                    <td className={`${tdCls} md:hidden`}>{vouchers.length} phiếu</td>
                    <td className={`${tdCls} md:hidden text-right tabular-nums whitespace-nowrap`}>{fmtMoney(totals.net)}</td>
                    <td colSpan={3} className={`${tdCls} md:pl-5 hidden md:table-cell`}>
                      {vouchers.length} phiếu
                    </td>
                    <td className="hidden lg:table-cell" />
                    <td className={`${tdCls} hidden md:table-cell text-right tabular-nums text-emerald-700`}>{fmtMoney(totals.thu)}</td>
                    <td className={`${tdCls} hidden md:table-cell text-right tabular-nums`}>{fmtMoney(totals.chi)}</td>
                    <td colSpan={2} className="hidden xl:table-cell" />
                  </tr>
                </tfoot>
              )}
            </table>
          </div>

          {/* Phiếu đang chọn: nửa dưới trên máy tính, toàn màn trên điện thoại */}
          <section
            aria-label="Phiếu đang chọn"
            className={`${sheetOpen && selected ? 'flex fixed inset-0 z-40' : 'hidden'} md:static md:z-auto md:flex md:flex-[40] flex-col min-h-0 bg-white md:border-t-2 md:border-[#1a0f07]`}
          >
            {!selected ? (
              <p className="m-auto p-6 text-[13px] text-slate-500">Chọn một phiếu ở trên để xem định khoản.</p>
            ) : (
              <>
                <div className="relative z-20 shrink-0 flex flex-wrap items-center justify-between gap-x-4 gap-y-2 px-4 md:px-5 py-2.5 border-b border-[#efe6db]">
                  <div className="min-w-0 flex items-start gap-2">
                    <button className={`${btnIcon} md:hidden`} onClick={() => setSheetOpen(false)} title="Về danh sách" aria-label="Về danh sách">
                      <span className="rotate-180">
                        <Icon name="chevronRight" />
                      </span>
                    </button>
                    <div className="min-w-0">
                      <h2 className="text-[15px] font-extrabold tabular-nums">
                        {selected.Code} · {fmtMoney(selected.Amount)} ₫
                      </h2>
                      <p className="text-xs text-slate-600 mt-0.5">
                        {[
                          selected.Type === 'thu' ? 'Phiếu thu' : 'Phiếu chi',
                          selected.Partner,
                          selected.VoucherDate && fmtDate(selected.VoucherDate),
                          selected.PaymentMethod,
                          selected.CreatedBy && `lập bởi ${selected.CreatedBy}`,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button onClick={() => openEdit(selected)} className={btnSecondary}>
                      <Icon name="edit" /> Sửa
                    </button>
                    <button disabled={!detailsReady} onClick={() => setPrintOpen(true)} className={btnSecondary}>
                      <Icon name="print" /> In
                    </button>
                    <ToolMenu label="Khác" items={[{ icon: 'trash', label: 'Xoá phiếu', hint: 'Xoá hẳn, sổ quỹ và công nợ tính lại', onClick: handleDelete }]} />
                  </div>
                </div>

                <div className="flex-1 min-h-0 overflow-auto custom-scrollbar">
                  <table className="w-full text-left text-[13px] border-collapse">
                    <thead className="sticky top-0 z-10 bg-white text-[#5b4a3b] text-xs border-b border-[#ddd0c1]">
                      <tr>
                        <th className="px-3 md:px-5 py-2 font-semibold">Diễn giải</th>
                        <th className="px-3 py-2 w-60 font-semibold hidden md:table-cell">TK Nợ</th>
                        <th className="px-3 py-2 w-60 font-semibold hidden md:table-cell">TK Có</th>
                        <th className="px-3 md:px-5 py-2 w-36 text-right font-semibold">Số tiền</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {lines.length === 0 ? (
                        <tr>
                          <td colSpan={4} className="p-6 text-center text-slate-500">
                            {detailsReady ? 'Phiếu không có dòng định khoản.' : <Spinner />}
                          </td>
                        </tr>
                      ) : (
                        lines.map((d, i) => (
                          <tr key={i} className="align-top">
                            <td className="px-3 md:px-5 py-2">
                              {d.Description}
                              <span className="block md:hidden text-xs text-slate-500 mt-0.5">
                                Nợ {d.DebitAccount || '?'} / Có {d.CreditAccount || '?'}
                              </span>
                            </td>
                            <td className="px-3 py-2 hidden md:table-cell">
                              <AccountCell code={d.DebitAccount} />
                            </td>
                            <td className="px-3 py-2 hidden md:table-cell">
                              <AccountCell code={d.CreditAccount} />
                            </td>
                            <td className="px-3 md:px-5 py-2 text-right tabular-nums font-semibold">{fmtMoney(Number(d.Amount))}</td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                  {selected.Reason && <p className="px-3 md:px-5 py-2.5 text-[13px] text-slate-600">Lý do: {selected.Reason}</p>}
                </div>
              </>
            )}
          </section>
        </div>
      </div>

      {modal && (
        <CashVoucherModal isOpen onClose={() => setModal(null)} onSaved={loadVouchers} initialType={modal.type} editingVoucher={modal.voucher} />
      )}
      {printOpen && selected && (
        <VoucherPrintModal isOpen onClose={() => setPrintOpen(false)} voucher={selected} details={lines} companyInfo={companyInfo} />
      )}
    </div>
  );
}

function AccountCell({ code }: { code?: string }) {
  if (!code) return <span className="text-slate-500">Chưa ghi</span>;
  const name = getAccountName(code);
  return (
    <span className="text-slate-600">
      <span className="font-semibold text-[#1a0f07]">{code}</span>
      {name && ` ${name}`}
    </span>
  );
}
