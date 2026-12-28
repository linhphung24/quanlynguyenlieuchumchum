'use client';

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { PosFloor, PosTable, PosOrder } from '@/types';
import { fmtVnd } from '@/lib/utils';
import PosOrderDrawer from './PosOrderDrawer';
import { Icon, Spinner } from '@/components/shared/ui';
import { tBtnPrimary, tBtnSecondary, tChip, tIconBtn } from './posUi';
import { useApp } from '@/contexts/AppContext';
import {
  broadcastCustomerOrder,
  broadcastClearCustomerDisplay,
  subscribeCustomerDisplay,
  rebroadcastLatestCustomerDisplay,
  isSecondaryDisplayEnabled,
  setSecondaryDisplayEnabled,
  openCustomerDisplayWindow,
  closeCustomerDisplayWindow,
} from '@/lib/customerDisplaySync';

/** Bàn có khách = đang phục vụ hoặc đang chờ thanh toán */
const isBusy = (t: PosTable) => t.Status === 'occupied' || t.Status === 'billing';

export default function PosTablesPage() {
  const { setActivePage, user } = useApp();
  const isSalesStaff = user?.Role === 'staff' || user?.Role === 'banhang';
  const [floors, setFloors] = useState<PosFloor[]>([]);
  const [tables, setTables] = useState<PosTable[]>([]);
  const [loading, setLoading] = useState(true);

  // Filters
  const [selectedFloorId, setSelectedFloorId] = useState<number | 'all'>('all');
  const [statusFilter, setStatusFilter] = useState<string>('all');

  // Selected Table for Order Drawer
  const [selectedTable, setSelectedTable] = useState<PosTable | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);

  const [menuOpen, setMenuOpen] = useState(false);

  // Secondary display option state (persistent per POS machine)
  const [secondaryEnabled, setSecondaryEnabled] = useState(false);

  useEffect(() => {
    setSecondaryEnabled(isSecondaryDisplayEnabled());
    const handleToggleEvent = (e: any) => {
      if (e.detail?.enabled !== undefined) {
        setSecondaryEnabled(e.detail.enabled);
      }
    };
    window.addEventListener('secondary_display_toggle', handleToggleEvent);
    return () => window.removeEventListener('secondary_display_toggle', handleToggleEvent);
  }, []);

  // Load tables & floors
  const fetchTables = useCallback(async () => {
    try {
      const res = await fetch('/api/pos/tables');
      if (res.ok) {
        const data = await res.json();
        setFloors(data.floors || []);
        setTables(data.tables || []);
      }
    } catch (err) {
      console.error('Failed to load POS tables:', err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchTables();
    // Auto refresh tables every 10 seconds to sync live order status
    const interval = setInterval(fetchTables, 10000);
    return () => clearInterval(interval);
  }, [fetchTables]);

  // Lọc theo khu vực trước → số bàn trên từng nút lọc khớp với danh sách đang xem
  const inFloor = useMemo(
    () => tables.filter((t) => selectedFloorId === 'all' || t.FloorId === selectedFloorId),
    [tables, selectedFloorId]
  );
  const filteredTables = useMemo(
    () => inFloor.filter((t) => statusFilter === 'all' || (statusFilter === 'occupied' ? isBusy(t) : !isBusy(t))),
    [inFloor, statusFilter]
  );
  const liveTotalAmount = tables.reduce((sum, t) => sum + (t.CurrentOrder?.FinalAmount || 0), 0);

  const handleUpdateLocalTable = useCallback(
    (tableId: number, orderData: PosOrder | null, status: 'available' | 'occupied') => {
      setTables((prev) =>
        prev.map((t) => {
          if (t.Id === tableId) {
            return {
              ...t,
              Status: status,
              CurrentOrderId: orderData?.Id || null,
              CurrentOrder: orderData || null,
            };
          }
          return t;
        })
      );
      setSelectedTable((prev) => {
        if (prev && prev.Id === tableId) {
          return {
            ...prev,
            Status: status,
            CurrentOrderId: orderData?.Id || null,
            CurrentOrder: orderData || null,
          };
        }
        return prev;
      });
    },
    []
  );

  // Sync active order if customer display asks
  useEffect(() => {
    const unsub = subscribeCustomerDisplay(
      () => {},
      () => {
        // Màn hình phụ vừa mở xin dữ liệu: chỉ trả đơn khi đang mở bàn, không thì để nó hiện hình nền
        // (phát lại trạng thái gần nhất — đang mở QR / tiền mặt thì giữ nguyên, không đè thành hóa đơn)
        if (!drawerOpen) return;
        if (rebroadcastLatestCustomerDisplay()) return;
        if (selectedTable?.CurrentOrder) broadcastCustomerOrder(selectedTable.CurrentOrder);
      }
    );
    return () => unsub();
  }, [selectedTable, drawerOpen]);

  const handleSelectTable = (tbl: PosTable) => {
    setSelectedTable(tbl);
    setDrawerOpen(true);
    if (tbl.CurrentOrder) {
      broadcastCustomerOrder(tbl.CurrentOrder);
    } else {
      broadcastClearCustomerDisplay();
    }
  };

  const handleOpenTakeaway = () => {
    // Find or create dummy takeaway table
    setSelectedTable(null);
    setDrawerOpen(true);
    broadcastClearCustomerDisplay();
  };

  const handleToggleSecondaryDisplay = async () => {
    const next = !secondaryEnabled;
    setSecondaryEnabled(next);
    setSecondaryDisplayEnabled(next);
    if (next) {
      await openCustomerDisplayWindow();
    } else {
      closeCustomerDisplayWindow();
    }
  };

  const statusTabs = [
    { id: 'all', label: 'Tất cả', count: inFloor.length },
    { id: 'available', label: 'Trống', count: inFloor.filter((t) => !isBusy(t)).length },
    { id: 'occupied', label: 'Có khách', count: inFloor.filter(isBusy).length },
  ];
  const menuItemCls =
    'w-full min-h-12 px-4 flex items-center gap-3 text-left text-sm font-semibold text-slate-900 hover:bg-slate-50 active:bg-slate-100 touch-manipulation';

  return (
    <div className="flex flex-col h-full bg-slate-50 select-none overflow-hidden">
      <div className="bg-white border-b border-slate-200 px-4 xl:px-6 py-3 short:py-2 flex flex-wrap items-center gap-x-3 gap-y-2">
        {/* Khu vực: chỉ hiện khi có từ 2 tầng */}
        {floors.length > 1 && (
          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar max-w-full">
            <button type="button" onClick={() => setSelectedFloorId('all')} className={`${tChip(selectedFloorId === 'all')} whitespace-nowrap`}>
              Mọi khu vực
            </button>
            {floors.map((f) => (
              <button
                key={f.Id}
                type="button"
                onClick={() => setSelectedFloorId(f.Id)}
                className={`${tChip(selectedFloorId === f.Id)} whitespace-nowrap`}
              >
                {f.Name}
              </button>
            ))}
          </div>
        )}

        <div className="flex items-center bg-slate-100 p-0.5 rounded-xl" role="group" aria-label="Lọc theo tình trạng bàn">
          {statusTabs.map((s) => (
            <button
              key={s.id}
              type="button"
              aria-pressed={statusFilter === s.id}
              onClick={() => setStatusFilter(s.id)}
              className={`min-h-11 px-3.5 rounded-[10px] text-sm font-semibold whitespace-nowrap touch-manipulation transition-colors ${
                statusFilter === s.id ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-700 hover:text-slate-900'
              }`}
            >
              {s.label} <span className="tabular-nums">{s.count}</span>
            </button>
          ))}
        </div>

        {liveTotalAmount > 0 && (
          <p className="hidden lg:block text-sm text-slate-700">
            Đang tạm tính <b className="text-slate-900 tabular-nums">{fmtVnd(liveTotalAmount)} đ</b>
          </p>
        )}

        <div className="ml-auto flex items-center gap-2">
          <button type="button" onClick={handleOpenTakeaway} className={tBtnPrimary}>
            <Icon name="bag" size={18} /> Bán mang về
          </button>
          <button
            type="button"
            onClick={fetchTables}
            title="Tải lại bàn"
            aria-label="Tải lại bàn"
            className={`${tIconBtn} border border-slate-300 bg-white hover:bg-slate-50 text-slate-900`}
          >
            <Icon name="refresh" size={18} />
          </button>
          <div className="relative">
            <button
              type="button"
              onClick={() => setMenuOpen((v) => !v)}
              aria-haspopup="menu"
              aria-expanded={menuOpen}
              aria-label="Thao tác khác"
              title="Màn hình khách, cài đặt bàn"
              className={`${tIconBtn} border border-slate-300 bg-white hover:bg-slate-50 text-slate-900`}
            >
              <Icon name="dots" size={22} />
            </button>
            {menuOpen && (
              <>
                <button type="button" aria-label="Đóng danh sách thao tác" className="fixed inset-0 z-20 cursor-default" onClick={() => setMenuOpen(false)} />
                <div role="menu" className="absolute right-0 top-full mt-1.5 z-30 w-72 bg-white border border-slate-300 rounded-xl shadow-xl py-1">
                  <button type="button" role="menuitemcheckbox" aria-checked={secondaryEnabled} className={menuItemCls} onClick={handleToggleSecondaryDisplay}>
                    <Icon name="monitor" size={18} />
                    <span className="flex-1">Màn hình khách</span>
                    <span className="text-xs text-slate-600">{secondaryEnabled ? 'Đang bật' : 'Đang tắt'}</span>
                  </button>
                  {secondaryEnabled && (
                    <button
                      type="button"
                      role="menuitem"
                      className={menuItemCls}
                      onClick={() => {
                        setMenuOpen(false);
                        openCustomerDisplayWindow();
                      }}
                    >
                      <Icon name="maximize" size={18} /> Mở lại màn hình khách
                    </button>
                  )}
                  {!isSalesStaff && (
                    <button type="button" role="menuitem" className={menuItemCls} onClick={() => setActivePage('pos-table-settings')}>
                      <Icon name="settings" size={18} /> Cài đặt tầng và bàn
                    </button>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-4 xl:p-6 custom-scrollbar">
        {loading ? (
          <div className="h-64 flex items-center justify-center text-sm">
            <Spinner label="Đang tải sơ đồ bàn..." />
          </div>
        ) : filteredTables.length === 0 ? (
          <div className="h-64 flex flex-col items-center justify-center gap-3 text-slate-700 text-sm">
            <span>{statusFilter === 'occupied' ? 'Chưa có bàn nào có khách' : 'Không có bàn nào ở đây'}</span>
            {(statusFilter !== 'all' || selectedFloorId !== 'all') && (
              <button
                type="button"
                className={tBtnSecondary}
                onClick={() => {
                  setStatusFilter('all');
                  setSelectedFloorId('all');
                }}
              >
                Xem tất cả bàn
              </button>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-2.5 xl:gap-3">
            {filteredTables.map((tbl) => {
              const busy = isBusy(tbl);
              const order = tbl.CurrentOrder;
              const itemCount = (order?.Details || []).length;
              return (
                <button
                  key={tbl.Id}
                  type="button"
                  onClick={() => handleSelectTable(tbl)}
                  className={`min-h-16 rounded-xl p-3 text-left flex flex-col justify-between gap-1 touch-manipulation transition-colors ${
                    busy ? 'bg-white ring-2 ring-[#1a0f07] active:bg-[#ffe7c7]' : 'ring-1 ring-slate-300 text-slate-700 hover:bg-white active:bg-white'
                  }`}
                >
                  <span className="w-full flex items-baseline justify-between gap-2">
                    <span className={`truncate font-bold ${busy ? 'text-sm text-slate-900' : 'text-base'}`}>{tbl.Name}</span>
                    <span className="text-xs whitespace-nowrap">{busy ? `${itemCount} món` : `${tbl.Capacity} chỗ`}</span>
                  </span>
                  {busy && (
                    <span className="w-full min-w-0">
                      <span className="block text-xl leading-tight font-extrabold tracking-tight tabular-nums text-slate-900 truncate">
                        {fmtVnd(order?.FinalAmount || 0)} đ
                      </span>
                      <span className="block text-xs text-slate-700 truncate">{order?.CustomerName || 'Khách lẻ'}</span>
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Order Drawer */}
      <PosOrderDrawer
        key={selectedTable ? `table-${selectedTable.Id}` : 'takeaway'}
        table={selectedTable}
        isOpen={drawerOpen}
        onClose={() => {
          setDrawerOpen(false);
          setSelectedTable(null);
        }}
        onOrderUpdated={fetchTables}
        allTables={tables}
        onUpdateLocalTable={handleUpdateLocalTable}
      />
    </div>
  );
}
