'use client';

/**
 * In tem → tab "Từng chiếc (gato bày tủ)": mỗi chiếc bánh bếp đã chụp ảnh (FgUnits) có 1 tem RIÊNG, mã vạch = mã chiếc
 * (U0000123, lib/production/unitCode.ts). Dán tem lên đúng chiếc bánh trong ảnh.
 * - Khách web đặt chiếc đó → chiếc "đã đặt web"; nhân viên quầy quét nhầm tem → POS cảnh báo, không cho bán (phải huỷ đơn web).
 * - Quét tem ở POS thêm MÓN của chiếc (hóa đơn điện tử / kho thành phẩm vẫn theo mã món) + trừ đúng chiếc đó khi thanh toán.
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useApp } from '@/contexts/AppContext';
import { Badge, Icon, Spinner, btnPrimary, btnSecondary, fmtMoney } from '@/components/shared/ui';
import { LabelData, LabelTemplate, hsdFor, printLabels } from '@/lib/labelPrint';

interface UnitRow {
  id: number;
  code: string;
  menuItemId: number;
  itemName: string;
  photoUrl: string;
  status: 'available' | 'reserved';
  orderCode: string | null;
  taskCode: string | null;
  createdAt: string;
}

interface ItemInfo {
  Id: number;
  Price: number;
  ShelfDays: number;
}

/** Ngày làm (giờ VN) của chiếc bánh = NSX in trên tem */
const vnDay = (iso: string) => new Date(new Date(iso).getTime() + 7 * 3600_000).toISOString().slice(0, 10);
const fmtDay = (ymd: string) => ymd.split('-').reverse().join('/');

export default function PosUnitLabelsView({
  items,
  tpl,
  modeSwitch,
  onTemplate,
}: {
  items: ItemInfo[];
  tpl: LabelTemplate;
  modeSwitch: React.ReactNode;
  onTemplate: () => void;
}) {
  const { toast } = useApp();
  const [units, setUnits] = useState<UnitRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [picked, setPicked] = useState<Set<number>>(new Set());
  const [filter, setFilter] = useState<'all' | 'available' | 'reserved'>('all');

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const r = await fetch('/api/pos/fg-units', { cache: 'no-store' });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error || `HTTP ${r.status}`);
      setUnits(d.units || []);
    } catch (e) {
      toast('Không tải được danh sách bánh từng chiếc: ' + (e as Error).message, 'error');
    } finally {
      setLoading(false);
    }
  }, [toast]);
  useEffect(() => {
    load();
  }, [load]);

  const byId = useMemo(() => new Map(items.map((i) => [i.Id, i])), [items]);
  const shown = useMemo(() => units.filter((u) => filter === 'all' || u.status === filter), [units, filter]);

  const labelOf = (u: UnitRow): LabelData => {
    const it = byId.get(u.menuItemId);
    const nsx = vnDay(u.createdAt);
    return { name: u.itemName, code: u.code, price: it?.Price ?? 0, nsx, hsd: hsdFor(nsx, it?.ShelfDays ?? 1, tpl.hsdMode) };
  };

  const toggle = (id: number) =>
    setPicked((p) => {
      const n = new Set(p);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });

  const print = (list: UnitRow[]) => {
    if (!list.length) return toast('Chưa chọn chiếc bánh nào', 'error');
    printLabels(list.map(labelOf), tpl)
      .then((msg) => msg && toast(msg))
      .catch((e) => toast((e as Error).message, 'error'));
  };

  const countAvail = units.filter((u) => u.status === 'available').length;
  const countRes = units.length - countAvail;

  return (
    <>
      <div className="px-4 py-2.5 bg-white border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          {modeSwitch}
          <button className={btnPrimary} onClick={() => print(units.filter((u) => picked.has(u.id)))} disabled={!picked.size}>
            <Icon name="print" /> In {picked.size ? `${picked.size} tem` : 'tem'}
          </button>
          <button className={btnSecondary} onClick={() => setPicked(new Set(shown.map((u) => u.id)))} disabled={!shown.length}>
            Chọn tất cả ({shown.length})
          </button>
          <button className={btnSecondary} onClick={() => setPicked(new Set())} disabled={!picked.size}>
            <Icon name="x" /> Bỏ chọn
          </button>
          <button className={btnSecondary} onClick={onTemplate}>
            <Icon name="settings" /> Mẫu tem
          </button>
        </div>
        <div className="flex items-center gap-2">
          <select className="h-8 px-2 border border-slate-300 rounded-md text-xs bg-white" value={filter} onChange={(e) => setFilter(e.target.value as typeof filter)}>
            <option value="all">Tất cả ({units.length})</option>
            <option value="available">Đang bày ({countAvail})</option>
            <option value="reserved">Đã đặt web ({countRes})</option>
          </select>
          <button className={btnSecondary} onClick={load} title="Tải lại">
            <Icon name="refresh" />
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-auto custom-scrollbar p-4">
        <p className="text-xs text-slate-500 mb-3 max-w-3xl">
          Mỗi chiếc bánh bếp đã chụp ảnh ở bước &quot;chụp từng chiếc&quot; có 1 tem riêng. In tem rồi dán lên <b>đúng chiếc trong ảnh</b>. Quét tem ở khung bán hàng sẽ
          thêm món của chiếc đó (hóa đơn vẫn theo mã món); chiếc khách đã đặt trên web sẽ bị chặn bán.
        </p>
        {loading ? (
          <Spinner />
        ) : !shown.length ? (
          <div className="py-16 text-center text-sm text-slate-400">Chưa có chiếc bánh nào đang bày (bếp chưa chụp ảnh từng chiếc)</div>
        ) : (
          <div className="grid gap-3 grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 2xl:grid-cols-6">
            {shown.map((u) => {
              const on = picked.has(u.id);
              const it = byId.get(u.menuItemId);
              return (
                <div
                  key={u.id}
                  onClick={() => toggle(u.id)}
                  className={`bg-white rounded-lg border cursor-pointer overflow-hidden ${on ? 'border-[#c8773a] ring-2 ring-[#c8773a]/30' : 'border-slate-200 hover:border-slate-300'}`}
                >
                  <div className="relative aspect-square bg-slate-100">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={u.photoUrl} alt="" className="w-full h-full object-cover" />
                    <input type="checkbox" readOnly checked={on} className="absolute top-2 left-2 w-4 h-4" />
                  </div>
                  <div className="p-2 space-y-1">
                    <div className="text-sm font-medium text-slate-800 leading-tight line-clamp-2">{u.itemName}</div>
                    <div className="flex items-center justify-between gap-1">
                      <span className="font-mono text-xs font-semibold text-[#a35f2c]">{u.code}</span>
                      {it && <span className="text-xs tabular-nums text-slate-600">{fmtMoney(it.Price)}</span>}
                    </div>
                    <div className="flex items-center justify-between gap-1 text-[11px] text-slate-500">
                      <span>Làm {fmtDay(vnDay(u.createdAt))}</span>
                      {u.status === 'reserved' ? <Badge tone="amber">Đã đặt web {u.orderCode || ''}</Badge> : <Badge tone="green">Đang bày</Badge>}
                    </div>
                    <button
                      className="w-full mt-1 h-7 text-xs rounded border border-slate-300 text-slate-600 hover:bg-slate-50"
                      onClick={(e) => {
                        e.stopPropagation();
                        print([u]);
                      }}
                    >
                      In tem này
                    </button>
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
