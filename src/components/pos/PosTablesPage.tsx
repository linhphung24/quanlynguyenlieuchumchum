'use client';

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { PosFloor, PosTable, PosOrder } from '@/types';
import { fmtPrice } from '@/lib/utils';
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

  // Filtered tables
  const filteredTables = useMemo(() => {
    return tables.filter((t) => {
      const matchFloor = selectedFloorId === 'all' || t.FloorId === selectedFloorId;
      const matchStatus = statusFilter === 'all' || t.Status === statusFilter;
      return matchFloor && matchStatus;
    });
  }, [tables, selectedFloorId, statusFilter]);

  // Stats
  const totalTables = tables.length;
  const occupiedCount = tables.filter((t) => t.Status === 'occupied' || t.Status === 'billing').length;
  const availableCount = tables.filter((t) => t.Status === 'available').length;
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

  return (
    <div className="flex flex-col h-full bg-slate-50 select-none overflow-hidden">
      {/* Toolbar */}
      <div className="bg-white border-b border-slate-200 px-4 xl:px-6 py-3 short:py-2 flex flex-col md:flex-row items-stretch md:items-center justify-between gap-3">
        {/* Left: Quick Stats */}
        <div className="flex items-center gap-4 text-xs">
          <div className="flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-emerald-500" />
            <span className="text-slate-400">Trống:</span>
            <strong className="text-slate-700 font-semibold">{availableCount}</strong>
          </div>

          <div className="flex items-center gap-1.5">
            <span className="w-2 h-2 rounded-full bg-amber-500" />
            <span className="text-slate-400">Có khách:</span>
            <strong className="text-slate-700 font-semibold">{occupiedCount}</strong>
          </div>

          <div className="hidden xl:flex items-center gap-2 pl-3 border-l border-slate-200">
            <span className="text-slate-400">Tạm tính tại bàn:</span>
            <strong className="text-slate-900 font-bold font-mono">
              {fmtPrice(liveTotalAmount)} đ
            </strong>
          </div>
        </div>

        {/* Right: Quick actions */}
        <div className="flex items-center gap-2">
          <button type="button" onClick={handleOpenTakeaway} className={tBtnPrimary}>
            <Icon name="bag" size={18} />
            <span>Mang về nhanh</span>
          </button>

          {/* Secondary display toggle option */}
          {secondaryEnabled ? (
            <div className="flex items-center rounded-xl border border-slate-300 bg-white overflow-hidden">
              <button
                type="button"
                onClick={handleToggleSecondaryDisplay}
                className="min-h-11 px-3 text-slate-700 text-sm font-semibold flex items-center gap-2 hover:bg-slate-50 touch-manipulation"
                title="Tắt tính năng màn hình phụ"
              >
                <span className="w-2 h-2 rounded-full bg-emerald-500" />
                <span className="hidden xl:inline">Màn hình phụ: bật</span>
                <span className="xl:hidden">Màn phụ</span>
              </button>
              <button
                type="button"
                onClick={() => openCustomerDisplayWindow()}
                className="min-h-11 px-3 border-l border-slate-200 text-slate-600 hover:bg-slate-50 text-sm font-medium flex items-center gap-1.5 touch-manipulation"
                title="Mở hoặc đưa màn hình phụ lên trước"
              >
                <Icon name="maximize" size={16} />
                <span className="hidden xl:inline">Mở màn 2</span>
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={handleToggleSecondaryDisplay}
              className={tBtnSecondary}
              title="Bật tính năng màn hình phụ đối với máy có 2 màn hình"
            >
              <Icon name="monitor" size={16} />
              <span className="hidden xl:inline">Màn hình phụ: tắt</span>
              <span className="xl:hidden">Màn phụ: tắt</span>
            </button>
          )}

          {!isSalesStaff && (
            <button
              type="button"
              onClick={() => setActivePage('pos-table-settings')}
              className={tBtnSecondary}
              title="Cài đặt và cấu hình sơ đồ tầng & bàn"
            >
              <Icon name="settings" size={16} />
              <span>Cài đặt bàn</span>
            </button>
          )}

          <button
            type="button"
            onClick={fetchTables}
            title="Làm mới trạng thái bàn"
            className={`${tIconBtn} border border-slate-300 bg-white hover:bg-slate-50 text-slate-600`}
          >
            <Icon name="refresh" size={18} />
          </button>
        </div>
      </div>

      {/* Floor Filter Tabs & Status Chips */}
      <div className="bg-white border-b border-slate-200 px-4 xl:px-6 py-2.5 short:py-2 flex flex-wrap items-center justify-between gap-3">
        {/* Floors */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
          <button
            onClick={() => setSelectedFloorId('all')}
            className={`${tChip(selectedFloorId === 'all')} whitespace-nowrap`}
          >
            Tất cả khu vực ({totalTables})
          </button>
          {floors.map((f) => {
            const floorTablesCount = tables.filter((t) => t.FloorId === f.Id).length;
            const isSelected = selectedFloorId === f.Id;
            return (
              <button
                key={f.Id}
                onClick={() => setSelectedFloorId(f.Id)}
                className={`${tChip(isSelected)} whitespace-nowrap`}
              >
                {f.Name} ({floorTablesCount})
              </button>
            );
          })}
        </div>

        {/* Status Chips */}
        <div className="flex items-center gap-1 bg-slate-100 p-0.5 rounded-xl">
          <button
            onClick={() => setStatusFilter('all')}
            className={`min-h-10 px-3 rounded-lg text-sm font-medium transition-all touch-manipulation ${
              statusFilter === 'all'
                ? 'bg-white text-slate-900 shadow-2xs font-semibold'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Tất cả
          </button>
          <button
            onClick={() => setStatusFilter('available')}
            className={`min-h-10 px-3 rounded-lg text-sm font-medium transition-all touch-manipulation ${
              statusFilter === 'available'
                ? 'bg-white text-emerald-800 shadow-2xs font-semibold'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Bàn trống
          </button>
          <button
            onClick={() => setStatusFilter('occupied')}
            className={`min-h-10 px-3 rounded-lg text-sm font-medium transition-all touch-manipulation ${
              statusFilter === 'occupied'
                ? 'bg-white text-amber-800 shadow-2xs font-semibold'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Đang phục vụ
          </button>
        </div>
      </div>

      {/* Main Content: Tables Grid */}
      <div className="flex-1 overflow-y-auto p-4 xl:p-6 custom-scrollbar">
        {loading ? (
          <div className="h-64 flex items-center justify-center text-sm">
            <Spinner label="Đang tải sơ đồ bàn..." />
          </div>
        ) : filteredTables.length === 0 ? (
          <div className="h-64 flex flex-col items-center justify-center text-slate-400 text-sm">
            <span className="mb-2 text-slate-300">
              <Icon name="chair" size={32} />
            </span>
            <span>Không tìm thấy bàn nào theo bộ lọc</span>
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-3 xl:gap-4">
            {filteredTables.map((tbl) => {
              const isOccupied = tbl.Status === 'occupied' || tbl.Status === 'billing';
              const order = tbl.CurrentOrder;
              const itemCount = (order?.Details || []).length;
              const finalAmount = order?.FinalAmount || 0;

              return (
                <div
                  key={tbl.Id}
                  onClick={() => handleSelectTable(tbl)}
                  className={`relative min-h-32 short:min-h-28 rounded-xl p-4 short:p-3 border bg-white transition-colors cursor-pointer select-none touch-manipulation active:scale-[0.98] flex flex-col justify-between hover:border-slate-400 ${
                    isOccupied ? 'border-[#e0b48c] shadow-[inset_3px_0_0_#c8773a]' : 'border-slate-200'
                  }`}
                >
                  {/* Status Indicator Pill */}
                  <div className="flex items-center justify-between mb-3">
                    <span
                      className={`text-[10px] font-medium px-2 py-0.5 rounded-full ${
                        isOccupied ? 'bg-[#fdf6ec] text-[#a35f2c]' : 'bg-slate-100 text-slate-500'
                      }`}
                    >
                      {isOccupied ? 'Đang phục vụ' : 'Bàn trống'}
                    </span>

                    <span className="text-[11px] text-slate-400 font-normal">
                      {tbl.Capacity} chỗ
                    </span>
                  </div>

                  {/* Table Name */}
                  <div className="my-1">
                    <h3 className="font-bold text-base text-slate-900 leading-tight">
                      {tbl.Name}
                    </h3>
                    <p className="text-[11px] text-slate-400 mt-0.5">{tbl.Code}</p>
                  </div>

                  {/* Details / Amount */}
                  <div className="mt-3 pt-2.5 border-t border-slate-100">
                    {isOccupied ? (
                      <div className="space-y-1">
                        <div className="flex items-center justify-between text-[11px] text-slate-500">
                          <span>{itemCount} món</span>
                          <span className="font-bold text-slate-900 font-mono">
                            {fmtPrice(finalAmount)} đ
                          </span>
                        </div>
                        {order?.CustomerName && (
                          <div className="text-[11px] text-slate-500 truncate flex items-center gap-1">
                            <Icon name="user" size={11} />
                            {order.CustomerName}
                          </div>
                        )}
                      </div>
                    ) : (
                      <div className="text-[11px] text-slate-400 italic">
                        Chưa có khách
                      </div>
                    )}
                  </div>
                </div>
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
