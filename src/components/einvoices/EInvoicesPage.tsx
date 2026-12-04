'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useApp } from '@/contexts/AppContext';
import {
  btnPrimary,
  btnSecondary,
  Divider,
  fmtMoney,
  Icon,
  inputCls,
  Kpi,
  KpiGrid,
  Modal,
  pageCls,
  rowIconBtn,
  SearchInput,
  selectedRowCls,
  Spinner,
  tdCls,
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
import DateInput from '@/components/shared/DateInput';

const fmtDateTime = (s: string | null) => (s ? new Date(s).toLocaleString('vi-VN', { hour12: false, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '');

function monthRange(offset = 0) {
  const now = new Date();
  const from = new Date(now.getFullYear(), now.getMonth() + offset, 1);
  const to = new Date(now.getFullYear(), now.getMonth() + offset + 1, 0);
  return { from: toLocalDateStr(from), to: toLocalDateStr(to) };
}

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
        <span className="w-32 shrink-0 text-slate-500">{label}</span>
        <span className="text-slate-800 min-w-0 break-words">{value}</span>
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
      <div className="p-5 space-y-4 text-xs">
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
          {inv.ReplacesId && row('Thay thế cho', `Hóa đơn #${inv.ReplacesId}${inv.ReplaceNote ? ` — ${inv.ReplaceNote}` : ''}`)}
          {inv.ReplacedById && row('Bị thay thế bởi', `Hóa đơn #${inv.ReplacedById}`)}
          {row('Người lập', `${inv.CreatedBy} · ${fmtDateTime(inv.CreatedAt)}`)}
          {inv.IsSandbox && row('Môi trường', <span className="text-[#a35f2c]">Sandbox MISA — không gửi cơ quan thuế</span>)}
        </div>
        {preview && <PreviewTable preview={preview} vatRate={Number(inv.VatRate)} />}
      </div>
    </Modal>
  );
}

export default function EInvoicesPage() {
  const { toast, hasPermission } = useApp();
  const canCreate = hasPermission('Menu_EInvoices', 'create');
  const [range, setRange] = useState(monthRange(0));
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
      const qs = new URLSearchParams({ from: range.from, to: range.to, status, sourceType: source, search: search.trim() });
      const d = await einvoiceApi<{ invoices: EInvoice[] }>(`/api/einvoices?${qs}`);
      setRows(d.invoices);
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setLoading(false);
    }
  }, [range, status, source, search, toast]);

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
        <div className="flex items-center gap-2">
          {canCreate && (
            <button className={btnPrimary} onClick={() => setManual(true)} disabled={!settings?.enabled} title={settings?.enabled ? '' : 'Chưa bật hóa đơn điện tử'}>
              <Icon name="plus" /> Lập hóa đơn
            </button>
          )}
          <button className={btnSecondary} onClick={() => setSettingsOpen(true)}>
            <Icon name="settings" /> Cấu hình
          </button>
          <button className={btnSecondary} onClick={load} title="Tải lại">
            <Icon name="refresh" />
          </button>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            className={inputCls}
            value=""
            onChange={(e) => {
              const v = e.target.value;
              if (v === 'this') setRange(monthRange(0));
              if (v === 'prev') setRange(monthRange(-1));
              if (v === 'today') setRange({ from: toLocalDateStr(new Date()), to: toLocalDateStr(new Date()) });
            }}
          >
            <option value="">Chọn nhanh kỳ...</option>
            <option value="today">Hôm nay</option>
            <option value="this">Tháng này</option>
            <option value="prev">Tháng trước</option>
          </select>
          <DateInput className={inputCls} value={range.from} onChange={(e) => setRange((r) => ({ ...r, from: e.target.value }))} />
          <span className="text-slate-400">–</span>
          <DateInput className={inputCls} value={range.to} onChange={(e) => setRange((r) => ({ ...r, to: e.target.value }))} />
          <Divider />
          <select className={inputCls} value={source} onChange={(e) => setSource(e.target.value)}>
            <option value="all">Mọi nguồn</option>
            <option value="pos">POS</option>
            <option value="chat">Đơn chat</option>
            <option value="manual">Lập tay</option>
          </select>
          <select className={inputCls} value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="all">Mọi trạng thái</option>
            <option value="published">Đã phát hành</option>
            <option value="error">Lỗi</option>
            <option value="pending">Chờ phát hành</option>
            <option value="replaced">Đã bị thay thế</option>
          </select>
          <SearchInput value={search} onChange={setSearch} placeholder="Số HĐ, mã đơn, người mua, MST..." />
        </div>
      </div>

      {settings && !settings.enabled && (
        <div className="px-4 py-2 bg-[#fdf6ec] border-b border-[#ecd5bb] text-xs text-[#a35f2c]">
          Hóa đơn điện tử đang TẮT — POS chưa tự xuất hóa đơn. Bấm Cấu hình để chọn ký hiệu và bật.
        </div>
      )}

      <KpiGrid cols={5}>
        <Kpi label="Hóa đơn đã phát hành" value={stats.count} />
        <Kpi label="Doanh thu chưa thuế" value={fmtMoney(stats.net)} />
        <Kpi label="Thuế GTGT" value={fmtMoney(stats.vat)} />
        <Kpi label="Tổng tiền thanh toán" value={fmtMoney(stats.total)} />
        <Kpi
          label="Hóa đơn lỗi"
          value={stats.errors}
          tone={stats.errors ? 'text-rose-700' : 'text-slate-900'}
          active={status === 'error'}
          onClick={() => setStatus(status === 'error' ? 'all' : 'error')}
          hint="Bấm để lọc"
        />
      </KpiGrid>

      <div className="flex-1 overflow-auto">
        <table className="w-full text-xs">
          <thead className={theadCls}>
            <tr>
              <th className={`${thCls} text-left`}>Ngày</th>
              <th className={`${thCls} text-left`}>Ký hiệu · Số</th>
              <th className={`${thCls} text-left`}>Nguồn</th>
              <th className={`${thCls} text-left`}>Người mua</th>
              <th className={`${thCls} text-right`}>Chưa thuế</th>
              <th className={`${thCls} text-right`}>Thuế GTGT</th>
              <th className={`${thCls} text-right`}>Tổng tiền</th>
              <th className={`${thCls} text-left`}>Trạng thái</th>
              <th className={thCls} />
            </tr>
          </thead>
          <tbody className="bg-white">
            {loading && !rows.length ? (
              <tr>
                <td colSpan={9} className="py-10">
                  <Spinner />
                </td>
              </tr>
            ) : !rows.length ? (
              <tr>
                <td colSpan={9} className="py-10 text-center text-slate-400">
                  Chưa có hóa đơn nào trong kỳ.
                </td>
              </tr>
            ) : (
              rows.map((r) => (
                <tr
                  key={r.Id}
                  className={`border-b border-slate-100 cursor-pointer hover:bg-slate-50 ${selected?.Id === r.Id ? selectedRowCls : ''} ${r.Status === 'replaced' ? 'text-slate-400' : ''}`}
                  onClick={() => setSelected(r)}
                >
                  <td className={tdCls}>
                    <div>{r.InvDate ? fmtDate(String(r.InvDate).slice(0, 10)) : fmtDate(toLocalDateStr(new Date(r.CreatedAt)))}</div>
                    <div className="text-[10px] text-slate-400">{fmtDateTime(r.CreatedAt).split(' ')[1]}</div>
                  </td>
                  <td className={`${tdCls} font-mono`}>
                    {invNumber(r)}
                    {r.ReplacesId ? <div className="text-[10px] text-slate-400 font-sans">thay thế #{r.ReplacesId}</div> : null}
                  </td>
                  <td className={tdCls}>
                    <div>{SOURCE_LABEL[r.SourceType]}</div>
                    <div className="text-[10px] text-slate-400">{r.SourceCode}</div>
                  </td>
                  <td className={tdCls}>
                    <div className="max-w-[260px] truncate">{r.BuyerLegalName || r.BuyerFullName || 'Khách lẻ'}</div>
                    {r.BuyerTaxCode && <div className="text-[10px] text-slate-400">MST {r.BuyerTaxCode}</div>}
                  </td>
                  <td className={`${tdCls} text-right font-mono`}>{fmtMoney(r.AmountWithoutVat)}</td>
                  <td className={`${tdCls} text-right font-mono`}>{fmtMoney(r.VatAmount)}</td>
                  <td className={`${tdCls} text-right font-mono font-semibold`}>{fmtMoney(r.TotalAmount)}</td>
                  <td className={tdCls}>
                    <StatusBadge inv={r} />
                    {r.IsSandbox && <div className="text-[10px] text-[#a35f2c]">sandbox</div>}
                  </td>
                  <td className={`${tdCls} text-right whitespace-nowrap`} onClick={(e) => e.stopPropagation()}>
                    {r.TransactionID && (
                      <button className={rowIconBtn} title="Xem hóa đơn (PDF)" onClick={() => act(r, 'view')}>
                        <Icon name="eye" />
                      </button>
                    )}
                    {canCreate && r.Status === 'error' && (
                      <button className={rowIconBtn} title="Phát hành lại" onClick={() => act(r, 'retry')}>
                        <Icon name="refresh" />
                      </button>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
          {rows.length > 0 && (
            <tfoot className="sticky bottom-0 bg-slate-50 border-t border-slate-200 font-semibold">
              <tr>
                <td className={tdCls} colSpan={4}>
                  Cộng hóa đơn đã phát hành ({stats.count})
                </td>
                <td className={`${tdCls} text-right font-mono`}>{fmtMoney(stats.net)}</td>
                <td className={`${tdCls} text-right font-mono`}>{fmtMoney(stats.vat)}</td>
                <td className={`${tdCls} text-right font-mono`}>{fmtMoney(stats.total)}</td>
                <td colSpan={2} />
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
