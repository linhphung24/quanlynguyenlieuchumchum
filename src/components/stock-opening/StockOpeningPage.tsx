'use client';

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { foldText } from '@/lib/searchText';
import { StockOpeningAdj, Product } from '@/types';
import { useApp } from '@/contexts/AppContext';
import StockOpeningModal from './StockOpeningModal';
import StockOpeningImportModal from './StockOpeningImportModal';

import { pageCls, toolbarCls, tableWrapCls, tfootCls, inputCls, btnPrimary, btnSecondary, btnIcon, theadCls, thCls, tdCls, rowIconBtn, rowIconBtnDanger, KpiGrid, Kpi, Spinner, SearchInput, Icon, fmtMoney, fmtQty } from '@/components/shared/ui';
import { ItemName, Pager, ToolMenu } from '@/components/shared/controls';
import { fmtDate, toLocalDateStr } from '@/lib/utils';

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
      const q = foldText(search.trim());
      list = list.filter(
        (s) =>
          foldText(s.ProductName).includes(q) ||
          (s.ProductCode && foldText(s.ProductCode).includes(q)) ||
          (s.Category && foldText(s.Category).includes(q))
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

  const openItem = (s: StockOpeningAdj | null) => {
    setEditingItem(s);
    setIsAddEditModalOpen(true);
  };
  const dmy = (d?: string | null) => (d ? fmtDate(toLocalDateStr(new Date(d))) : '');
  const periodLabel = `${String(period.month).padStart(2, '0')}/${period.year}`;

  return (
    <div className={pageCls}>
      <div className={toolbarCls}>
        <div className="flex flex-wrap items-center gap-2">
          <button onClick={() => openItem(null)} className={btnPrimary}>
            <Icon name="plus" /> Khai một mặt hàng
          </button>
          <button onClick={() => setIsImportModalOpen(true)} className={btnSecondary}>
            <Icon name="upload" /> Nhập từ Excel
          </button>
          <button onClick={loadData} disabled={loading} title="Nạp lại" aria-label="Nạp lại" className={btnIcon}>
            <Icon name="refresh" />
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-[13px]">
          <label className="flex items-center gap-2 cursor-pointer mr-1">
            <input
              type="checkbox"
              checked={onlyHasStock}
              onChange={(e) => {
                setOnlyHasStock(e.target.checked);
                setPage(1);
              }}
              className="w-4 h-4 accent-[#1a0f07]"
            />
            Chỉ hàng đã khai
          </label>
          <select
            value={selectedWarehouse}
            onChange={(e) => {
              setSelectedWarehouse(e.target.value);
              setPage(1);
            }}
            className={inputCls}
            aria-label="Kho"
          >
            <option value="all">Tất cả kho</option>
            <option value="Kho Tổng">Kho Tổng</option>
            <option value="Kho Nguyên liệu">Kho Nguyên liệu</option>
            <option value="Kho Vật liệu">Kho Vật liệu & Bao bì</option>
            <option value="Kho Bánh">Kho Thành phẩm / Bánh</option>
          </select>
          <SearchInput
            value={search}
            onChange={(v) => {
              setSearch(v);
              setPage(1);
            }}
            placeholder="Mã, tên hàng"
            className="w-48"
          />
          <ToolMenu
            label="Mở trang"
            items={[
              { icon: 'tag', label: 'Lô hàng và hạn dùng', hint: 'Lô tạo từ tồn đầu kỳ', onClick: () => setActivePage('batches') },
              { icon: 'wheat', label: 'Công thức bánh', hint: 'Xem và sửa định mức', onClick: () => setActivePage('recipes') },
            ]}
          />
        </div>
      </div>

      <KpiGrid cols={3}>
        <Kpi label="Kỳ khai báo" value={`Tháng ${periodLabel}`} hint="Tồn kho tính từ đầu tháng này" />
        <Kpi label="Mặt hàng đã khai" value={fmtQty(declaredCount)} hint={`Trên ${fmtQty(products.length)} mặt hàng trong danh mục`} />
        <Kpi label="Giá trị tồn đầu" value={`${fmtMoney(totalStockValue)} ₫`} hint="Theo bộ lọc hiện tại" />
      </KpiGrid>

      <div className={tableWrapCls}>
        <table className="w-full text-left text-[13px] border-collapse min-w-[60rem]">
          <thead className={theadCls}>
            <tr>
              <th className={`${thCls} md:pl-5`}>Tên hàng</th>
              <th className={`${thCls} w-32 text-right`}>Tồn đầu</th>
              <th className={`${thCls} w-28 text-right`}>Đơn giá</th>
              <th className={`${thCls} w-32 text-right`}>Thành tiền</th>
              <th className={`${thCls} w-28 text-right`}>Hiện còn</th>
              <th className={`${thCls} w-40`}>Kho</th>
              <th className={`${thCls} w-32`}>Lô, hạn dùng</th>
              <th className={`${thCls} w-32`}>Phiếu khai</th>
              <th className={`${thCls} w-20`} aria-label="Thao tác" />
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {paginatedStocks.length === 0 ? (
              <tr>
                <td colSpan={9} className="p-8 text-center text-slate-500">
                  {loading ? <Spinner /> : 'Không có mặt hàng nào khớp.'}
                </td>
              </tr>
            ) : (
              paginatedStocks.map((s) => {
                const hasStock = Number(s.AdjQty || 0) > 0;
                const cost = Number(s.CostPrice || 0);
                return (
                  <tr key={s.ProductName} onDoubleClick={() => openItem(s)} className="hover:bg-slate-50">
                    <td className={`${tdCls} md:pl-5`}>
                      <ItemName name={s.ProductName} code={s.ProductCode} sub={s.Category || 'Nguyên liệu'} />
                    </td>
                    <td className={`${tdCls} text-right tabular-nums whitespace-nowrap`}>
                      {hasStock ? (
                        <>
                          <b>{fmtQty(Number(s.AdjQty))}</b> {s.Unit || 'kg'}
                        </>
                      ) : (
                        <span className="text-slate-500">Chưa khai</span>
                      )}
                    </td>
                    <td className={`${tdCls} text-right tabular-nums text-slate-600`}>{cost > 0 ? fmtMoney(cost) : ''}</td>
                    <td className={`${tdCls} text-right tabular-nums`}>{hasStock && cost > 0 ? fmtMoney(Number(s.AdjQty) * cost) : ''}</td>
                    <td className={`${tdCls} text-right tabular-nums ${Number(s.CurrentStock || 0) < 0 ? 'text-[#8c1d16] font-bold' : 'text-slate-600'}`}>{fmtQty(Number(s.CurrentStock || 0))}</td>
                    <td className={`${tdCls} text-slate-600`}>{s.Warehouse || 'Kho Tổng'}</td>
                    <td className={`${tdCls} text-slate-600 tabular-nums`}>
                      {s.BatchNo}
                      {s.ExpDate && <span className="block text-xs text-slate-500">HSD {dmy(s.ExpDate)}</span>}
                    </td>
                    <td className={`${tdCls} text-slate-600 tabular-nums`}>
                      {hasStock && (
                        <>
                          {s.VoucherCode || 'OPN'}
                          <span className="block text-xs text-slate-500">{s.InvDate ? dmy(s.InvDate) : `01/${periodLabel}`}</span>
                        </>
                      )}
                    </td>
                    <td className={`${tdCls} whitespace-nowrap text-right`}>
                      <button onClick={() => openItem(s)} className={rowIconBtn} title="Sửa tồn đầu" aria-label={`Sửa tồn đầu ${s.ProductName}`}>
                        <Icon name="edit" />
                      </button>
                      {hasStock && (
                        <button onClick={() => handleDeleteItem(s)} className={rowIconBtnDanger} title="Xoá tồn đầu" aria-label={`Xoá tồn đầu ${s.ProductName}`}>
                          <Icon name="trash" />
                        </button>
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      <Pager
        page={page}
        totalPages={totalPages}
        pageSize={pageSize}
        onPage={setPage}
        onPageSize={(n) => {
          setPageSize(n);
          setPage(1);
        }}
      >
        {fmtQty(filteredStocks.length)} mặt hàng
      </Pager>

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
