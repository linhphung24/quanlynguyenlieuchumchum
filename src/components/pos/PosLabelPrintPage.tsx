'use client';

/**
 * POS → In tem mã vạch dán bánh (thay BarTender + sửa tay file data).
 * - Danh sách = món Menu bán đang bán; mã vạch = Barcode của món, không có thì Code (khung bán hàng POS quét
 *   khớp theo đúng thứ tự này) → quét tem là thêm đúng món vào đơn.
 * - Giá lấy từ Menu bán; HSD tự tính từ NSX + số ngày hạn dùng của món (Kho thành phẩm → Cài đặt hạn dùng).
 * - "Lấy số bánh nhập hôm nay": số tem = số bánh bếp nhập kho thành phẩm hôm nay còn tồn.
 * - Mẫu tem (khổ, cỡ chữ, phần hiện) lưu trên máy này (lib/labelPrint.ts).
 * - Tab "Từng chiếc (gato bày tủ)" (PosUnitLabelsView): tem riêng cho từng chiếc bánh đã chụp ảnh — chiếc khách đặt web
 *   bị chặn bán khi quét ở POS.
 * - Tab "Tem chờ in" (PosLabelJobsView): bếp xong bước có "Đẩy tem cần in" của quy trình → số tem đẩy sang đây để in.
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useApp } from '@/contexts/AppContext';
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
  pageCls,
  selectedRowCls,
  tdCls,
  thCls,
  theadCls,
  toolbarCls,
} from '@/components/shared/ui';
import DateInput from '@/components/shared/DateInput';
import PosUnitLabelsView from './PosUnitLabelsView';
import PosLabelJobsView from './PosLabelJobsView';
import { todayStr } from '@/lib/utils';
import { isEncodable128 } from '@/lib/barcode128';
import {
  DEFAULT_LABEL_TEMPLATE,
  LabelData,
  LabelTemplate,
  hsdFor,
  labelHtml,
  labelPreviewCss,
  LabelAgentStatus,
  loadLabelTemplate,
  pingLabelAgent,
  printLabels,
  saveLabelTemplate,
} from '@/lib/labelPrint';

interface LabelItem {
  Id: number;
  Code: string;
  Barcode: string;
  Name: string;
  Category: string;
  Unit: string;
  Price: number;
  ShelfDays: number;
  OnHand: number;
  TodayQty: number;
}

interface RowState {
  qty: number;
  nsx?: string; // riêng của dòng (không có = NSX chung)
  hsd?: string; // sửa tay (không có = tự tính)
}

const MAX_PER_ITEM = 500;
const MAX_TOTAL = 2000;

const codeOf = (it: LabelItem) => {
  const c = it.Barcode || it.Code;
  return isEncodable128(c) ? c : '';
};

export default function PosLabelPrintPage() {
  const { toast } = useApp();
  const [items, setItems] = useState<LabelItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('');
  const [onlySelected, setOnlySelected] = useState(false);
  const [rows, setRows] = useState<Record<number, RowState>>({});
  const [nsx, setNsx] = useState(todayStr());
  const [tpl, setTpl] = useState<LabelTemplate>(DEFAULT_LABEL_TEMPLATE);
  const [showTpl, setShowTpl] = useState(false);
  const [focusId, setFocusId] = useState<number | null>(null);
  // 'item' = tem theo món (in hàng loạt) · 'unit' = tem RIÊNG từng chiếc bánh bày tủ (mã chiếc U0000123)
  const [mode, setMode] = useState<'jobs' | 'item' | 'unit'>('item');
  // Số phiếu / tem chờ in từ quy trình sản xuất (badge trên nút "Tem chờ in")
  const [pending, setPending] = useState<{ jobs: number; labels: number }>({ jobs: 0, labels: 0 });
  const pendingRef = React.useRef<number | null>(null);
  const loadPending = useCallback(async () => {
    try {
      const r = await fetch('/api/pos/label-jobs?count=1', { cache: 'no-store' });
      if (!r.ok) return;
      const d = await r.json();
      const p = { jobs: Number(d.jobs) || 0, labels: Number(d.labels) || 0 };
      setPending(p);
      // Lần đầu mở trang có tem chờ in → mở sẵn tab; về sau có phiếu mới → báo
      if (pendingRef.current === null && p.jobs) setMode('jobs');
      else if (pendingRef.current !== null && p.jobs > pendingRef.current) toast(`Bếp vừa đẩy tem mới — ${p.labels} tem chờ in`, 'info');
      pendingRef.current = p.jobs;
    } catch {
      /* bỏ qua */
    }
  }, [toast]);
  useEffect(() => {
    loadPending();
    const id = setInterval(loadPending, 30000);
    return () => clearInterval(id);
  }, [loadPending]);

  useEffect(() => {
    setTpl(loadLabelTemplate());
  }, []);

  // Trạng thái app "ChumChum In Tem" trên máy này (chỉ khi in qua app)
  const [agent, setAgent] = useState<LabelAgentStatus | null>(null);
  const [printing, setPrinting] = useState(false);
  const checkAgent = useCallback(async () => setAgent(await pingLabelAgent()), []);
  useEffect(() => {
    if (tpl.printVia !== 'app') return;
    checkAgent();
    const id = setInterval(checkAgent, 15000);
    return () => clearInterval(id);
  }, [tpl.printVia, checkAgent]);

  const runPrint = async (labels: LabelData[]) => {
    if (printing) return;
    setPrinting(true);
    try {
      const msg = await printLabels(labels, tpl);
      if (msg) toast(msg);
    } catch (e) {
      toast((e as Error).message, 'error');
      if (tpl.printVia === 'app') checkAgent();
    } finally {
      setPrinting(false);
    }
  };

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/pos/labels', { cache: 'no-store' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`);
      setItems(data.items || []);
    } catch (e) {
      toast('Không tải được danh sách món: ' + (e as Error).message, 'error');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    load();
  }, [load]);

  const categories = useMemo(() => Array.from(new Set(items.map((i) => i.Category))), [items]);

  const rowOf = (id: number): RowState => rows[id] || { qty: 0 };
  const nsxOf = (it: LabelItem) => rowOf(it.Id).nsx || nsx;
  const hsdOf = (it: LabelItem) => rowOf(it.Id).hsd || hsdFor(nsxOf(it), it.ShelfDays, tpl.hsdMode);

  const setRow = (id: number, patch: Partial<RowState>) =>
    setRows((prev) => {
      const cur = prev[id] || { qty: 0 };
      return { ...prev, [id]: { ...cur, ...patch } };
    });

  const setQty = (it: LabelItem, v: number) => {
    const q = Math.max(0, Math.min(MAX_PER_ITEM, Math.floor(Number(v) || 0)));
    setRow(it.Id, { qty: q });
    setFocusId(it.Id);
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((it) => {
      if (category && it.Category !== category) return false;
      if (onlySelected && !(rows[it.Id]?.qty > 0)) return false;
      if (!q) return true;
      return it.Name.toLowerCase().includes(q) || it.Code.toLowerCase().includes(q) || it.Barcode.toLowerCase().includes(q);
    });
  }, [items, search, category, onlySelected, rows]);

  const selected = useMemo(() => items.filter((it) => rows[it.Id]?.qty > 0), [items, rows]);
  const totalLabels = selected.reduce((s, it) => s + rows[it.Id].qty, 0);
  const noCodeSelected = selected.filter((it) => !codeOf(it));
  const todayTotal = items.reduce((s, it) => s + (codeOf(it) ? Math.floor(it.TodayQty) : 0), 0);

  const fillToday = () => {
    const next: Record<number, RowState> = { ...rows };
    let n = 0;
    for (const it of items) {
      const q = Math.floor(it.TodayQty);
      if (q > 0 && codeOf(it)) {
        next[it.Id] = { ...(next[it.Id] || {}), qty: Math.min(MAX_PER_ITEM, q) };
        n++;
      }
    }
    setRows(next);
    if (!n) toast('Hôm nay bếp chưa nhập kho thành phẩm món nào còn tồn', 'info');
    else toast(`Đã điền số tem cho ${n} món theo số bánh nhập hôm nay`, 'success');
  };

  const clearAll = () => setRows({});

  const applyNsxAll = (v: string) => {
    setNsx(v);
    // bỏ NSX / HSD sửa riêng từng dòng để mọi dòng theo NSX chung mới
    setRows((prev) => {
      const next: Record<number, RowState> = {};
      for (const [k, r] of Object.entries(prev)) next[Number(k)] = { qty: r.qty };
      return next;
    });
  };

  const buildLabels = (): LabelData[] => {
    const out: LabelData[] = [];
    for (const it of selected) {
      const d: LabelData = { name: it.Name, code: codeOf(it), price: it.Price, nsx: nsxOf(it), hsd: hsdOf(it) };
      for (let i = 0; i < rows[it.Id].qty; i++) out.push(d);
    }
    return out;
  };

  const doPrint = () => {
    if (!totalLabels) {
      toast('Chưa nhập số tem cho món nào', 'error');
      return;
    }
    if (totalLabels > MAX_TOTAL) {
      toast(`Tối đa ${MAX_TOTAL} tem mỗi lần in`, 'error');
      return;
    }
    if (noCodeSelected.length) {
      toast(`${noCodeSelected.length} món chưa có mã vạch — đặt mã ở Menu bán trước khi in`, 'error');
      return;
    }
    runPrint(buildLabels());
  };

  const printTest = () => {
    const it = items.find((i) => i.Id === focusId) || selected[0] || items.find((i) => codeOf(i));
    if (!it) return;
    runPrint([{ name: it.Name, code: codeOf(it), price: it.Price, nsx: nsxOf(it), hsd: hsdOf(it) }]);
  };

  const previewItem = items.find((i) => i.Id === focusId) || selected[0] || null;
  const previewHtml = previewItem
    ? labelHtml(
        { name: previewItem.Name, code: codeOf(previewItem), price: previewItem.Price, nsx: nsxOf(previewItem), hsd: hsdOf(previewItem) },
        tpl,
      )
    : '';
  const modeSwitch = (
    <div className="inline-flex rounded-md border border-slate-300 overflow-hidden text-xs">
      {(
        [
          ['jobs', 'Tem chờ in'],
          ['item', 'Theo món'],
          ['unit', 'Từng chiếc (gato bày tủ)'],
        ] as const
      ).map(([k, label]) => (
        <button
          key={k}
          className={`h-8 px-3 ${mode === k ? 'bg-[#c8773a] text-white font-medium' : 'bg-white text-slate-600 hover:bg-slate-50'}`}
          onClick={() => setMode(k)}
        >
          {label}
          {k === 'jobs' && pending.labels > 0 && (
            <span className={`ml-1.5 px-1.5 rounded-full text-[11px] font-bold ${mode === k ? 'bg-white text-[#c8773a]' : 'bg-rose-600 text-white'}`}>
              {pending.labels}
            </span>
          )}
        </button>
      ))}
    </div>
  );
  // Xem trước phóng to vừa khung 260px
  const scale = Math.min(3, 260 / ((tpl.widthMm * 96) / 25.4));

  return (
    <div className={pageCls}>
      <style>{labelPreviewCss(tpl)}</style>
      {mode === 'jobs' ? (
        <PosLabelJobsView items={items} tpl={tpl} modeSwitch={modeSwitch} onTemplate={() => setShowTpl(true)} onChanged={loadPending} />
      ) : mode === 'unit' ? (
        <PosUnitLabelsView items={items} tpl={tpl} modeSwitch={modeSwitch} onTemplate={() => setShowTpl(true)} />
      ) : (
      <>
      <div className={toolbarCls}>
        <div className="flex flex-wrap items-center gap-2">
          {modeSwitch}
          <button className={btnPrimary} onClick={doPrint} disabled={!totalLabels || printing}>
            <Icon name="print" /> In {totalLabels ? `${totalLabels} tem` : 'tem'}
          </button>
          <button className={btnSecondary} onClick={fillToday} title="Số tem = số bánh bếp nhập kho thành phẩm hôm nay còn tồn">
            <Icon name="layers" /> Lấy số bánh nhập hôm nay{todayTotal ? ` (${todayTotal})` : ''}
          </button>
          <button className={btnSecondary} onClick={clearAll} disabled={!selected.length}>
            <Icon name="x" /> Bỏ chọn hết
          </button>
          <button className={btnSecondary} onClick={() => setShowTpl(true)}>
            <Icon name="settings" /> Mẫu tem
          </button>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="text-xs text-slate-500">NSX chung</label>
          <DateInput value={nsx} onChange={(e) => e.target.value && applyNsxAll(e.target.value)} className={`${inputCls} w-36`} />
          <select className={`${inputCls} w-44`} value={category} onChange={(e) => setCategory(e.target.value)}>
            <option value="">Tất cả danh mục</option>
            {categories.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          <label className="flex items-center gap-1.5 text-xs text-slate-600">
            <input type="checkbox" checked={onlySelected} onChange={(e) => setOnlySelected(e.target.checked)} />
            Chỉ món đã chọn
          </label>
          <SearchInput value={search} onChange={setSearch} placeholder="Tìm tên / mã món" />
        </div>
      </div>

      <div className="flex-1 flex overflow-hidden">
        <div className="flex-1 overflow-auto custom-scrollbar">
          {loading ? (
            <Spinner />
          ) : (
            <table className="w-full text-sm">
              <thead className={theadCls}>
                <tr className="text-left">
                  <th className={thCls}>Món</th>
                  <th className={thCls}>Mã vạch</th>
                  <th className={`${thCls} text-right`}>Giá</th>
                  <th className={`${thCls} text-right`} title="Số ngày hạn dùng (Kho thành phẩm → Cài đặt hạn dùng)">
                    Hạn
                  </th>
                  <th className={thCls}>NSX</th>
                  <th className={thCls}>HSD</th>
                  <th className={`${thCls} text-right`} title="Tồn kho thành phẩm / nhập hôm nay">
                    Tồn · hôm nay
                  </th>
                  <th className={`${thCls} text-center w-40`}>Số tem</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((it) => {
                  const r = rowOf(it.Id);
                  const code = codeOf(it);
                  const on = r.qty > 0;
                  return (
                    <tr
                      key={it.Id}
                      className={`border-b border-slate-100 ${on ? selectedRowCls : 'hover:bg-slate-50'} ${focusId === it.Id ? 'ring-1 ring-inset ring-[#c8773a]/40' : ''}`}
                      onClick={() => setFocusId(it.Id)}
                    >
                      <td className={tdCls}>
                        <div className="font-medium text-slate-800">{it.Name}</div>
                        <div className="text-[11px] text-slate-400">{it.Category}</div>
                      </td>
                      <td className={tdCls}>
                        {code ? (
                          <span className="font-mono text-xs">{code}</span>
                        ) : (
                          <Badge tone="amber" title="Đặt Mã món hoặc Mã vạch (không dấu) ở Menu bán">
                            Chưa có mã
                          </Badge>
                        )}
                      </td>
                      <td className={`${tdCls} text-right tabular-nums`}>{fmtMoney(it.Price)}</td>
                      <td className={`${tdCls} text-right tabular-nums text-slate-500`}>{it.ShelfDays} ngày</td>
                      <td className={tdCls}>
                        {on ? (
                          <DateInput
                            value={nsxOf(it)}
                            onChange={(e) => e.target.value && setRow(it.Id, { nsx: e.target.value, hsd: undefined })}
                            className={`${inputCls} w-32`}
                          />
                        ) : (
                          <span className="text-slate-400 text-xs">{fmtShort(nsxOf(it))}</span>
                        )}
                      </td>
                      <td className={tdCls}>
                        {on ? (
                          <DateInput
                            value={hsdOf(it)}
                            onChange={(e) => e.target.value && setRow(it.Id, { hsd: e.target.value })}
                            className={`${inputCls} w-32 ${r.hsd ? 'bg-amber-50' : ''}`}
                          />
                        ) : (
                          <span className="text-slate-400 text-xs">{fmtShort(hsdOf(it))}</span>
                        )}
                      </td>
                      <td className={`${tdCls} text-right tabular-nums text-slate-500`}>
                        {it.OnHand ? fmtMoney(it.OnHand) : '–'} · {it.TodayQty ? fmtMoney(it.TodayQty) : '–'}
                      </td>
                      <td className={tdCls} onClick={(e) => e.stopPropagation()}>
                        <div className="flex items-center justify-center gap-1">
                          <button
                            className="w-7 h-7 rounded border border-slate-300 text-slate-600 hover:bg-slate-100 disabled:opacity-40"
                            onClick={() => setQty(it, r.qty - 1)}
                            disabled={!code || r.qty <= 0}
                          >
                            <Icon name="minus" />
                          </button>
                          <input
                            type="number"
                            min={0}
                            max={MAX_PER_ITEM}
                            className={`${inputCls} w-16 text-center`}
                            value={r.qty || ''}
                            placeholder="0"
                            disabled={!code}
                            onFocus={() => setFocusId(it.Id)}
                            onChange={(e) => setQty(it, Number(e.target.value))}
                          />
                          <button
                            className="w-7 h-7 rounded border border-slate-300 text-slate-600 hover:bg-slate-100 disabled:opacity-40"
                            onClick={() => setQty(it, r.qty + 1)}
                            disabled={!code}
                          >
                            <Icon name="plus" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
                {!filtered.length && (
                  <tr>
                    <td colSpan={8} className="px-3 py-10 text-center text-slate-400">
                      Không có món nào
                    </td>
                  </tr>
                )}
              </tbody>
              {selected.length > 0 && (
                <tfoot className="sticky bottom-0 bg-white border-t border-slate-200">
                  <tr>
                    <td className={`${tdCls} font-medium`} colSpan={7}>
                      {selected.length} món đã chọn
                    </td>
                    <td className={`${tdCls} text-center font-semibold`}>{totalLabels} tem</td>
                  </tr>
                </tfoot>
              )}
            </table>
          )}
        </div>

        <aside className="hidden lg:flex w-80 shrink-0 flex-col border-l border-slate-200 bg-white">
          <div className="px-4 py-3 border-b border-slate-200">
            <div className="text-sm font-semibold text-slate-800">Xem trước</div>
            <div className="text-[11px] text-slate-500">
              Tem {tpl.widthMm} × {tpl.heightMm} mm · {tpl.dpi} dpi
            </div>
            {tpl.printVia === 'app' ? (
              <div className={`mt-1.5 text-[11px] ${agent?.ok ? 'text-emerald-700' : 'text-red-600'}`}>
                {agent === null
                  ? 'Đang kiểm tra app in tem…'
                  : agent.ok
                    ? `App in tem: sẵn sàng · ${agent.printer}`
                    : `App in tem: ${agent.error}`}
                {agent && !agent.ok && (
                  <button className="ml-1 underline text-slate-600" onClick={checkAgent}>
                    Kiểm tra lại
                  </button>
                )}
              </div>
            ) : (
              <div className="mt-1.5 text-[11px] text-amber-700">In qua hộp thoại của trình duyệt</div>
            )}
          </div>
          <div className="p-4 flex flex-col items-center gap-3">
            {previewItem ? (
              <div
                className="border border-slate-300 rounded shadow-sm bg-white"
                style={{ width: `${tpl.widthMm * scale}mm`, height: `${tpl.heightMm * scale}mm`, overflow: 'hidden' }}
              >
                <div style={{ transform: `scale(${scale})`, transformOrigin: 'top left' }} dangerouslySetInnerHTML={{ __html: previewHtml }} />
              </div>
            ) : (
              <div className="text-xs text-slate-400 py-10">Bấm 1 món để xem trước tem</div>
            )}
            <button className={`${btnSecondary} w-full justify-center`} onClick={printTest} disabled={!items.length || printing}>
              <Icon name="print" /> In thử 1 tem
            </button>
          </div>
          <div className="px-4 pb-4 text-[11px] text-slate-500 space-y-1.5 overflow-y-auto">
            {tpl.printVia === 'app' ? (
              <>
                <p>
                  Tem gửi thẳng tới app <b>ChumChum In Tem</b> trên máy này → app in ra máy tem, không qua hộp thoại in của trình duyệt.
                </p>
                <p>
                  Lần đầu: cài app (chạy <b>cai-dat.bat</b>), trong cửa sổ app chọn máy in tem → Lưu → <b>In tem thử</b> để căn chỉnh. Trình
                  duyệt hỏi “truy cập thiết bị trên mạng cục bộ” thì bấm <b>Cho phép</b>.
                </p>
              </>
            ) : (
              <>
            <p className="font-semibold text-slate-600">Lần đầu in — hộp thoại in của Chrome bấm “Tùy chọn khác”:</p>
            <ol className="list-decimal pl-4 space-y-0.5">
              <li>Máy in: chọn đúng <b>máy in tem</b> (vd iTP3300).</li>
              <li>
                Khổ giấy: đúng khổ tem ({tpl.widthMm} × {tpl.heightMm} mm). Chưa có thì vào Windows → Máy in → máy in tem → Tùy chọn
                in (Printing Preferences) → tạo khổ giấy mới đúng kích thước tem.
              </li>
              <li>
                Lề: <b>Không</b> · Tỉ lệ: <b>100%</b> (hoặc Mặc định).
              </li>
              <li>
                <b>Bỏ tích “Đầu trang và chân trang”</b> — nếu tem in ra có chữ “Tem mã vạch”, ngày giờ hay about:blank là đang bật mục
                này.
              </li>
            </ol>
            <p>
              Tem bị cắt mất một bên / chỉ in được góc tem = khổ giấy trong driver to hơn tem. Đúng khổ mà vẫn lệch vài mm thì chỉnh
              “Dịch ngang / dọc” ở Mẫu tem.
            </p>
              </>
            )}
            <p>Quét tem ở khung bán hàng POS sẽ thêm đúng món (khớp Mã vạch, rồi Mã món).</p>
            {noCodeSelected.length > 0 && (
              <p className="text-amber-700">{noCodeSelected.length} món đã chọn chưa có mã vạch.</p>
            )}
          </div>
        </aside>
      </div>
      </>
      )}

      {showTpl && (
        <TemplateModal
          value={tpl}
          onClose={() => setShowTpl(false)}
          onSave={(t) => {
            setTpl(t);
            saveLabelTemplate(t);
            setShowTpl(false);
            toast('Đã lưu mẫu tem trên máy này', 'success');
          }}
        />
      )}
    </div>
  );
}

function fmtShort(ymd: string) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd || '');
  return m ? `${m[3]}/${m[2]}/${m[1]}` : '';
}

function TemplateModal({ value, onClose, onSave }: { value: LabelTemplate; onClose: () => void; onSave: (t: LabelTemplate) => void }) {
  const [t, setT] = useState<LabelTemplate>(value);
  const set = <K extends keyof LabelTemplate>(k: K, v: LabelTemplate[K]) => setT((p) => ({ ...p, [k]: v }));
  const [raw, setRaw] = useState<Record<string, string>>({});
  const LIMITS: Partial<Record<keyof LabelTemplate, [number, number]>> = {
    widthMm: [15, 120], heightMm: [10, 120], paddingMm: [0, 10], offsetXMm: [-20, 20], offsetYMm: [-20, 20],
    nameSizeMm: [1.5, 8], barcodeHeightMm: [4, 40], priceSizeMm: [1.5, 8], dateSizeMm: [1.5, 6],
  };
  const sanitize = (x: LabelTemplate): LabelTemplate => {
    const out = { ...x };
    for (const [k, [min, max]] of Object.entries(LIMITS) as [keyof LabelTemplate, [number, number]][]) {
      const n = Number(out[k]);
      (out as any)[k] = Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : DEFAULT_LABEL_TEMPLATE[k];
    }
    return out;
  };
  const numField = (k: keyof LabelTemplate, label: string, step = 0.1) => (
    <div>
      <label className={labelCls}>{label}</label>
      <input
        type="number"
        className={`${inputCls} w-full`}
        step={step}
        value={raw[k] ?? String(t[k])}
        onChange={(e) => {
          setRaw((p) => ({ ...p, [k]: e.target.value }));
          const n = Number(e.target.value);
          if (e.target.value !== '' && Number.isFinite(n)) set(k, n as never);
        }}
      />
    </div>
  );
  const check = (k: keyof LabelTemplate, label: string) => (
    <label className="flex items-center gap-2 text-sm text-slate-700">
      <input type="checkbox" checked={!!t[k]} onChange={(e) => set(k, e.target.checked as never)} />
      {label}
    </label>
  );

  return (
    <Modal
      title="Mẫu tem mã vạch"
      subtitle="Lưu trên máy này (mỗi quầy 1 máy in tem)"
      onClose={onClose}
      width="max-w-xl"
      footer={
        <>
          <button className={btnSecondary} onClick={() => { setT(DEFAULT_LABEL_TEMPLATE); setRaw({}); }}>
            Về mặc định
          </button>
          <button className={btnSecondary} onClick={onClose}>
            Huỷ
          </button>
          <button className={btnPrimary} onClick={() => onSave(sanitize(t))}>
            Lưu mẫu
          </button>
        </>
      }
    >
      <div className="p-5 space-y-5">
        <section>
          <div className="text-xs font-semibold text-slate-500 uppercase tracking-wide mb-2">Khổ tem & máy in</div>
          <div className="mb-3">
            <label className={labelCls}>Cách in</label>
            <select className={`${inputCls} w-full`} value={t.printVia} onChange={(e) => set('printVia', e.target.value as LabelTemplate['printVia'])}>
              <option value="app">Qua app “ChumChum In Tem” trên máy này — in thẳng, không hộp thoại (khuyên dùng)</option>
              <option value="browser">Qua hộp thoại in của trình duyệt</option>
            </select>
          </div>
          <div className="grid grid-cols-3 gap-3">
            {numField('widthMm', 'Rộng (mm)')}
            {numField('heightMm', 'Cao (mm)')}
            <div>
              <label className={labelCls}>Độ phân giải</label>
              <select className={`${inputCls} w-full`} value={t.dpi} onChange={(e) => set('dpi', Number(e.target.value) as 203 | 300)}>
                <option value={203}>203 dpi</option>
                <option value={300}>300 dpi</option>
              </select>
            </div>
            {numField('paddingMm', 'Lề trong (mm)')}
            {numField('offsetXMm', 'Dịch ngang (mm)')}
            {numField('offsetYMm', 'Dịch dọc (mm)')}
          </div>
        </section>
        <section>
          <div className="text-xs font-semibold text-slate-500 uppercase tracking-wide mb-2">Nội dung</div>
          <div className="grid grid-cols-2 gap-x-4 gap-y-2">
            {check('showShop', 'Tên tiệm')}
            {check('showName', 'Tên món')}
            {check('showCode', 'Số dưới mã vạch')}
            {check('showPrice', 'Giá')}
            {check('showDates', 'NSX / HSD')}
            {check('fullYear', 'Ngày có năm (dd/mm/yyyy)')}
          </div>
          {t.showShop && (
            <div className="mt-3">
              <label className={labelCls}>Tên tiệm in trên tem</label>
              <input className={`${inputCls} w-full`} value={t.shopName} onChange={(e) => set('shopName', e.target.value)} />
            </div>
          )}
          <div className="mt-3">
            <label className={labelCls}>Cách tính HSD</label>
            <select className={`${inputCls} w-full`} value={t.hsdMode} onChange={(e) => set('hsdMode', e.target.value as LabelTemplate['hsdMode'])}>
              <option value="plus">HSD = NSX + số ngày hạn dùng (vd NSX 06/12, hạn 3 ngày → HSD 09/12)</option>
              <option value="lastDay">HSD = ngày bán cuối (vd NSX 06/12, hạn 3 ngày → HSD 08/12)</option>
            </select>
          </div>
        </section>
        <section>
          <div className="text-xs font-semibold text-slate-500 uppercase tracking-wide mb-2">Cỡ chữ (mm)</div>
          <div className="grid grid-cols-4 gap-3">
            {numField('nameSizeMm', 'Tên món')}
            {numField('barcodeHeightMm', 'Cao mã vạch', 0.5)}
            {numField('priceSizeMm', 'Giá')}
            {numField('dateSizeMm', 'NSX / HSD')}
          </div>
        </section>
      </div>
    </Modal>
  );
}
