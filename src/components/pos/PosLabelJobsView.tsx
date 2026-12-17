'use client';

/**
 * In tem → tab "Tem chờ in": bếp xong bước có "Đẩy tem cần in" (Quản trị → Quy trình sản xuất) → 1 phiếu tem
 * (lib/production/labelJobs.ts) với số tem = số bánh của việc. Bấm In → in ra máy tem → tự đánh dấu "đã in".
 * Bước chụp từng chiếc (gato bày tủ): mỗi chiếc 1 tem mã chiếc (U0000123) thay cho tem theo món.
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useApp } from '@/contexts/AppContext';
import { Badge, Icon, Spinner, btnPrimary, btnSecondary } from '@/components/shared/ui';
import { LabelData, LabelTemplate, hsdFor, printLabels } from '@/lib/labelPrint';
import { isEncodable128 } from '@/lib/barcode128';
import { unitBarcode } from '@/lib/production/unitCode';

interface JobItem {
  menuItemId: number;
  name: string;
  qty: number;
  unitIds?: number[];
}
export interface LabelJobRow {
  Id: number;
  TaskId: number;
  TaskCode: string;
  TaskTitle: string;
  StepLabel: string;
  Items: JobItem[];
  TotalLabels: number;
  ProducedDate: string;
  Status: 'pending' | 'printed' | 'dismissed';
  CreatedBy: string | null;
  CreatedAt: string | null;
  PrintedBy: string | null;
  PrintedAt: string | null;
}
interface ItemInfo {
  Id: number;
  Code: string;
  Barcode: string;
  Name: string;
  Price: number;
  ShelfDays: number;
}

const fmtDay = (ymd: string) => (ymd ? ymd.split('-').reverse().join('/') : '');
const fmtTime = (s: string | null) =>
  s ? new Date(s).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' }) : '';

export default function PosLabelJobsView({
  items,
  tpl,
  modeSwitch,
  onTemplate,
  onChanged,
}: {
  items: ItemInfo[];
  tpl: LabelTemplate;
  modeSwitch: React.ReactNode;
  onTemplate: () => void;
  /** Báo trang cha cập nhật số phiếu chờ in */
  onChanged: () => void;
}) {
  const { toast } = useApp();
  const [tab, setTab] = useState<'pending' | 'done'>('pending');
  const [jobs, setJobs] = useState<LabelJobRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);

  const load = useCallback(
    async (quiet = false) => {
      if (!quiet) setLoading(true);
      try {
        const r = await fetch(`/api/pos/label-jobs?status=${tab}&days=3`, { cache: 'no-store' });
        const d = await r.json();
        if (!r.ok) throw new Error(d.error || `HTTP ${r.status}`);
        setJobs(d.jobs || []);
      } catch (e) {
        if (!quiet) toast('Không tải được tem chờ in: ' + (e as Error).message, 'error');
      } finally {
        setLoading(false);
      }
    },
    [tab, toast],
  );
  useEffect(() => {
    load();
    const id = setInterval(() => load(true), 30000);
    return () => clearInterval(id);
  }, [load]);

  const byId = useMemo(() => new Map(items.map((i) => [i.Id, i])), [items]);

  /** Tem của 1 phiếu + các món không in được (chưa có mã vạch) */
  const labelsOf = (j: LabelJobRow) => {
    const out: LabelData[] = [];
    const missing: string[] = [];
    for (const it of j.Items) {
      const info = byId.get(it.menuItemId);
      const price = info?.Price ?? 0;
      const hsd = hsdFor(j.ProducedDate, info?.ShelfDays ?? 1, tpl.hsdMode);
      const base = { name: info?.Name || it.name, price, nsx: j.ProducedDate, hsd };
      const units = (it.unitIds || []).slice(0, it.qty);
      for (const u of units) out.push({ ...base, code: unitBarcode(u) });
      const rest = it.qty - units.length;
      if (rest <= 0) continue;
      const code = info ? info.Barcode || info.Code : '';
      if (!code || !isEncodable128(code)) {
        missing.push(it.name);
        continue;
      }
      for (let k = 0; k < rest; k++) out.push({ ...base, code });
    }
    return { labels: out, missing };
  };

  const setStatus = async (ids: number[], action: 'printed' | 'dismiss' | 'reopen') => {
    const r = await fetch('/api/pos/label-jobs', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, ids }),
    });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.error || `HTTP ${r.status}`);
  };

  const doPrint = async (list: LabelJobRow[]) => {
    if (busy || !list.length) return;
    const all: LabelData[] = [];
    const missing = new Set<string>();
    for (const j of list) {
      const x = labelsOf(j);
      all.push(...x.labels);
      x.missing.forEach((m) => missing.add(m));
    }
    if (!all.length) {
      toast(`Không có tem nào in được — ${Array.from(missing).join(', ')} chưa có mã vạch (đặt ở Menu bán)`, 'error');
      return;
    }
    if (all.length > 2000) {
      toast('Tối đa 2000 tem mỗi lần in — in từng phiếu', 'error');
      return;
    }
    setBusy(true);
    try {
      const msg = await printLabels(all, tpl);
      if (msg) toast(msg);
      if (tab === 'pending') {
        await setStatus(
          list.map((j) => j.Id),
          'printed',
        );
        onChanged();
        load(true);
      }
      if (missing.size) toast(`Chưa in được tem cho: ${Array.from(missing).join(', ')} (chưa có mã vạch ở Menu bán)`, 'error');
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const changeStatus = async (j: LabelJobRow, action: 'dismiss' | 'reopen' | 'printed') => {
    if (action === 'dismiss' && !window.confirm(`Bỏ qua ${j.TotalLabels} tem của ${j.TaskCode}? (không in)`)) return;
    try {
      await setStatus([j.Id], action);
      onChanged();
      load(true);
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };

  const totalPending = jobs.reduce((s, j) => s + j.TotalLabels, 0);

  return (
    <>
      <div className="px-4 py-2.5 bg-white border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          {modeSwitch}
          {tab === 'pending' && (
            <button className={btnPrimary} onClick={() => doPrint(jobs)} disabled={!jobs.length || busy}>
              <Icon name="print" /> In tất cả{totalPending ? ` (${totalPending} tem)` : ''}
            </button>
          )}
          <button className={btnSecondary} onClick={() => load()}>
            <Icon name="refresh" /> Nạp lại
          </button>
          <button className={btnSecondary} onClick={onTemplate}>
            <Icon name="settings" /> Mẫu tem
          </button>
        </div>
        <div className="inline-flex rounded-md border border-slate-300 overflow-hidden text-xs">
          {(
            [
              ['pending', 'Chờ in'],
              ['done', 'Đã in / bỏ qua (3 ngày)'],
            ] as const
          ).map(([k, label]) => (
            <button
              key={k}
              className={`h-8 px-3 ${tab === k ? 'bg-[#1a0f07] text-white font-medium' : 'bg-white text-slate-600 hover:bg-slate-50'}`}
              onClick={() => setTab(k)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <div className="flex-1 overflow-auto custom-scrollbar p-4">
        {loading ? (
          <Spinner />
        ) : !jobs.length ? (
          <div className="py-16 text-center text-sm text-slate-400">
            {tab === 'pending'
              ? 'Chưa có tem chờ in. Bếp xong bước có “Đẩy tem cần in” (Quản trị → Quy trình sản xuất) thì tem hiện ở đây.'
              : 'Không có phiếu tem nào trong 3 ngày qua'}
          </div>
        ) : (
          <div className="grid gap-3 md:grid-cols-2 2xl:grid-cols-3">
            {jobs.map((j) => {
              const { missing } = labelsOf(j);
              return (
                <div key={j.Id} className="bg-white rounded-2xl border border-slate-200 flex flex-col">
                  <div className="px-4 py-3 border-b border-slate-100">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-semibold text-slate-900 truncate">{j.TaskTitle || j.TaskCode}</div>
                        <div className="text-[11px] text-slate-500">
                          {j.TaskCode} · xong “{j.StepLabel}” · {j.CreatedBy || ''} {fmtTime(j.CreatedAt)}
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <div className="text-2xl font-extrabold text-slate-900 leading-none">{j.TotalLabels}</div>
                        <div className="text-[11px] text-slate-500">tem</div>
                      </div>
                    </div>
                    <div className="mt-1 text-[11px] text-slate-500">NSX {fmtDay(j.ProducedDate)}</div>
                  </div>
                  <ul className="px-4 py-2 text-sm divide-y divide-slate-100 flex-1">
                    {j.Items.map((it) => (
                      <li key={it.menuItemId} className="py-1.5 flex items-center justify-between gap-2">
                        <span className="text-slate-800">
                          {byId.get(it.menuItemId)?.Name || it.name}
                          {it.unitIds?.length ? (
                            <span className="ml-1.5 text-[11px] text-[#8a4f22]">tem từng chiếc</span>
                          ) : null}
                          {missing.includes(it.name) && (
                            <Badge tone="amber" title="Đặt Mã món hoặc Mã vạch ở Menu bán">
                              Chưa có mã
                            </Badge>
                          )}
                        </span>
                        <span className="font-semibold tabular-nums">{it.qty}</span>
                      </li>
                    ))}
                  </ul>
                  <div className="px-4 py-2.5 border-t border-slate-100 flex flex-wrap items-center gap-2">
                    {tab === 'pending' ? (
                      <>
                        <button className={btnPrimary} onClick={() => doPrint([j])} disabled={busy}>
                          <Icon name="print" /> In {j.TotalLabels} tem
                        </button>
                        <button className={btnSecondary} onClick={() => changeStatus(j, 'printed')} title="Đã in bằng cách khác">
                          <Icon name="check" /> Đã in
                        </button>
                        <button className={btnSecondary} onClick={() => changeStatus(j, 'dismiss')}>
                          <Icon name="x" /> Bỏ qua
                        </button>
                      </>
                    ) : (
                      <>
                        <span className="text-[11px] text-slate-500 mr-auto">
                          {j.Status === 'printed' ? 'Đã in' : 'Bỏ qua'} · {j.PrintedBy || ''} {fmtTime(j.PrintedAt)}
                        </span>
                        <button className={btnSecondary} onClick={() => doPrint([j])} disabled={busy}>
                          <Icon name="print" /> In lại
                        </button>
                        <button className={btnSecondary} onClick={() => changeStatus(j, 'reopen')}>
                          Đưa về chờ in
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </>
  );
}
