'use client';

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { Product } from '@/types';
import { useApp } from '@/contexts/AppContext';
import { DecimalInput } from '@/components/shared/DecimalInput';
import { safeHeaderValue, fmtDate, todayStr } from '@/lib/utils';
import { buildReportSheet, fetchCompanyLines, writeWorkbook } from '@/lib/excelReport';

export default function ProductsPage() {
  const { hasPermission, toast, user } = useApp();
  // Gửi người thao tác lên API — thiếu header này thì API ghi CreatedBy/UpdatedBy/Audit = 'system'
  const userHeaders = useMemo(
    () => ({ 'x-user': safeHeaderValue(user?.Username || user?.FullName, 'system') }),
    [user]
  );
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(false);
  const [search, setSearch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('');
  const [stockFilter, setStockFilter] = useState<'' | 'low' | 'out'>('');

  // Pagination
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);

  // Modal
  const [modalOpen, setModalOpen] = useState(false);
  const [editingProduct, setEditingProduct] = useState<Product | null>(null);
  const [formData, setFormData] = useState<Partial<Product>>({
    Code: '',
    Name: '',
    Category: 'Nguyên liệu',
    Unit: 'kg',
    CostPrice: 0,
    SellPrice: 0,
    MinStock: 0,
    Supplier: '',
    Description: '',
    IsAlertEnabled: true,
  });

  const loadProducts = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/products');
      const data = await res.json();
      if (data.products) {
        setProducts(data.products);
      }
    } catch (err) {
      console.error('Error loading products:', err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadProducts();
  }, [loadProducts]);

  const categories = useMemo(() => {
    const set = new Set<string>();
    for (const p of products) {
      if (p.Category) set.add(p.Category.trim());
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, 'vi'));
  }, [products]);

  // Lọc sản phẩm theo Category và từ khóa tìm kiếm
  const filteredProducts = useMemo(() => {
    let list = products;
    if (selectedCategory) {
      list = list.filter((p) => p.Category === selectedCategory);
    }
    if (stockFilter === 'out') {
      list = list.filter((p) => p.StockQty <= 0);
    } else if (stockFilter === 'low') {
      list = list.filter((p) => p.StockQty > 0 && p.MinStock > 0 && p.StockQty <= p.MinStock);
    }
    if (search.trim()) {
      const q = search.toLowerCase().trim();
      list = list.filter(
        (p) =>
          (p.Name && p.Name.toLowerCase().includes(q)) ||
          (p.Code && p.Code.toLowerCase().includes(q)) ||
          (p.Barcode && p.Barcode.toLowerCase().includes(q)) ||
          (p.Supplier && p.Supplier.toLowerCase().includes(q)) ||
          (p.Category && p.Category.toLowerCase().includes(q))
      );
    }
    return list;
  }, [products, selectedCategory, stockFilter, search]);

  // Tự động về trang 1 khi lọc thay đổi
  useEffect(() => {
    setPage(1);
  }, [search, selectedCategory, stockFilter]);

  const totalPages = Math.ceil(filteredProducts.length / pageSize) || 1;

  useEffect(() => {
    if (page > totalPages) {
      setPage(totalPages);
    }
  }, [page, totalPages]);

  // Phân trang sản phẩm
  const paginatedProducts = useMemo(() => {
    if (pageSize >= 99999) return filteredProducts;
    const start = (page - 1) * pageSize;
    return filteredProducts.slice(start, start + pageSize);
  }, [filteredProducts, page, pageSize]);

  const handleOpenAdd = () => {
    setEditingProduct(null);
    setFormData({
      Code: '',
      Name: '',
      Category: 'Nguyên liệu',
      Unit: 'kg',
      CostPrice: 0,
      SellPrice: 0,
      MinStock: 0,
      Supplier: '',
      Description: '',
      IsAlertEnabled: true,
    });
    setModalOpen(true);
  };

  const handleOpenEdit = (p: Product) => {
    setEditingProduct(p);
    setFormData({ ...p, IsAlertEnabled: p.IsAlertEnabled !== false });
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formData.Name?.trim()) {
      alert('Tên sản phẩm không được để trống.');
      return;
    }
    if (!formData.Unit?.trim()) {
      alert('Đơn vị tính mặc định không được để trống.');
      return;
    }

    try {
      const res = await fetch('/api/products', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...userHeaders },
        body: JSON.stringify(formData),
      });

      if (res.ok) {
        const resData = await res.json();
        const savedId = resData.id || editingProduct?.Id;

        toast(editingProduct ? 'Cập nhật sản phẩm thành công' : 'Thêm sản phẩm mới thành công', 'success');
        setModalOpen(false);

        // Cập nhật ngay lập tức giao diện (Optimistic UI) để không phải chờ đợi
        if (editingProduct) {
          setProducts((prev) =>
            prev.map((item) =>
              item.Id === editingProduct.Id
                ? {
                    ...item,
                    ...formData,
                    StockQty: item.StockQty,
                    CostPrice: Number(formData.CostPrice) || 0,
                    SellPrice: Number(formData.SellPrice) || 0,
                    MinStock: Number(formData.MinStock) || 0,
                    UpdatedBy: user?.Username || user?.FullName || 'system',
                    UpdatedAt: new Date().toISOString(),
                  }
                : item
            )
          );
        } else if (savedId) {
          const newProduct: Product = {
            Id: savedId,
            Code: formData.Code || '',
            Name: formData.Name || '',
            Category: formData.Category || 'Nguyên liệu',
            Unit: formData.Unit || 'kg',
            CostPrice: Number(formData.CostPrice) || 0,
            SellPrice: Number(formData.SellPrice) || 0,
            StockQty: 0,
            MinStock: Number(formData.MinStock) || 0,
            Supplier: formData.Supplier || '',
            Barcode: formData.Barcode || '',
            Description: formData.Description || '',
            IsActive: true,
            IsAlertEnabled: formData.IsAlertEnabled !== false,
            CreatedBy: user?.Username || user?.FullName || 'system',
            CreatedAt: new Date().toISOString(),
          };
          setProducts((prev) => [newProduct, ...prev]);
        }

        // Tự động đồng bộ ngầm phía sau mà không block màn hình
        fetch('/api/products')
          .then((r) => r.json())
          .then((d) => {
            if (d.products) setProducts(d.products);
          })
          .catch((err) => console.error('Silent refresh products error:', err));
      } else {
        const d = await res.json();
        alert(d.error || 'Lỗi khi lưu sản phẩm');
      }
    } catch (err: any) {
      alert(err.message);
    }
  };

  const handleDelete = async (p: Product) => {
    if (!hasPermission('Menu_Products', 'delete')) {
      alert('Bạn không có quyền xóa sản phẩm.');
      return;
    }
    const ok = confirm(`Bạn có chắc muốn xóa sản phẩm '${p.Name}' khỏi danh mục?`);
    if (!ok) return;

    try {
      const res = await fetch(`/api/products?id=${p.Id}`, { method: 'DELETE', headers: userHeaders });
      if (res.ok) {
        toast('Đã xóa sản phẩm thành công', 'success');
        setProducts((prev) => prev.filter((item) => item.Id !== p.Id));
        fetch('/api/products')
          .then((r) => r.json())
          .then((d) => {
            if (d.products) setProducts(d.products);
          })
          .catch(console.error);
      } else {
        const d = await res.json();
        alert(d.error || 'Lỗi khi xóa sản phẩm');
      }
    } catch (err: any) {
      alert(err.message);
    }
  };

  const totalStockValue = useMemo(() => {
    return filteredProducts.reduce(
      (sum, p) => sum + (Number(p.StockQty) || 0) * (Number(p.CostPrice) || 0),
      0
    );
  }, [filteredProducts]);

  const [exporting, setExporting] = useState(false);

  // Xuất toàn bộ danh sách đang lọc (mọi trang, không chỉ trang hiện tại)
  const exportExcel = async () => {
    setExporting(true);
    try {
      const companyLines = await fetchCompanyLines();
      const filterDesc = [
        selectedCategory && `Danh mục: ${selectedCategory}`,
        stockFilter === 'low' && 'Tình trạng: Dưới định mức',
        stockFilter === 'out' && 'Tình trạng: Hết hàng / âm',
        search.trim() && `Tìm: "${search.trim()}"`,
      ].filter(Boolean);
      const statusOf = (p: Product) =>
        p.StockQty <= 0 ? 'Hết hàng' : p.MinStock > 0 && p.StockQty <= p.MinStock ? 'Dưới định mức' : 'Còn hàng';
      const auditText = (by?: string, at?: string) =>
        [by, at ? new Date(at).toLocaleString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '']
          .filter(Boolean)
          .join(' - ');
      const sameUnit = new Set(filteredProducts.map((p) => p.Unit || 'kg')).size === 1;

      const ws = buildReportSheet({
        title: 'DANH MỤC KHO HÀNG & GIÁ VỐN',
        infoLines: [
          ...companyLines,
          `Tồn kho tính đến ngày ${fmtDate(todayStr())} (tồn đầu kỳ + nhập - xuất đã duyệt)`,
          ...(filterDesc.length ? [`Lọc theo: ${filterDesc.join('; ')} (${filteredProducts.length}/${products.length} mặt hàng)`] : []),
        ],
        columns: [
          { header: 'STT', width: 5 },
          { header: 'Mã SP', width: 12 },
          { header: 'Tên hàng', width: 36 },
          { header: 'Danh mục', width: 14 },
          { header: 'ĐVT', width: 7 },
          { header: 'Tồn kho', width: 11, format: 'qty' },
          { header: 'Tồn tối thiểu', width: 12, format: 'qty' },
          { header: 'Tình trạng', width: 14 },
          { header: 'Giá vốn', width: 13, format: 'money' },
          { header: 'Giá trị tồn', width: 15, format: 'money' },
          { header: 'Giá bán', width: 13, format: 'money' },
          { header: 'Nhà cung cấp', width: 24 },
          { header: 'Mã vạch', width: 15 },
          { header: 'Người tạo', width: 24 },
          { header: 'Người sửa', width: 24 },
          { header: 'Ghi chú', width: 30 },
        ],
        rows: filteredProducts.map((p, i) => [
          i + 1, p.Code, p.Name, p.Category, p.Unit || 'kg',
          p.StockQty, p.MinStock || null, statusOf(p),
          p.CostPrice, (Number(p.StockQty) || 0) * (Number(p.CostPrice) || 0), p.SellPrice || null,
          p.Supplier, p.Barcode,
          auditText(p.CreatedBy, p.CreatedAt), auditText(p.UpdatedBy, p.UpdatedAt), p.Description,
        ]),
        totalRow: [
          null, null, `Cộng ${filteredProducts.length} mặt hàng`, null, null,
          // Chỉ cộng số lượng khi cùng ĐVT
          sameUnit ? filteredProducts.reduce((a, p) => a + (Number(p.StockQty) || 0), 0) : null,
          null, null, null, totalStockValue,
        ],
        footerLines: [`Ngày lập: ${fmtDate(todayStr())} - Người lập: ${user?.FullName || user?.Username || ''}`],
      });
      writeWorkbook([{ name: 'Kho hàng & Giá vốn', ws }], `Kho_hang_gia_von_${todayStr()}.xlsx`);
    } catch (err: any) {
      toast('Lỗi xuất Excel: ' + (err?.message || String(err)), 'error');
    } finally {
      setExporting(false);
    }
  };

  const fmt = (n: number) => Number(n || 0).toLocaleString('vi-VN');
  const toggleStockFilter = (f: 'low' | 'out') => setStockFilter((cur) => (cur === f ? '' : f));
  const hasFilter = !!(search || selectedCategory || stockFilter);

  const stockStats = useMemo(() => {
    let low = 0;
    let out = 0;
    for (const p of products) {
      if (selectedCategory && p.Category !== selectedCategory) continue;
      if (p.StockQty <= 0) out++;
      else if (p.MinStock > 0 && p.StockQty <= p.MinStock) low++;
    }
    return { low, out };
  }, [products, selectedCategory]);

  return (
    <div className="flex flex-col h-[calc(100vh-4rem)] bg-slate-50 text-slate-800 overflow-hidden">
      {/* Toolbar */}
      <div className="px-4 py-2.5 bg-white border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <button onClick={handleOpenAdd} className={btnPrimary}>
            <Icon name="plus" />
            Thêm sản phẩm
          </button>
          <button
            onClick={exportExcel}
            disabled={exporting || filteredProducts.length === 0}
            className={btnSecondary}
            title="Xuất toàn bộ danh sách theo bộ lọc hiện tại"
          >
            <Icon name="download" />
            {exporting ? 'Đang xuất...' : 'Xuất Excel'}
          </button>
          <button onClick={loadProducts} disabled={loading} title="Nạp lại" className={`${btnIcon} disabled:opacity-50`}>
            <span className={loading ? 'animate-spin' : ''}>
              <Icon name="refresh" />
            </span>
          </button>
        </div>

        {/* Bộ lọc */}
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <select value={selectedCategory} onChange={(e) => setSelectedCategory(e.target.value)} className={inputCls}>
            <option value="">Tất cả danh mục</option>
            {categories.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>

          <select value={stockFilter} onChange={(e) => setStockFilter(e.target.value as '' | 'low' | 'out')} className={inputCls}>
            <option value="">Mọi tình trạng tồn</option>
            <option value="low">Dưới định mức</option>
            <option value="out">Hết hàng / âm</option>
          </select>

          <div className="relative">
            <span className="absolute left-2 top-1/2 -translate-y-1/2 text-slate-400">
              <Icon name="search" />
            </span>
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Tìm tên, mã SP, NCC..."
              className={`${inputCls} pl-7 pr-7 w-60`}
            />
            {search && (
              <button
                type="button"
                onClick={() => setSearch('')}
                className="absolute right-1.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 p-0.5"
                title="Xoá tìm kiếm"
              >
                <Icon name="x" />
              </button>
            )}
          </div>
        </div>
      </div>

      {/* KPI */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-px bg-slate-200 border-b border-slate-200">
        <Kpi
          label="Số mặt hàng"
          value={
            <>
              {filteredProducts.length}
              {filteredProducts.length !== products.length && (
                <span className="text-xs font-normal text-slate-500"> / {products.length}</span>
              )}
            </>
          }
          hint={hasFilter ? 'Theo bộ lọc hiện tại' : 'Toàn bộ danh mục'}
          tone="text-slate-900"
        />
        <Kpi
          label="Giá trị tồn kho"
          value={`${fmt(totalStockValue)} ₫`}
          hint="Tồn NXT × giá vốn"
          tone="text-[#c8773a]"
        />
        <KpiButton
          label="Dưới định mức"
          value={stockStats.low}
          hint={stockFilter === 'low' ? 'Đang lọc · bấm để bỏ lọc' : 'Còn hàng nhưng ≤ tồn tối thiểu'}
          tone={stockStats.low > 0 ? 'text-[#c8773a]' : 'text-slate-400'}
          active={stockFilter === 'low'}
          onClick={() => toggleStockFilter('low')}
        />
        <KpiButton
          label="Hết hàng / âm"
          value={stockStats.out}
          hint={stockFilter === 'out' ? 'Đang lọc · bấm để bỏ lọc' : 'Tồn ≤ 0'}
          tone={stockStats.out > 0 ? 'text-rose-700' : 'text-slate-400'}
          active={stockFilter === 'out'}
          onClick={() => toggleStockFilter('out')}
        />
      </div>

      {/* Bảng sản phẩm */}
      <div className="flex-1 overflow-y-auto custom-scrollbar bg-white">
        <table className="w-full text-left text-xs border-collapse">
          <thead className="sticky top-0 bg-slate-50 text-slate-500 border-b border-slate-200 z-10 text-[11px] uppercase tracking-wide">
            <tr>
              <th className="px-3 py-2 w-10 text-center font-medium">#</th>
              <th className="px-3 py-2 w-24 font-medium">Mã SP</th>
              <th className="px-3 py-2 font-medium">Tên hàng</th>
              <th className="px-3 py-2 w-16 text-center font-medium" title="Đơn vị tính mặc định dùng khi xuất / nhập kho">
                ĐVT
              </th>
              <th className="px-3 py-2 w-24 text-right font-medium">Tồn kho</th>
              <th className="px-3 py-2 w-20 text-right font-medium">Tối thiểu</th>
              <th className="px-3 py-2 w-28 text-right font-medium">Giá vốn</th>
              <th className="px-3 py-2 w-32 text-right font-medium">Giá trị tồn</th>
              <th className="px-3 py-2 w-40 font-medium">Nhà cung cấp</th>
              <th className="px-3 py-2 w-28 font-medium">Người tạo</th>
              <th className="px-3 py-2 w-28 font-medium">Người sửa</th>
              <th className="px-3 py-2 w-16" />
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {paginatedProducts.length === 0 ? (
              <tr>
                <td colSpan={12} className="p-8 text-center text-slate-400">
                  {loading ? (
                    <div className="flex items-center justify-center gap-2">
                      <span className="w-4 h-4 border-2 border-slate-300 border-t-[#c8773a] rounded-full animate-spin" />
                      <span>Đang tải...</span>
                    </div>
                  ) : (
                    <div className="flex flex-col items-center justify-center gap-1.5">
                      <span>Không tìm thấy sản phẩm nào phù hợp.</span>
                      {hasFilter && (
                        <button
                          onClick={() => {
                            setSearch('');
                            setSelectedCategory('');
                            setStockFilter('');
                          }}
                          className="text-xs text-[#c8773a] hover:underline font-medium"
                        >
                          Xoá bộ lọc
                        </button>
                      )}
                    </div>
                  )}
                </td>
              </tr>
            ) : (
              paginatedProducts.map((p, idx) => {
                const isOut = p.StockQty <= 0;
                const isLow = !isOut && p.MinStock > 0 && p.StockQty <= p.MinStock;
                const stockVal = p.StockQty * p.CostPrice;
                const stt = (page - 1) * pageSize + idx + 1;
                return (
                  <tr key={p.Id} onDoubleClick={() => handleOpenEdit(p)} className="group hover:bg-slate-50 transition-colors">
                    <td className="px-3 py-2 text-center text-slate-400">{stt}</td>
                    <td className="px-3 py-2 font-mono text-slate-500">{p.Code || '—'}</td>
                    <td className="px-3 py-2">
                      <div className="font-medium text-slate-800">{p.Name}</div>
                      {p.Category && <div className="text-[11px] text-slate-400">{p.Category}</div>}
                    </td>
                    <td className="px-3 py-2 text-center text-slate-600">{p.Unit || 'kg'}</td>
                    <td
                      className={`px-3 py-2 text-right font-mono font-semibold ${
                        isOut ? 'text-rose-700' : isLow ? 'text-[#c8773a]' : 'text-slate-900'
                      }`}
                      title={isOut ? 'Hết hàng' : isLow ? 'Dưới định mức tồn tối thiểu' : undefined}
                    >
                      {fmt(p.StockQty)}
                    </td>
                    <td className="px-3 py-2 text-right font-mono text-slate-400">
                      {p.MinStock ? fmt(p.MinStock) : <span className="text-slate-300">—</span>}
                    </td>
                    <td className="px-3 py-2 text-right font-mono text-slate-600">{fmt(p.CostPrice)}</td>
                    <td className="px-3 py-2 text-right font-mono text-slate-900">{fmt(stockVal)}</td>
                    <td className="px-3 py-2 truncate max-w-[10rem] text-slate-500">{p.Supplier || '—'}</td>
                    <AuditCell by={p.CreatedBy} at={p.CreatedAt} />
                    <AuditCell by={p.UpdatedBy} at={p.UpdatedAt} />
                    <td className="px-2 py-2 text-center">
                      <div className="flex items-center justify-center gap-0.5 opacity-60 group-hover:opacity-100 transition-opacity">
                        <button
                          onClick={() => handleOpenEdit(p)}
                          className="p-1 rounded text-slate-500 hover:text-slate-800 hover:bg-slate-100"
                          title="Sửa"
                        >
                          <Icon name="edit" />
                        </button>
                        <button
                          onClick={() => handleDelete(p)}
                          className="p-1 rounded text-slate-500 hover:text-rose-700 hover:bg-rose-50"
                          title="Xoá"
                        >
                          <Icon name="trash" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* Phân trang */}
      <div className="bg-white border-t border-slate-200 px-4 py-1.5 flex flex-wrap items-center justify-between gap-3 text-xs text-slate-500">
        <span>
          {filteredProducts.length === 0
            ? '0 sản phẩm'
            : `${(page - 1) * pageSize + 1}–${Math.min(page * pageSize, filteredProducts.length)} / ${filteredProducts.length} sản phẩm`}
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
              <option value={200}>200</option>
              <option value={99999}>Tất cả</option>
            </select>
          </div>

          <div className="flex items-center gap-1">
            <button disabled={page <= 1} onClick={() => setPage(1)} className={pagerBtn} title="Trang đầu">
              «
            </button>
            <button disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))} className={pagerBtn} title="Trang trước">
              ‹
            </button>
            <span className="font-mono text-slate-700 px-2 min-w-[4rem] text-center">
              {page} / {totalPages}
            </span>
            <button
              disabled={page >= totalPages}
              onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
              className={pagerBtn}
              title="Trang sau"
            >
              ›
            </button>
            <button disabled={page >= totalPages} onClick={() => setPage(totalPages)} className={pagerBtn} title="Trang cuối">
              »
            </button>
          </div>
        </div>
      </div>

      {/* Product Edit / Add Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4">
          <div className="bg-white border border-slate-200 text-slate-800 w-full max-w-lg rounded-lg shadow-xl overflow-hidden">
            <div className="px-5 py-3 border-b border-slate-200 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900">
                {editingProduct ? 'Sửa sản phẩm' : 'Thêm sản phẩm mới'}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="h-7 w-7 rounded-md text-slate-500 hover:bg-slate-100 hover:text-slate-800 flex items-center justify-center"
                title="Đóng"
              >
                <Icon name="x" />
              </button>
            </div>

            <form onSubmit={handleSave} className="p-5 space-y-3.5">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className={labelCls}>Mã sản phẩm</label>
                  <input
                    type="text"
                    value={formData.Code || ''}
                    onChange={(e) => setFormData({ ...formData, Code: e.target.value })}
                    placeholder="VD: NL-BOTMI"
                    className={`${fieldCls} font-mono`}
                  />
                </div>
                <div>
                  <label className={labelCls}>Danh mục</label>
                  <select
                    value={formData.Category || 'Nguyên liệu'}
                    onChange={(e) => setFormData({ ...formData, Category: e.target.value })}
                    className={fieldCls}
                  >
                    <option value="Nguyên liệu">Nguyên liệu</option>
                    <option value="Vật liệu">Vật liệu</option>
                    <option value="Bánh tươi">Bánh tươi</option>
                    <option value="Bánh khô">Bánh khô</option>
                    <option value="Khác">Khác</option>
                  </select>
                </div>
              </div>

              <div>
                <label className={labelCls}>
                  Tên sản phẩm / nguyên vật liệu <span className="text-rose-600">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={formData.Name || ''}
                  onChange={(e) => setFormData({ ...formData, Name: e.target.value })}
                  placeholder="VD: Bột mì hoa ngọc lan 1kg"
                  className={fieldCls}
                />
              </div>

              <div className="grid grid-cols-3 gap-3">
                <div>
                  <label className={labelCls}>
                    ĐVT mặc định <span className="text-rose-600">*</span>
                  </label>
                  <input
                    type="text"
                    list="commonUnitsList"
                    required
                    value={formData.Unit || ''}
                    onChange={(e) => setFormData({ ...formData, Unit: e.target.value })}
                    placeholder="kg, g, hộp..."
                    className={`${fieldCls} text-center`}
                  />
                  <datalist id="commonUnitsList">
                    <option value="kg" />
                    <option value="g" />
                    <option value="lít" />
                    <option value="ml" />
                    <option value="hộp" />
                    <option value="chai" />
                    <option value="gói" />
                    <option value="lon" />
                    <option value="cái" />
                    <option value="thùng" />
                    <option value="bao" />
                    <option value="quả" />
                    <option value="can" />
                    <option value="bịch" />
                    <option value="cây" />
                    <option value="cuộn" />
                  </datalist>
                  <p className="text-[10px] text-slate-400 mt-1">Cố định khi xuất/nhập kho</p>
                </div>
                <div>
                  <label className={labelCls}>Giá vốn (₫)</label>
                  <DecimalInput
                    min={0}
                    value={formData.CostPrice || 0}
                    onChange={(val) => setFormData({ ...formData, CostPrice: val })}
                    className={`${fieldCls} text-right font-mono`}
                    placeholder="0"
                  />
                </div>
                <div>
                  <label className={labelCls}>Tồn tối thiểu</label>
                  <DecimalInput
                    min={0}
                    value={formData.MinStock || 0}
                    onChange={(val) => setFormData({ ...formData, MinStock: val })}
                    className={`${fieldCls} text-right font-mono`}
                    placeholder="0"
                  />
                </div>
              </div>

              <div>
                <label className={labelCls}>Nhà cung cấp chính</label>
                <input
                  type="text"
                  value={formData.Supplier || ''}
                  onChange={(e) => setFormData({ ...formData, Supplier: e.target.value })}
                  placeholder="Tên nhà cung cấp"
                  className={fieldCls}
                />
              </div>

              <div>
                <label className={labelCls}>Ghi chú</label>
                <textarea
                  rows={2}
                  value={formData.Description || ''}
                  onChange={(e) => setFormData({ ...formData, Description: e.target.value })}
                  className="w-full bg-white border border-slate-300 rounded-md px-2.5 py-1.5 text-xs text-slate-800 focus:outline-none focus:border-[#c8773a]"
                />
              </div>

              <div className="pt-3 border-t border-slate-200 flex items-center justify-end gap-2">
                <button type="button" onClick={() => setModalOpen(false)} className={btnSecondary}>
                  Huỷ
                </button>
                <button type="submit" className={btnPrimary}>
                  Lưu sản phẩm
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

// Ô "Người tạo"/"Người sửa": tên + thời điểm. Dữ liệu cũ có thể trống (tạo trước khi ghi người thao tác)
// hoặc là 'system' (đồng bộ tự động / bản cũ chưa gửi người dùng)
function AuditCell({ by, at }: { by?: string; at?: string }) {
  if (!by && !at) return <td className="px-3 py-2 text-slate-300">—</td>;
  const time = at
    ? new Date(at).toLocaleString('vi-VN', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      })
    : '';
  return (
    <td className="px-3 py-2 leading-tight" title={time ? `${by || '—'} · ${time}` : by}>
      <div className={`truncate ${by === 'system' ? 'text-slate-400 italic' : 'text-slate-700'}`}>{by || '—'}</div>
      {time && <div className="text-[10px] text-slate-400 font-mono">{time}</div>}
    </td>
  );
}

const inputCls =
  'h-8 bg-white border border-slate-300 rounded-md px-2.5 text-xs text-slate-700 placeholder-slate-400 focus:outline-none focus:border-[#c8773a]';
const fieldCls =
  'w-full h-8 bg-white border border-slate-300 rounded-md px-2.5 text-xs text-slate-800 placeholder-slate-400 focus:outline-none focus:border-[#c8773a]';
const labelCls = 'block text-[11px] text-slate-500 mb-1';
const btnPrimary =
  'h-8 px-3 bg-[#c8773a] hover:bg-[#b0652d] text-white text-xs font-semibold rounded-md flex items-center gap-1.5 transition-colors';
const btnSecondary =
  'h-8 px-3 bg-white hover:bg-slate-50 text-slate-700 border border-slate-300 text-xs font-medium rounded-md flex items-center gap-1.5 transition-colors disabled:opacity-40 disabled:pointer-events-none';
const btnIcon =
  'h-8 w-8 bg-white hover:bg-slate-50 text-slate-600 border border-slate-300 rounded-md flex items-center justify-center transition-colors';
const pagerBtn =
  'h-7 w-7 border border-slate-300 rounded-md bg-white hover:bg-slate-50 text-slate-600 disabled:opacity-40 disabled:cursor-not-allowed';

function Kpi({ label, value, hint, tone }: { label: string; value: React.ReactNode; hint: string; tone: string }) {
  return (
    <div className="bg-white px-4 py-2.5">
      <p className="text-[11px] text-slate-500">{label}</p>
      <p className={`text-lg font-semibold font-mono leading-tight ${tone}`}>{value}</p>
      <p className="text-[10px] text-slate-400">{hint}</p>
    </div>
  );
}

function KpiButton({
  label,
  value,
  hint,
  tone,
  active,
  onClick,
}: {
  label: string;
  value: React.ReactNode;
  hint: string;
  tone: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`text-left px-4 py-2.5 transition-colors ${active ? 'bg-[#fdf6ec] shadow-[inset_0_-2px_0_#c8773a]' : 'bg-white hover:bg-slate-50'}`}
    >
      <p className="text-[11px] text-slate-500">{label}</p>
      <p className={`text-lg font-semibold font-mono leading-tight ${tone}`}>{value}</p>
      <p className="text-[10px] text-slate-400">{hint}</p>
    </button>
  );
}

// Icon đơn sắc (stroke = currentColor), không dùng thư viện ngoài
const ICON_PATHS = {
  plus: ['M12 5v14', 'M5 12h14'],
  download: ['M12 3v12', 'M7 10l5 5 5-5', 'M4 15v5h16v-5'],
  edit: ['M4 20h4L19 9l-4-4L4 16z', 'M13 7l4 4'],
  trash: ['M4 7h16', 'M9 7V4h6v3', 'M6 7l1 13h10l1-13'],
  x: ['M6 6l12 12', 'M18 6L6 18'],
  refresh: ['M20 11a8 8 0 1 0-2.3 5.7', 'M20 4v7h-7'],
  search: ['M11 4a7 7 0 1 0 0 14a7 7 0 1 0 0-14z', 'M20 20l-4-4'],
};

function Icon({ name }: { name: keyof typeof ICON_PATHS }) {
  return (
    <svg
      width="14"
      height="14"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {ICON_PATHS[name].map((d) => (
        <path key={d} d={d} />
      ))}
    </svg>
  );
}
