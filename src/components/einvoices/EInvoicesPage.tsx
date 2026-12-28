'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useApp } from '@/contexts/AppContext';
import {
  btnIcon,
  btnPrimary,
  btnSecondary,
  fieldCls,
  fmtMoney,
  Icon,
  Kpi,
  KpiGrid,
  labelCls,
  Modal,
  pageCls,
  rowIconBtn,
  SearchInput,
  selectedRowCls,
  Spinner,
  tableWrapCls,
  tdCls,
  tfootCls,
  thCls,
  theadCls,
  toolbarCls,
} from '@/components/shared/ui';
import { fmtDate, toLocalDateStr } from '@/lib/utils';
import { buildInvoiceData } from '@/lib/einvoice/build';
import { EInvoice, einvoiceApi, invNumber, openInvoicePdf, SOURCE_LABEL, StatusBadge } from './common';
import { PreviewTable, ReplaceInvoiceModal } from './IssueEInvoiceModal';
import ManualInvoiceModal from './ManualInvoiceModal';
import EInvoiceSettingsModal from './EInvoiceSettingsModal';
import { PeriodPicker, usePeriod } from '@/components/shared/period';
import { FilterMenu } from '@/components/shared/controls';

const fmtDateTime = (s: string | null) => (s ? new Date(s).toLocaleString('vi-VN', { hour12: false, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '');

function DetailModal({ inv, onClose, onAction }: { inv: EInvoice; onClose: () => void; onAction: (a: 'view' | 'retry' | 'replace') => void }) {
  const { hasPermission } = useApp();
  const canCreate = hasPermission('Menu_EInvoices', 'create');
  const preview = useMemo(() => {
    try {
      const s = JSON.parse(inv.Lines || '{}');
      return buildInvoiceData(s.lines || [], Number(s.total ?? inv.TotalAmount), Number(inv.VatRate));
    } catch {
      return null;
    }
  }, [inv]);
  const row = (label: string, value: React.ReactNode) =>
    value ? (
      <div className="flex gap-3">
        <span className="w-28 sm:w-32 shrink-0 text-slate-600">{label}</span>
        <span className="min-w-0 break-words">{value}</span>
      </div>
    ) : null;

  return (
    <Modal
      title={`Hóa đơn ${invNumber(inv)}`}
      subtitle={`${SOURCE_LABEL[inv.SourceType]}${inv.SourceCode ? ` · ${inv.SourceCode}` : ''}`}
      onClose={onClose}
      width="max-w-2xl"
      footer={
        <>
          <button className={btnSecondary} onClick={onClose}>
            Đóng
          </button>
          {inv.TransactionID && (
            <button className={btnSecondary} onClick={() => onAction('view')}>
              <Icon name="eye" /> Xem hóa đơn
            </button>
          )}
          {canCreate && inv.Status === 'error' && (
            <button className={btnPrimary} onClick={() => onAction('retry')}>
              <Icon name="refresh" /> Phát hành lại
            </button>
          )}
          {canCreate && inv.Status === 'published' && !inv.ReplacedById && (
            <button className={btnPrimary} onClick={() => onAction('replace')}>
              <Icon name="refresh" /> Xuất thay thế
            </button>
          )}
        </>
      }
    >
      <div className="p-5 space-y-4 text-[13px]">
        <div className="space-y-1.5">
          {row('Trạng thái', <StatusBadge inv={inv} />)}
          {inv.Status === 'error' && row('Lỗi', <span className="text-rose-700">{`${inv.ErrorMessage || ''}${inv.ErrorCode ? ` (${inv.ErrorCode})` : ''}`}</span>)}
          {row('Ngày hóa đơn', inv.InvDate ? fmtDate(String(inv.InvDate).slice(0, 10)) : '')}
          {row('Mã tra cứu', inv.TransactionID)}
          {row('Đơn vị mua', inv.BuyerLegalName)}
          {row('Mã số thuế', inv.BuyerTaxCode)}
          {row('Địa chỉ', inv.BuyerAddress)}
          {row('Người mua', inv.BuyerFullName)}
          {row('Điện thoại', inv.BuyerPhone)}
          {row('Email', inv.BuyerEmail)}
          {inv.ReplacesId && row('Thay thế cho', `Hóa đơn #${inv.ReplacesId}${inv.ReplaceNote ? `, ${inv.ReplaceNote}` : ''}`)}
          {inv.ReplacedById && row('Bị thay thế bởi', `Hóa đơn #${inv.ReplacedById}`)}
          {row('Người lập', `${inv.CreatedBy} · ${fmtDateTime(inv.CreatedAt)}`)}
          {inv.IsSandbox && row('Môi trường', <span className="text-[#a35f2c]">Bản thử của MISA, không gửi cơ quan thuế</span>)}
        </div>
        {preview && <PreviewTable preview={preview} vatRate={Number(inv.VatRate)} />}
      </div>
    </Modal>
  );
}

export default function EInvoicesPage() {
  const { toast, hasPermission } = useApp();
  const canCreate = hasPermission('Menu_EInvoices', 'create');
  const period = usePeriod('this_month');
  const { from, to } = period;
  const [status, setStatus] = useState('all');
  const [source, setSource] = useState('all');
  const [search, setSearch] = useState('');
  const [rows, setRows] = useState<EInvoice[]>([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<EInvoice | null>(null);
  const [replacing, setReplacing] = useState<EInvoice | null>(null);
  const [manual, setManual] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settings, setSettings] = useState<{ enabled: boolean; vatRate: number; invSeries: string } | null>(null);

  const loadSettings = useCallback(() => {
    einvoiceApi('/api/einvoices/settings')
      .then((d) => setSettings(d.settings))
      .catch(() => {});
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const qs = new URLSearchParams({ from, to, status, sourceType: source, search: search.trim() });
      const d = await einvoiceApi<{ invoices: EInvoice[] }>(`/api/einvoices?${qs}`);
      setRows(d.invoices);
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setLoading(false);
    }
  }, [from, to, status, source, search, toast]);

  useEffect(() => {
    loadSettings();
  }, [loadSettings]);

  useEffect(() => {
    const t = setTimeout(load, search ? 300 : 0);
    return () => clearTimeout(t);
  }, [load, search]);

  // Có hóa đơn đang chờ/đang phát hành → tự tải lại sau 5 giây
  useEffect(() => {
    if (!rows.some((r) => r.Status === 'pending' || r.Status === 'publishing')) return;
    const t = setTimeout(load, 5000);
    return () => clearTimeout(t);
  }, [rows, load]);

  const stats = useMemo(() => {
    const pub = rows.filter((r) => r.Status === 'published');
    return {
      count: pub.length,
      total: pub.reduce((s, r) => s + Number(r.TotalAmount), 0),
      vat: pub.reduce((s, r) => s + Number(r.VatAmount), 0),
      net: pub.reduce((s, r) => s + Number(r.AmountWithoutVat), 0),
      errors: rows.filter((r) => r.Status === 'error').length,
    };
  }, [rows]);

  const act = async (inv: EInvoice, a: 'view' | 'retry' | 'replace') => {
    try {
      if (a === 'view') return await openInvoicePdf(inv.Id);
      if (a === 'replace') {
        setSelected(null);
        return setReplacing(inv);
      }
      const r = await einvoiceApi<{ invoice: EInvoice }>(`/api/einvoices/${inv.Id}`, { method: 'POST', body: { action: 'retry' } });
      if (r.invoice?.Status === 'published') toast(`Đã phát hành hóa đơn số ${r.invoice.InvNo}`, 'success');
      else toast(`Vẫn lỗi: ${r.invoice?.ErrorMessage || r.invoice?.Status}`, 'error');
      setSelected(r.invoice);
      load();
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };

  return (
    <div className={pageCls}>
      <div className={toolbarCls}>
        <div className="flex flex-wrap items-center gap-2">
          {canCreate && (
            <button className={btnPrimary} onClick={() => setManual(true)} disabled={!settings?.enabled}>
              <Icon name="plus" /> Lập hóa đơn
            </button>
          )}
          <button className={btnSecondary} onClick={() => setSettingsOpen(true)}>
            <Icon name="settings" /> Cấu hình
          </button>
          <button className={btnIcon} onClick={load} title="Nạp lại" aria-label="Nạp lại">
            <Icon name="refresh" />
          </button>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <PeriodPicker period={period} />
          <FilterMenu
            count={(source !== 'all' ? 1 : 0) + (status !== 'all' ? 1 : 0)}
            onClear={() => {
              setSource('all');
              setStatus('all');
            }}
          >
            <div>
              <label className={labelCls}>Nguồn</label>
              <select className={fieldCls} value={source} onChange={(e) => setSource(e.target.value)}>
                <option value="all">Tất cả</option>
                <option value="pos">Bán tại quầy</option>
                <option value="chat">Đơn chat</option>
                <option value="manual">Lập tay</option>
              </select>
            </div>
            <div>
              <label className={labelCls}>Trạng thái</label>
              <select className={fieldCls} value={status} onChange={(e) => setStatus(e.target.value)}>
                <option value="all">Tất cả</option>
                <option value="published">Đã phát hành</option>
                <option value="error">Lỗi</option>
                <option value="pending">Chờ phát hành</option>
                <option value="replaced">Đã bị thay thế</option>
              </select>
            </div>
          </FilterMenu>
          <SearchInput value={search} onChange={setSearch} placeholder="Số hóa đơn, mã đơn, MST" className="w-56" />
        </div>
      </div>

      {settings && !settings.enabled && (
        <div className="mx-4 md:mx-5 mb-3 px-4 py-2.5 rounded-xl bg-[#ffe7c7] text-[#6b3a10] text-[13px]">
          Hóa đơn điện tử đang tắt, bán tại quầy chưa tự xuất hóa đơn. Bấm Cấu hình để chọn ký hiệu và bật.
        </div>
      )}

      <KpiGrid cols={4}>
        <Kpi label="Tổng tiền hóa đơn" value={`${fmtMoney(stats.total)} ₫`} hint={`${stats.count} hóa đơn đã phát hành`} />
        <Kpi label="Chưa thuế" value={`${fmtMoney(stats.net)} ₫`} hint={period.label} />
        <Kpi label="Thuế GTGT" value={`${fmtMoney(stats.vat)} ₫`} hint={period.label} />
        <Kpi
          label="Hóa đơn lỗi"
          value={stats.errors}
          hint={status === 'error' ? 'Đang lọc, bấm để bỏ lọc' : 'Bấm để xem'}
          variant={stats.errors ? 'danger' : 'plain'}
          active={status === 'error'}
          onClick={() => setStatus(status === 'error' ? 'all' : 'error')}
        />
      </KpiGrid>

      <div className={tableWrapCls}>
        <table className="w-full text-[13px] text-left">
          <thead className={theadCls}>
            <tr>
              <th className={`${thCls} w-28 hidden md:table-cell`}>Ngày</th>
              <th className={`${thCls} md:w-48`}>Số hóa đơn</th>
              <th className={`${thCls} hidden md:table-cell`}>Người mua</th>
              <th className={`${thCls} w-32 text-right hidden xl:table-cell`}>Chưa thuế</th>
              <th className={`${thCls} w-28 text-right hidden xl:table-cell`}>Thuế GTGT</th>
              <th className={`${thCls} w-32 text-right`}>Tổng tiền</th>
              <th className={`${thCls} w-36 hidden md:table-cell`}>Trạng thái</th>
              <th className={`${thCls} w-20 hidden md:table-cell`}>
                <span className="sr-only">Thao tác</span>
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {!rows.length ? (
              <tr>
                <td colSpan={8} className="py-12 text-center text-slate-600">
                  {loading ? <Spinner /> : 'Không có hóa đơn nào khớp bộ lọc.'}
                </td>
              </tr>
            ) : (
              rows.map((r) => {
                const day = r.InvDate ? fmtDate(String(r.InvDate).slice(0, 10)) : fmtDate(toLocalDateStr(new Date(r.CreatedAt)));
                const who = r.BuyerLegalName || r.BuyerFullName || 'Khách lẻ';
                return (
                  <tr
                    key={r.Id}
                    className={`cursor-pointer align-top hover:bg-slate-50 ${selected?.Id === r.Id ? selectedRowCls : ''} ${r.Status === 'replaced' ? 'text-slate-500' : ''}`}
                    onClick={() => setSelected(r)}
                  >
                    <td className={`${tdCls} hidden md:table-cell tabular-nums`}>
                      {day}
                      <span className="block text-xs text-slate-600">{fmtDateTime(r.CreatedAt).split(' ')[0]}</span>
                    </td>
                    <td className={tdCls}>
                      <span className="font-semibold tabular-nums">{r.InvNo ? invNumber(r) : 'Chưa có số'}</span>
                      <span className="block text-xs text-slate-600">
                        {SOURCE_LABEL[r.SourceType]}
                        {r.SourceCode ? ` · ${r.SourceCode}` : ''}
                      </span>
                      {r.ReplacesId ? <span className="block text-xs text-slate-600">Thay thế hóa đơn #{r.ReplacesId}</span> : null}
                      <span className="block md:hidden text-xs text-slate-600">
                        {day} · {who}
                      </span>
                    </td>
                    <td className={`${tdCls} hidden md:table-cell max-w-[20rem]`}>
                      <span className="block truncate">{who}</span>
                      {r.BuyerTaxCode && <span className="block text-xs text-slate-600">MST {r.BuyerTaxCode}</span>}
                    </td>
                    <td className={`${tdCls} hidden xl:table-cell text-right tabular-nums`}>{fmtMoney(r.AmountWithoutVat)}</td>
                    <td className={`${tdCls} hidden xl:table-cell text-right tabular-nums`}>{fmtMoney(r.VatAmount)}</td>
                    <td className={`${tdCls} text-right tabular-nums font-semibold`}>
                      {fmtMoney(r.TotalAmount)}
                      <span className="block md:hidden mt-1">
                        <StatusBadge inv={r} />
                      </span>
                    </td>
                    <td className={`${tdCls} hidden md:table-cell`}>
                      <StatusBadge inv={r} />
                      {r.IsSandbox && <span className="block text-xs text-slate-600 mt-0.5">Bản thử MISA</span>}
                    </td>
                    <td className="px-3 py-1.5 hidden md:table-cell text-right whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                      {r.TransactionID && (
                        <button className={rowIconBtn} title="Xem hóa đơn (PDF)" aria-label="Xem hóa đơn (PDF)" onClick={() => act(r, 'view')}>
                          <Icon name="eye" size={16} />
                        </button>
                      )}
                      {canCreate && r.Status === 'error' && (
                        <button className={rowIconBtn} title="Phát hành lại" aria-label="Phát hành lại" onClick={() => act(r, 'retry')}>
                          <Icon name="refresh" size={16} />
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
          {rows.length > 0 && (
            <tfoot className={tfootCls}>
              <tr className="font-semibold">
                <td className={`${tdCls} md:hidden`}>{stats.count} đã phát hành</td>
                <td className={`${tdCls} hidden md:table-cell`} colSpan={3}>
                  {stats.count} hóa đơn đã phát hành
                </td>
                <td className={`${tdCls} hidden xl:table-cell text-right tabular-nums`}>{fmtMoney(stats.net)}</td>
                <td className={`${tdCls} hidden xl:table-cell text-right tabular-nums`}>{fmtMoney(stats.vat)}</td>
                <td className={`${tdCls} text-right tabular-nums`}>{fmtMoney(stats.total)}</td>
                <td colSpan={2} className="hidden md:table-cell" />
              </tr>
            </tfoot>
          )}
        </table>
      </div>

      {selected && <DetailModal inv={selected} onClose={() => setSelected(null)} onAction={(a) => act(selected, a)} />}
      {replacing && (
        <ReplaceInvoiceModal
          invoice={replacing}
          onClose={() => setReplacing(null)}
          onDone={() => {
            setReplacing(null);
            load();
          }}
        />
      )}
      {manual && settings && (
        <ManualInvoiceModal
          vatRate={settings.vatRate}
          onClose={() => setManual(false)}
          onDone={() => {
            setManual(false);
            load();
          }}
        />
      )}
      {settingsOpen && (
        <EInvoiceSettingsModal
          onClose={() => setSettingsOpen(false)}
          onSaved={() => {
            setSettingsOpen(false);
            loadSettings();
          }}
        />
      )}
    </div>
  );
}
