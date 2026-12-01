'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useApp } from '@/contexts/AppContext';
import { useChatApi } from '@/components/chat/chatClient';
import { Badge, Icon, Spinner, btnSecondary } from '@/components/shared/ui';
import { fmtDate } from '@/lib/utils';

interface Unit {
  Id: number;
  MenuItemId: number;
  ItemName: string;
  TaskCode: string | null;
  PhotoUrl: string;
  Status: 'available' | 'reserved' | 'sold' | 'removed';
  OrderCode: string | null;
  CreatedBy: string;
  CreatedAt: string;
}

/**
 * Bánh bán sẵn chụp TỪNG CHIẾC (bước quy trình "chụp từng chiếc" trên app Bếp) — mỗi ảnh là 1 chiếc trên web khách.
 * Thanh toán qua POS tự trừ kho + đánh dấu bán các chiếc CŨ NHẤT (lib/pos/fgSale.ts).
 * Bán KHÔNG qua POS → bấm "Bán tại quầy" để gỡ khỏi web + trừ 1 kho thành phẩm.
 */
export default function ShopUnitsTab({ canEdit }: { canEdit: boolean }) {
  const { toast } = useApp();
  const api = useChatApi();
  const [units, setUnits] = useState<Unit[] | null>(null);
  const [busy, setBusy] = useState<number | null>(null);

  const load = useCallback(async () => {
    try {
      const d = await api<{ units: Unit[] }>('/api/shop-admin/units');
      setUnits(d.units);
    } catch (e) {
      toast('Lỗi: ' + (e as Error).message, 'error');
      setUnits([]);
    }
  }, [api, toast]);
  useEffect(() => {
    load();
  }, [load]);

  const groups = useMemo(() => {
    const m = new Map<string, Unit[]>();
    for (const u of units || []) {
      if (!m.has(u.ItemName)) m.set(u.ItemName, []);
      m.get(u.ItemName)!.push(u);
    }
    return Array.from(m.entries());
  }, [units]);

  const close = async (u: Unit, action: 'sold' | 'removed') => {
    if (
      action === 'removed' &&
      !confirm(`Gỡ chiếc #${u.Id} ${u.ItemName} khỏi web? (không trừ kho — bánh hỏng thì Huỷ hàng ở Kho thành phẩm)`)
    )
      return;
    setBusy(u.Id);
    try {
      await api('/api/shop-admin/units', { method: 'PATCH', body: { id: u.Id, action } });
      toast(action === 'sold' ? `Đã ghi bán tại quầy chiếc #${u.Id} — trừ 1 kho thành phẩm` : `Đã gỡ chiếc #${u.Id} khỏi web`, 'success');
      await load();
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(null);
    }
  };

  if (!units) return <Spinner />;
  return (
    <div className="flex-1 overflow-auto custom-scrollbar p-4 space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="text-[12px] text-slate-500 max-w-2xl leading-relaxed">
          Bánh bán sẵn được chụp riêng từng chiếc ở bước &quot;chụp từng chiếc&quot; của quy trình (app Bếp). Mỗi ảnh hiện trên web để khách
          chọn đúng chiếc. Thanh toán qua <b>POS</b> sẽ tự trừ kho và gỡ các chiếc cũ nhất của món. Chỉ bấm <b>Bán tại quầy</b> khi bán
          KHÔNG qua POS (bấm thêm sau khi đã thanh toán POS sẽ trừ kho 2 lần).
        </p>
        <button className={btnSecondary} onClick={load}>
          <Icon name="refresh" /> Nạp lại
        </button>
      </div>
      {!groups.length && <p className="text-sm text-slate-500 py-10 text-center">Chưa có chiếc bánh nào đang bày</p>}
      {groups.map(([name, list]) => (
        <section key={name}>
          <h3 className="text-sm font-semibold text-slate-800 mb-2">
            {name} <span className="font-normal text-slate-400">· {list.filter((u) => u.Status === 'available').length} đang bày</span>
          </h3>
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-3">
            {list.map((u) => (
              <div key={u.Id} className="bg-white border border-slate-200 rounded-lg overflow-hidden">
                <a href={u.PhotoUrl} target="_blank" rel="noreferrer" className="block aspect-square bg-slate-100">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={u.PhotoUrl} alt={`${u.ItemName} #${u.Id}`} loading="lazy" className="h-full w-full object-cover" />
                </a>
                <div className="p-2 text-[11px] space-y-1">
                  <div className="flex items-center justify-between gap-1">
                    <span className="font-medium text-slate-700">#{u.Id}</span>
                    {u.Status === 'reserved' ? (
                      <Badge tone="amber">Khách đặt {u.OrderCode || ''}</Badge>
                    ) : (
                      <Badge tone="green">Đang bày</Badge>
                    )}
                  </div>
                  <div className="text-slate-400 truncate" title={`${u.TaskCode || ''} · ${u.CreatedBy}`}>
                    {fmtDate(u.CreatedAt)} · {u.CreatedBy}
                  </div>
                  {canEdit && u.Status === 'available' && (
                    <div className="flex gap-1 pt-1">
                      <button
                        className="flex-1 h-7 rounded border border-slate-300 hover:border-[#c8773a] hover:text-[#c8773a]"
                        disabled={busy === u.Id}
                        onClick={() => close(u, 'sold')}
                      >
                        Bán tại quầy
                      </button>
                      <button
                        className="h-7 px-2 rounded border border-slate-300 text-slate-500 hover:text-red-700"
                        disabled={busy === u.Id}
                        onClick={() => close(u, 'removed')}
                        title="Gỡ khỏi web"
                      >
                        <Icon name="trash" />
                      </button>
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
