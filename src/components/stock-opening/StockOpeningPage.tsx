'use client';

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { StockOpeningAdj, Product } from '@/types';
import { useApp } from '@/contexts/AppContext';
import StockOpeningModal from './StockOpeningModal';
import StockOpeningImportModal from './StockOpeningImportModal';

import { pageCls, toolbarCls, inputCls, btnPrimary, btnSecondary, btnIcon, theadCls, thCls, selectedRowCls, rowIconBtn, rowIconBtnDanger, Divider, KpiGrid, Kpi, Spinner, SearchInput, Icon, fmtMoney } from '@/components/shared/ui';
export default function StockOpeningPage() {
  const { toast, setActivePage } = useApp();

  const [period, setPeriod] = useState<{ month: number; year: number; exists: boolean }>({
    month: new Date().getMonth() + 1,
    year: new Date().getFullYear(),
    exists: false,
  });

  const [stocks, setStocks] = useState<StockOpeningAdj[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState('');
  const [selectedWarehouse, setSelectedWarehouse] = useState('all');
  const [onlyHasStock, setOnlyHasStock] = useState(false);
  const [selectedItems, setSelectedItems] = useState<Set<string>>(new Set());

  // Modal State
  const [isAddEditModalOpen, setIsAddEditModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<StockOpeningAdj | null>(null);
  const [isImportModalOpen, setIsImportModalOpen] = useState(false);

  // Pagination
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);

  // Tải dữ liệu tồn đầu và danh mục sản phẩm
  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [resStocks, resProducts] = await Promise.all([
        fetch('/api/stock-opening'),
        fetch('/api/products'),
      ]);

      const dataStocks = await resStocks.json();
      if (dataStocks.period) setPeriod(dataStocks.period);
      if (dataStocks.stocks) setStocks(dataStocks.stocks);

      const dataProducts = await resProducts.json();
      const productList = Array.isArray(dataProducts) ? dataProducts : (dataProducts.products || []);
      setProducts(productList);
    } catch (err: any) {
      console.error(err);
      toast('Lỗi tải dữ liệu tồn đầu kỳ: ' + err.message, 'error');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Lưu hoặc cập nhật một mục tồn đầu kỳ
  const handleSaveItem = async (item: StockOpeningAdj, andContinue: boolean = false): Promise<boolean> => {
    try {
      const res = await fetch('/api/stock-opening', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          month: period.month,
          year: period.year,
          stocks: [item],
        }),
      });

      if (res.ok) {
        toast(`Đã lưu tồn đầu cho '${item.ProductName}'!`, 'success');
        await loadData();
        return true;
      } else {
        const d = await res.json();
        alert(d.error || 'Lỗi khi lưu khai báo tồn đầu');
        return false;
      }
    } catch (err: any) {
      alert(err.message);
      return false;
    }
  };

  // Nhập khẩu hàng loạt từ Excel
  const handleImportItems = async (items: StockOpeningAdj[]) => {
    try {
      const res = await fetch('/api/stock-opening', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          month: period.month,
          year: period.year,
          stocks: items,
        }),
      });

      if (res.ok) {
        toast(`Đã nhập khẩu thành công ${items.length} mặt hàng tồn đầu kỳ!`, 'success');
        await loadData();
      } else {
        const d = await res.json();
        alert(d.error || 'Lỗi khi nhập khẩu Excel');
      }
    } catch (err: any) {
      alert(err.message);
    }
  };

  // Xóa một mục tồn đầu kỳ
  const handleDeleteItem = async (item: StockOpeningAdj) => {
    if (!confirm(`Bạn có chắc chắn muốn xóa khai báo tồn đầu kỳ của '${item.ProductName}'?`)) {
      return;
    }

    try {
      const res = await fetch(
        `/api/stock-opening?productName=${encodeURIComponent(item.ProductName)}&month=${period.month}&year=${period.year}`,
        { method: 'DELETE' }
      );

      if (res.ok) {
        toast(`Đã xóa tồn đầu kỳ của '${item.ProductName}'!`, 'success');
        await loadData();
      } else {
        const d = await res.json();
        alert(d.error || 'Lỗi khi xóa');
      }
    } catch (err: any) {
      alert(err.message);
    }
  };

  // Lọc danh sách
  const filteredStocks = useMemo(() => {
    let list = stocks;

    if (onlyHasStock) {
      list = list.filter((s) => Number(s.AdjQty || 0) > 0);
    }

    if (selectedWarehouse !== 'all') {
      list = list.filter((s) => s.Warehouse === selectedWarehouse);
    }

    if (search.trim()) {
      const q = search.toLowerCase().trim();
      list = list.filter(
        (s) =>
          s.ProductName.toLowerCase().includes(q) ||
          (s.ProductCode && s.ProductCode.toLowerCase().includes(q)) ||
          (s.Category && s.Category.toLowerCase().includes(q))
      );
    }

    return list;
  }, [stocks, search, selectedWarehouse, onlyHasStock]);

  // Phân trang
  const totalPages = Math.ceil(filteredStocks.length / pageSize) || 1;
  const paginatedStocks = useMemo(() => {
    const start = (page - 1) * pageSize;
    return filteredStocks.slice(start, start + pageSize);
  }, [filteredStocks, page, pageSize]);

  // Thống kê
  const totalStockValue = useMemo(() => {
    return filteredStocks.reduce(
      (sum, s) => sum + Number(s.AdjQty || 0) * Number(s.CostPrice || 0),
      0
    );
  }, [filteredStocks]);

  const declaredCount = useMemo(() => {
    return stocks.filter((s) => Number(s.AdjQty || 0) > 0).length;
  }, [stocks]);

  // Checkbox select all
  const handleSelectAll = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.checked) {
      setSelectedItems(new Set(paginatedStocks.map((s) => s.ProductName)));
    } else {
      setSelectedItems(new Set());
    }
  };

  const handleSelectItem = (name: string) => {
    const next = new Set(selectedItems);
    if (next.has(name)) next.delete(name);
    else next.add(name);
    setSelectedItems(next);
  };

  const qty2 = (n: number) => Number(n || 0).toLocaleString('vi-VN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const periodLabel = `${String(period.month).padStart(2, '0')}/${period.year}`;

  return (
    <div className={pageCls}>
      <div className={toolbarCls}>
        <div className="flex flex-wrap items-center gap-2">
          <button
            onClick={() => {
              setEditingItem(null);
              setIsAddEditModalOpen(true);
            }}
            className={btnPrimary}
          >
            <Icon name="plus" />
            Thêm tồn đầu
          </button>
          <button onClick={() => setIsImportModalOpen(true)} className={btnSecondary}>
            <Icon name="upload" />
            Nhập từ Excel
          </button>

          <Divider />

          <button onClick={() => setActivePage('batches')} className={btnSecondary} title="Xem lô FIFO tạo từ tồn đầu kỳ">
            <Icon name="book" />
            Lô FIFO
          </button>
          <button onClick={() => setActivePage('recipes')} className={btnSecondary} title="Xem và chỉnh sửa định mức công thức">
            <Icon name="calc" />
            Định mức
          </button>
          <button onClick={loadData} disabled={loading} title="Nạp lại" className={btnIcon}>
            <span className={loading ? 'animate-spin' : ''}>
              <Icon name="refresh" />
            </span>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <select
            value={selectedWarehouse}
            onChange={(e) => {
              setSelectedWarehouse(e.target.value);
              setPage(1);
            }}
            className={inputCls}
          >
            <option value="all">Tất cả kho</option>
            <option value="Kho Tổng">Kho Tổng</option>
            <option value="Kho Nguyên liệu">Kho Nguyên liệu</option>
            <option value="Kho Vật liệu">Kho Vật liệu & Bao bì</option>
            <option value="Kho Bánh">Kho Thành phẩm / Bánh</option>
          </select>
          <label className="flex items-center gap-1.5 text-slate-600 cursor-pointer">
            <input
              type="checkbox"
              checked={onlyHasStock}
              onChange={(e) => {
                setOnlyHasStock(e.target.checked);
                setPage(1);
              }}
              className="accent-[#c8773a]"
            />
            Chỉ hàng đã khai tồn
          </label>
          <SearchInput
            value={search}
            onChange={(v) => {
              setSearch(v);
              setPage(1);
            }}
            placeholder="Tìm mã, tên hàng..."
          />
        </div>
      </div>

      <KpiGrid>
        <Kpi label="Kỳ gốc" value={<span className="text-sm">Tháng {periodLabel}</span>} hint="Tồn đầu kỳ tính từ kỳ này" />
        <Kpi
          label="Mặt hàng đã khai tồn"
          value={
            <>
              {declaredCount}
              <span className="text-xs font-normal text-slate-500"> / {products.length}</span>
            </>
          }
          hint="Trên tổng danh mục"
        />
        <Kpi label="Số dòng đang xem" value={filteredStocks.length} hint={selectedItems.size > 0 ? `Đã chọn ${selectedItems.size}` : 'Theo bộ lọc hiện tại'} />
        <Kpi label="Giá trị tồn đầu" value={`${fmtMoney(totalStockValue)} ₫`} hint="Số lượng × đơn giá tồn" tone="text-[#c8773a]" />
      </KpiGrid>

      <div className="flex-1 overflow-auto custom-scrollbar bg-white">
        <table className="w-full text-left text-xs border-collapse min-w-[1200px]">
          <thead className={theadCls}>
            <tr>
              <th className={`${thCls} w-10 text-center`}>
                <input
                  type="checkbox"
                  checked={paginatedStocks.length > 0 && paginatedStocks.every((s) => selectedItems.has(s.ProductName))}
                  onChange={handleSelectAll}
                  className="accent-[#c8773a] cursor-pointer"
                />
              </th>
              <th className={`${thCls} w-24`}>Ngày</th>
              <th className={`${thCls} w-28`}>Số phiếu</th>
              <th className={`${thCls} w-24`}>Mã hàng</th>
              <th className={thCls}>Tên hàng</th>
              <th className={`${thCls} w-32`}>Kho</th>
              <th className={`${thCls} w-24`}>Số lô</th>
              <th className={`${thCls} w-24 text-center`}>Hạn dùng</th>
              <th className={`${thCls} w-14 text-center`}>ĐVT</th>
              <th className={`${thCls} w-24 text-right`}>SL tồn đầu</th>
              <th className={`${thCls} w-28 text-right`}>Đơn giá</th>
              <th className={`${thCls} w-32 text-right`}>Thành tiền</th>
              <th className={`${thCls} w-24 text-right`}>Tồn hiện tại</th>
              <th className={`${thCls} w-16`} />
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {paginatedStocks.length === 0 ? (
              <tr>
                <td colSpan={14} className="p-8 text-center text-slate-400">
                  {loading ? <Spinner /> : 'Không tìm thấy hàng hoá nào phù hợp.'}
                </td>
              </tr>
            ) : (
              paginatedStocks.map((s) => {
                const hasStock = Number(s.AdjQty || 0) > 0;
                const isSelected = selectedItems.has(s.ProductName);
                const itemCost = Number(s.CostPrice || 0);
                const itemSubtotal = Number(s.AdjQty || 0) * itemCost;

                return (
                  <tr
                    key={s.ProductName}
                    onDoubleClick={() => {
                      setEditingItem(s);
                      setIsAddEditModalOpen(true);
                    }}
                    className={`group transition-colors ${isSelected ? selectedRowCls : 'hover:bg-slate-50'}`}
                  >
                    <td className="px-3 py-2 text-center">
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={() => handleSelectItem(s.ProductName)}
                        className="accent-[#c8773a] cursor-pointer"
                      />
                    </td>
                    <td className="px-3 py-2 text-slate-600 whitespace-nowrap">
                      {s.InvDate ? new Date(s.InvDate).toLocaleDateString('vi-VN') : `01/${periodLabel}`}
                    </td>
                    <td className="px-3 py-2 font-mono text-slate-600">{s.VoucherCode || 'OPN'}</td>
                    <td className="px-3 py-2 font-mono text-slate-500">{s.ProductCode || '—'}</td>
                    <td className="px-3 py-2">
                      <div className="font-medium text-slate-800">{s.ProductName}</div>
                      <div className="text-[11px] text-slate-400">{s.Category || 'Nguyên liệu'}</div>
                    </td>
                    <td className="px-3 py-2 text-slate-600 whitespace-nowrap">{s.Warehouse || 'Kho Tổng'}</td>
                    <td className="px-3 py-2 font-mono text-slate-500">{s.BatchNo || '—'}</td>
                    <td className="px-3 py-2 text-center text-slate-600 whitespace-nowrap">
                      {s.ExpDate ? new Date(s.ExpDate).toLocaleDateString('vi-VN') : <span className="text-slate-300">—</span>}
                    </td>
                    <td className="px-3 py-2 text-center text-slate-600">{s.Unit || 'kg'}</td>
                    <td className={`px-3 py-2 text-right font-mono ${hasStock ? 'font-semibold text-slate-900' : 'text-slate-300'}`}>
                      {qty2(Number(s.AdjQty || 0))}
                    </td>
                    <td className="px-3 py-2 text-right font-mono text-slate-500">
                      {itemCost > 0 ? fmtMoney(itemCost) : <span className="text-slate-300">—</span>}
                    </td>
                    <td className="px-3 py-2 text-right font-mono text-slate-900">
                      {hasStock && itemCost > 0 ? fmtMoney(itemSubtotal) : <span className="text-slate-300">—</span>}
                    </td>
                    <td className="px-3 py-2 text-right font-mono text-slate-500">{qty2(Number(s.CurrentStock || 0))}</td>
                    <td className="px-2 py-2 text-center">
                      <div className="flex items-center justify-center gap-0.5 opacity-60 group-hover:opacity-100 transition-opacity">
                        <button
                          onClick={() => {
                            setEditingItem(s);
                            setIsAddEditModalOpen(true);
                          }}
                          className={rowIconBtn}
                          title="Sửa tồn đầu"
                        >
                          <Icon name="edit" />
                        </button>
                        {hasStock && (
                          <button onClick={() => handleDeleteItem(s)} className={rowIconBtnDanger} title="Xoá tồn đầu">
                            <Icon name="trash" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
          {filteredStocks.length > 0 && (
            <tfoot className="sticky bottom-0 bg-slate-50 border-t border-slate-200">
              <tr>
                <td colSpan={11} className="px-3 py-2 text-right text-[11px] uppercase tracking-wide text-slate-500">
                  Cộng {filteredStocks.length} dòng
                </td>
                <td className="px-3 py-2 text-right font-mono font-bold text-slate-900">{fmtMoney(totalStockValue)}</td>
                <td colSpan={2} />
              </tr>
            </tfoot>
          )}
        </table>
      </div>

      {/* Phân trang */}
      <div className="bg-white border-t border-slate-200 px-4 py-1.5 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500">
        <span>
          {filteredStocks.length} dòng
          {selectedItems.size > 0 && <span className="ml-2 text-[#a35f2c]">· đã chọn {selectedItems.size}</span>}
        </span>
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-1.5">
            <span className="text-[11px]">Dòng/trang</span>
            <select
              value={pageSize}
              onChange={(e) => {
                setPageSize(Number(e.target.value));
                setPage(1);
              }}
              className="h-7 border border-slate-300 rounded-md px-1.5 text-xs bg-white text-slate-700 focus:outline-none focus:border-[#c8773a]"
            >
              <option value={25}>25</option>
              <option value={50}>50</option>
              <option value={100}>100</option>
              <option value={500}>Tất cả</option>
            </select>
          </div>
          <div className="flex items-center gap-1">
            <button disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))} className={pagerBtn} title="Trang trước">
              ‹
            </button>
            <span className="font-mono text-slate-700 px-2 min-w-[4rem] text-center">
              {page} / {totalPages}
            </span>
            <button disabled={page >= totalPages} onClick={() => setPage((p) => Math.min(totalPages, p + 1))} className={pagerBtn} title="Trang sau">
              ›
            </button>
          </div>
        </div>
      </div>

      <StockOpeningModal
        isOpen={isAddEditModalOpen}
        onClose={() => {
          setIsAddEditModalOpen(false);
          setEditingItem(null);
        }}
        onSave={handleSaveItem}
        editingItem={editingItem}
        products={products}
        period={period}
      />

      <StockOpeningImportModal
        isOpen={isImportModalOpen}
        onClose={() => setIsImportModalOpen(false)}
        onImport={handleImportItems}
        products={products}
        period={period}
      />
    </div>
  );
}

const pagerBtn = 'h-7 w-7 border border-slate-300 rounded-md bg-white hover:bg-slate-50 text-slate-600 disabled:opacity-40 disabled:cursor-not-allowed';
