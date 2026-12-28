'use client';

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { Product } from '@/types';
import { useApp } from '@/contexts/AppContext';
import { DecimalInput } from '@/components/shared/DecimalInput';
import { safeHeaderValue, fmtDate, todayStr } from '@/lib/utils';
import { buildReportSheet, fetchCompanyLines, writeWorkbook } from '@/lib/excelReport';
import {
  pageCls, toolbarCls, tableWrapCls, inputCls, fieldCls, textareaCls, labelCls, btnPrimary, btnSecondary, btnIcon, theadCls, thCls, tdCls, rowIconBtn, rowIconBtnDanger,
  KpiGrid, Kpi, Icon, Modal, SearchInput, Spinner, fmtMoney as fmt, fmtQty,
} from '@/components/shared/ui';
import { ItemName, Pager } from '@/components/shared/controls';

export default function ProductsPage() {
  const { hasPermission, toast, user } = useApp();
  // Gửi người thao tác lên API — thiếu header này thì API ghi CreatedBy/UpdatedBy/Audit = 'system'
  const userHeaders = useMemo(
    () => ({ 'x-user': safeHeaderValue(user?.Username || user?.FullName, 'system') }),
    [user]
  );
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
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

  const clearFilters = () => {
    setSearch('');
    setSelectedCategory('');
    setStockFilter('');
  };

  return (
    <div className={pageCls}>
      <div className={toolbarCls}>
        <div className="flex flex-wrap items-center gap-2">
          <button onClick={handleOpenAdd} className={btnPrimary}>
            <Icon name="plus" /> Thêm mặt hàng
          </button>
          <button onClick={exportExcel} disabled={exporting || filteredProducts.length === 0} className={btnSecondary} title="Xuất toàn bộ danh sách theo bộ lọc hiện tại">
            <Icon name="download" /> {exporting ? 'Đang xuất...' : 'Xuất Excel'}
          </button>
          <button onClick={loadProducts} disabled={loading} title="Nạp lại" aria-label="Nạp lại" className={btnIcon}>
            <Icon name="refresh" />
          </button>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select value={selectedCategory} onChange={(e) => setSelectedCategory(e.target.value)} className={inputCls} aria-label="Danh mục">
            <option value="">Tất cả danh mục</option>
            {categories.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          <SearchInput value={search} onChange={setSearch} placeholder="Tên, mã, nhà cung cấp" className="w-56" />
        </div>
      </div>

      <KpiGrid cols={3}>
        <Kpi label={hasFilter ? 'Giá trị tồn, theo bộ lọc' : 'Giá trị tồn kho'} value={`${fmt(totalStockValue)} ₫`} hint={`${fmtQty(filteredProducts.length)} mặt hàng`} />
        <Kpi
          label="Sắp hết"
          value={stockStats.low}
          hint={stockFilter === 'low' ? 'Đang lọc, bấm để bỏ lọc' : 'Còn hàng nhưng dưới mức tối thiểu'}
          variant={stockStats.low > 0 ? 'warn' : 'plain'}
          active={stockFilter === 'low'}
          onClick={() => toggleStockFilter('low')}
        />
        <Kpi
          label="Hết hàng hoặc tồn âm"
          value={stockStats.out}
          hint={stockFilter === 'out' ? 'Đang lọc, bấm để bỏ lọc' : 'Tồn từ 0 trở xuống'}
          variant={stockStats.out > 0 ? 'danger' : 'plain'}
          active={stockFilter === 'out'}
          onClick={() => toggleStockFilter('out')}
        />
      </KpiGrid>

      <div className={tableWrapCls}>
        <table className="w-full text-left text-[13px] border-collapse">
          <thead className={theadCls}>
            <tr>
              <th className={`${thCls} md:pl-5`}>Tên hàng</th>
              <th className={`${thCls} w-32 text-right`}>Tồn kho</th>
              <th className={`${thCls} w-24 text-right hidden md:table-cell`}>Tối thiểu</th>
              <th className={`${thCls} w-28 text-right hidden md:table-cell`}>Giá vốn</th>
              <th className={`${thCls} w-32 text-right hidden md:table-cell`}>Giá trị tồn</th>
              <th className={`${thCls} hidden lg:table-cell`}>Nhà cung cấp</th>
              <th className={`${thCls} w-36 hidden 2xl:table-cell`}>Người tạo</th>
              <th className={`${thCls} w-36 hidden xl:table-cell`}>Người sửa</th>
              <th className={`${thCls} w-20`} aria-label="Thao tác" />
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {paginatedProducts.length === 0 ? (
              <tr>
                <td colSpan={9} className="p-8 text-center text-slate-500">
                  {loading ? (
                    <Spinner />
                  ) : (
                    <>
                      <p>Không có mặt hàng nào khớp.</p>
                      {hasFilter && (
                        <button onClick={clearFilters} className="mt-2 font-semibold text-[#1a0f07] underline underline-offset-2">
                          Bỏ bộ lọc
                        </button>
                      )}
                    </>
                  )}
                </td>
              </tr>
            ) : (
              paginatedProducts.map((p) => {
                const isOut = p.StockQty <= 0;
                const isLow = !isOut && p.MinStock > 0 && p.StockQty <= p.MinStock;
                return (
                  <tr key={p.Id} onDoubleClick={() => handleOpenEdit(p)} className="hover:bg-slate-50">
                    <td className={`${tdCls} md:pl-5`}>
                      <ItemName name={p.Name} code={p.Code} sub={p.Category} />
                    </td>
                    <td className={`${tdCls} text-right tabular-nums whitespace-nowrap`} title={isOut ? 'Hết hàng' : isLow ? 'Dưới mức tồn tối thiểu' : undefined}>
                      <span className={`font-bold ${isOut ? 'text-[#8c1d16]' : isLow ? 'px-1.5 py-0.5 rounded-md bg-[#ffe7c7] text-[#6b3a10]' : ''}`}>{fmtQty(p.StockQty)}</span> <span className="text-slate-600">{p.Unit || 'kg'}</span>
                      <span className="block md:hidden text-xs text-slate-500 mt-0.5">{fmt(p.CostPrice)} ₫</span>
                    </td>
                    <td className={`${tdCls} text-right tabular-nums text-slate-600 hidden md:table-cell`}>{p.MinStock ? fmtQty(p.MinStock) : ''}</td>
                    <td className={`${tdCls} text-right tabular-nums text-slate-600 hidden md:table-cell`}>{fmt(p.CostPrice)}</td>
                    <td className={`${tdCls} text-right tabular-nums hidden md:table-cell`}>{fmt(p.StockQty * p.CostPrice)}</td>
                    <td className={`${tdCls} truncate max-w-[12rem] text-slate-600 hidden lg:table-cell`}>{p.Supplier}</td>
                    <AuditCell by={p.CreatedBy} at={p.CreatedAt} className="hidden 2xl:table-cell" />
                    <AuditCell by={p.UpdatedBy} at={p.UpdatedAt} className="hidden xl:table-cell" />
                    <td className={`${tdCls} whitespace-nowrap text-right`}>
                      <button onClick={() => handleOpenEdit(p)} className={rowIconBtn} title="Sửa" aria-label={`Sửa ${p.Name}`}>
                        <Icon name="edit" />
                      </button>
                      <button onClick={() => handleDelete(p)} className={rowIconBtnDanger} title="Xoá" aria-label={`Xoá ${p.Name}`}>
                        <Icon name="trash" />
                      </button>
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
        {filteredProducts.length === 0
          ? '0 mặt hàng'
          : `${fmtQty((page - 1) * pageSize + 1)}–${fmtQty(Math.min(page * pageSize, filteredProducts.length))} trong ${fmtQty(filteredProducts.length)} mặt hàng`}
      </Pager>

      {modalOpen && (
        <Modal
          title={editingProduct ? 'Sửa mặt hàng' : 'Thêm mặt hàng'}
          subtitle={editingProduct ? `${editingProduct.Name} · đang tồn ${fmtQty(editingProduct.StockQty)} ${editingProduct.Unit || ''}` : 'Tồn kho tự tính từ tồn đầu kỳ và phiếu nhập, xuất'}
          onClose={() => setModalOpen(false)}
          footer={
            <>
              <button type="button" onClick={() => setModalOpen(false)} className={btnSecondary}>
                Huỷ
              </button>
              <button type="submit" form="product-form" className={btnPrimary}>
                Lưu mặt hàng
              </button>
            </>
          }
        >
        <form id="product-form" onSubmit={handleSave} className="p-5 space-y-4">
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={labelCls}>Mã sản phẩm</label>
              <input
                type="text"
                value={formData.Code || ''}
                onChange={(e) => setFormData({ ...formData, Code: e.target.value })}
                placeholder="VD: NL-BOTMI"
                className={`${fieldCls} tabular-nums`}
              />
            </div>
            <div>
              <label className={labelCls}>Danh mục</label>
              <select
                value={formData.Category || 'Nguyên liệu'}
                onChange={(e) => setFormData({ ...formData, Category: e.target.value })}
                className={fieldCls}
              >
                {Array.from(new Set(['Nguyên liệu', 'Vật liệu', 'Bánh tươi', 'Bánh khô', 'Khác', ...categories, formData.Category || 'Nguyên liệu'])).map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className={labelCls}>
              Tên hàng <span className="text-rose-600">*</span>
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
                Đơn vị tính <span className="text-rose-600">*</span>
              </label>
              <input
                type="text"
                list="commonUnitsList"
                required
                value={formData.Unit || ''}
                onChange={(e) => setFormData({ ...formData, Unit: e.target.value })}
                placeholder="kg, g, hộp..."
                className={fieldCls}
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
              
            </div>
            <div>
              <label className={labelCls}>Giá vốn (₫)</label>
              <DecimalInput
                min={0}
                value={formData.CostPrice || 0}
                onChange={(val) => setFormData({ ...formData, CostPrice: val })}
                className={`${fieldCls} text-right`}
                placeholder="0"
              />
            </div>
            <div>
              <label className={labelCls}>Tồn tối thiểu</label>
              <DecimalInput
                min={0}
                value={formData.MinStock || 0}
                onChange={(val) => setFormData({ ...formData, MinStock: val })}
                className={`${fieldCls} text-right`}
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
              className={textareaCls}
            />
          </div>
          </form>
        </Modal>
      )}
    </div>
  );
}

// Ô "Người tạo"/"Người sửa": tên + thời điểm. Dữ liệu cũ có thể trống (tạo trước khi ghi người thao tác)
// hoặc là 'system' (đồng bộ tự động / bản cũ chưa gửi người dùng)
function AuditCell({ by, at, className }: { by?: string; at?: string; className: string }) {
  const time = at ? new Date(at).toLocaleString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
  return (
    <td className={`${tdCls} leading-snug max-w-[9rem] ${className}`} title={[by, time].filter(Boolean).join(' · ')}>
      <span className="block truncate text-slate-600">{by === 'system' ? 'Hệ thống' : by}</span>
      {at && <span className="block text-xs text-slate-500 tabular-nums">{new Date(at).toLocaleDateString('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' })}</span>}
    </td>
  );
}
