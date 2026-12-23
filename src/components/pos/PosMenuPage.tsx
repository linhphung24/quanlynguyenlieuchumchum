'use client';

import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { PosMenuItem, PosMenuItemRecipe, Product, Recipe } from '@/types';
import { fmtPrice, fmtNum, parseDecimal } from '@/lib/utils';
import { useApp } from '@/contexts/AppContext';
import { DecimalInput } from '@/components/shared/DecimalInput';
import PosMenuImportModal from './PosMenuImportModal';
import {
  Badge,
  Icon,
  Kpi,
  KpiGrid,
  Modal,
  SearchInput,
  Spinner,
  btnDanger,
  btnPrimary,
  btnSecondary,
  fieldCls,
  inputCls,
  labelCls,
  pageCls,
  rowIconBtn,
  rowIconBtnDanger,
  tdCls,
  textareaCls,
  thCls,
  theadCls,
  toolbarCls,
} from '@/components/shared/ui';

const COMMON_UNITS = ['ly', 'cốc', 'cái', 'ổ', 'miếng', 'hộp', 'hũ', 'phần', 'set'];
const DEFAULT_CATEGORIES = [
  'Cà phê',
  'Trà & Trà sữa',
  'Nước ép',
  'Bánh tươi & Mì',
  'Bánh ngọt',
  'Bánh kem',
  'Đồ ăn vặt',
  'Khác',
];

export default function PosMenuPage() {
  const { toast, user, hasPermission } = useApp();

  const isSalesStaff = user?.Role === 'staff' || user?.Role === 'banhang';
  const canCreate = !isSalesStaff && hasPermission('Menu_POSMenu', 'create');
  const canEdit = !isSalesStaff && hasPermission('Menu_POSMenu', 'edit');
  const canDelete = !isSalesStaff && hasPermission('Menu_POSMenu', 'delete');

  // State
  const [items, setItems] = useState<PosMenuItem[]>([]);
  const [categories, setCategories] = useState<string[]>([]);
  const [warehouseProducts, setWarehouseProducts] = useState<Product[]>([]);
  const [recipesTemplates, setRecipesTemplates] = useState<Recipe[]>([]);
  const [loading, setLoading] = useState(true);

  // Filters
  const [search, setSearch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('Tất cả');
  const [recipeFilter, setRecipeFilter] = useState<'all' | 'has_recipe' | 'no_recipe'>('all');

  // Modal State
  const [modalOpen, setModalOpen] = useState(false);
  const [isImportModalOpen, setIsImportModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<PosMenuItem | null>(null);
  const [activeTab, setActiveTab] = useState<'info' | 'recipe'>('info');

  // Form State
  const [formName, setFormName] = useState('');
  const [formCode, setFormCode] = useState('');
  const [formBarcode, setFormBarcode] = useState('');
  const [formCategory, setFormCategory] = useState('Bánh ngọt');
  const [formUnit, setFormUnit] = useState('cái');
  const [formPrice, setFormPrice] = useState<number>(0);
  const [formCostPrice, setFormCostPrice] = useState<number>(0);
  const [formDescription, setFormDescription] = useState('');
  const [formIsActive, setFormIsActive] = useState(true);
  const [formRecipes, setFormRecipes] = useState<PosMenuItemRecipe[]>([]);
  const [saving, setSaving] = useState(false);

  // Quick view BOM popover item
  const [viewingBomItem, setViewingBomItem] = useState<PosMenuItem | null>(null);

  // Clear all menu items
  const handleClearAllMenu = async () => {
    if (items.length === 0) return;
    if (
      !confirm(
        `CẢNH BÁO QUAN TRỌNG:\nBạn có chắc chắn muốn XÓA TOÀN BỘ ${items.length} món trong Menu bán hàng không?\n\nThao tác này sẽ xóa sạch danh sách món và toàn bộ công thức định mức liên quan!`
      )
    ) {
      return;
    }

    try {
      setLoading(true);
      const res = await fetch('/api/pos/menu', { method: 'DELETE' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Xóa menu thất bại');
      toast(data.message || 'Đã xóa toàn bộ menu bán hàng thành công.', 'success');
      await loadMenu();
    } catch (err: any) {
      toast(err.message, 'error');
    } finally {
      setLoading(false);
    }
  };

  // Load menu items
  const loadMenu = useCallback(async () => {
    try {
      setLoading(true);
      const res = await fetch('/api/pos/menu');
      if (res.ok) {
        const data = await res.json();
        setItems(data.items || []);
        if (data.categories && data.categories.length > 0) {
          // Merge unique categories with default categories
          const combined = Array.from(new Set([...data.categories, ...DEFAULT_CATEGORIES]));
          setCategories(combined);
        } else {
          setCategories(DEFAULT_CATEGORIES);
        }
      }
    } catch (err) {
      console.error('Failed to load menu items:', err);
    } finally {
      setLoading(false);
    }
  }, []);

  // Load warehouse products & recipes templates for BOM mapping
  useEffect(() => {
    loadMenu();

    fetch('/api/products')
      .then((r) => r.json())
      .then((d) => setWarehouseProducts(d.products || []))
      .catch((e) => console.error(e));

    fetch('/api/recipes')
      .then((r) => r.json())
      .then((d) => setRecipesTemplates(d.recipes || []))
      .catch((e) => console.error(e));
  }, [loadMenu]);

  // Filtered menu items
  const filteredItems = useMemo(() => {
    return items.filter((item) => {
      const matchCat = selectedCategory === 'Tất cả' || item.Category === selectedCategory;
      const matchSearch =
        !search ||
        item.Name.toLowerCase().includes(search.toLowerCase()) ||
        item.Code.toLowerCase().includes(search.toLowerCase());
      const hasRecipe = (item.RecipeCount || 0) > 0;
      const matchRecipe =
        recipeFilter === 'all' ||
        (recipeFilter === 'has_recipe' && hasRecipe) ||
        (recipeFilter === 'no_recipe' && !hasRecipe);
      return matchCat && matchSearch && matchRecipe;
    });
  }, [items, selectedCategory, search, recipeFilter]);

  // Stats
  const totalCount = items.length;
  const activeCount = items.filter((i) => i.IsActive).length;
  const withBomCount = items.filter((i) => (i.RecipeCount || 0) > 0).length;
  const noBomCount = totalCount - withBomCount;

  // Open modal for Create
  const handleOpenCreate = () => {
    setEditingItem(null);
    setFormName('');
    const randomCode = 'MN-' + Math.floor(1000 + Math.random() * 9000);
    setFormCode(randomCode);
    setFormBarcode('');
    setFormCategory('Bánh ngọt');
    setFormUnit('cái');
    setFormPrice(35000);
    setFormCostPrice(0);
    setFormDescription('');
    setFormIsActive(true);
    setFormRecipes([]);
    setActiveTab('info');
    setModalOpen(true);
  };

  // Open modal for Edit
  const handleOpenEdit = async (item: PosMenuItem) => {
    setEditingItem(item);
    setFormName(item.Name);
    setFormCode(item.Code);
    setFormBarcode(item.Barcode || '');
    setFormCategory(item.Category);
    setFormUnit(item.Unit);
    setFormPrice(item.Price);
    setFormCostPrice(item.CostPrice);
    setFormDescription(item.Description || '');
    setFormIsActive(item.IsActive);
    setActiveTab('info');

    // Fetch full recipes details for this item
    try {
      const res = await fetch(`/api/pos/menu/${item.Id}`);
      if (res.ok) {
        const data = await res.json();
        setFormRecipes(data.item?.Recipes || []);
      } else {
        setFormRecipes([]);
      }
    } catch {
      setFormRecipes([]);
    }

    setModalOpen(true);
  };

  // Toggle active status
  const handleToggleActive = async (item: PosMenuItem, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!canEdit) {
      toast('Bạn không có quyền thay đổi trạng thái kinh doanh của món!', 'error');
      return;
    }
    try {
      const res = await fetch(`/api/pos/menu/${item.Id}`, {
        method: 'PUT',
        headers: {
          'Content-Type': 'application/json',
          'x-user': encodeURIComponent(user?.FullName || user?.Username || 'staff'),
          'x-user-role': encodeURIComponent(user?.Role || 'staff'),
        },
        body: JSON.stringify({ toggleActive: true, isActive: !item.IsActive }),
      });
      if (res.ok) {
        setItems((prev) =>
          prev.map((i) => (i.Id === item.Id ? { ...i, IsActive: !item.IsActive } : i))
        );
        toast(`${!item.IsActive ? 'Đã bật' : 'Đã tạm ngưng'} kinh doanh món: ${item.Name}`, 'success');
      } else {
        const data = await res.json();
        toast(data.error || 'Lỗi cập nhật trạng thái món', 'error');
      }
    } catch {
      toast('Lỗi cập nhật trạng thái món', 'error');
    }
  };

  // Delete item
  const handleDeleteItem = async (item: PosMenuItem, e: React.MouseEvent) => {
    e.stopPropagation();
    if (!canDelete) {
      toast('Bạn không có quyền xóa món khỏi Menu!', 'error');
      return;
    }
    if (!confirm(`Bạn có chắc chắn muốn xóa món "${item.Name}" khỏi Menu?`)) return;

    try {
      const res = await fetch(`/api/pos/menu/${item.Id}`, {
        method: 'DELETE',
        headers: {
          'x-user': encodeURIComponent(user?.FullName || user?.Username || 'staff'),
          'x-user-role': encodeURIComponent(user?.Role || 'staff'),
        },
      });
      if (res.ok) {
        setItems((prev) => prev.filter((i) => i.Id !== item.Id));
        toast(`Đã xóa món ${item.Name}`, 'success');
      } else {
        const data = await res.json();
        toast(data.error || 'Lỗi khi xóa món', 'error');
      }
    } catch {
      toast('Lỗi máy chủ khi xóa món', 'error');
    }
  };

  // Calculate BOM sum cost
  const bomEstimatedCost = useMemo(() => {
    return formRecipes.reduce((sum, r) => {
      const amt = Number(r.Amount) || 0;
      const p = Number(r.CostPrice) || 0;
      return sum + amt * p;
    }, 0);
  }, [formRecipes]);

  // Handle adding an ingredient row to BOM
  const handleAddRecipeRow = () => {
    // Pick first warehouse product as default
    const firstProd = warehouseProducts[0];
    setFormRecipes((prev) => [
      ...prev,
      {
        ProductId: firstProd?.Id || null,
        ProductName: firstProd?.Name || '',
        Amount: 0.05,
        Unit: firstProd?.Unit || 'kg',
        CostPrice: firstProd?.CostPrice || 0,
        Note: '',
      },
    ]);
  };

  // Handle changing warehouse product for a recipe row
  const handleRecipeProductChange = (index: number, prodName: string) => {
    const prod = warehouseProducts.find(
      (p) => p.Name.toLowerCase() === prodName.trim().toLowerCase()
    );
    setFormRecipes((prev) => {
      const next = [...prev];
      next[index] = {
        ...next[index],
        ProductId: prod?.Id || null,
        ProductName: prodName,
        Unit: prod?.Unit || next[index].Unit || 'kg',
        CostPrice: prod?.CostPrice || 0,
      };
      return next;
    });
  };

  // Update recipe row amount or note
  const handleUpdateRecipeRow = (
    index: number,
    field: keyof PosMenuItemRecipe,
    value: any
  ) => {
    setFormRecipes((prev) => {
      const next = [...prev];
      next[index] = {
        ...next[index],
        [field]: value,
      };
      return next;
    });
  };

  // Remove recipe row
  const handleRemoveRecipeRow = (index: number) => {
    setFormRecipes((prev) => prev.filter((_, i) => i !== index));
  };

  // Import ingredients from existing Recipe template
  const handleImportFromRecipeTemplate = async (templateId: number) => {
    if (!templateId) return;
    try {
      const res = await fetch(`/api/recipes/${templateId}/ingredients`);
      if (res.ok) {
        const data = await res.json();
        const tpl = recipesTemplates.find((r) => r.Id === templateId);
        const baseYield = tpl?.BaseYield || 1;

        if (data.ingredients && data.ingredients.length > 0) {
          const imported: PosMenuItemRecipe[] = data.ingredients.map((ing: any) => {
            const prod = warehouseProducts.find(
              (p) => p.Name.toLowerCase() === (ing.ProductName || '').toLowerCase()
            );
            // Amount per 1 unit = Amount / baseYield
            const perUnitAmount = Number(((ing.Amount || 0) / baseYield).toFixed(4));
            return {
              ProductId: prod?.Id || null,
              ProductName: ing.ProductName,
              Amount: perUnitAmount,
              Unit: ing.Unit || prod?.Unit || 'g',
              CostPrice: prod?.CostPrice || ing.Price || 0,
              Note: `Công thức: ${tpl?.Name}`,
            };
          });

          setFormRecipes(imported);
          toast(
            `Đã nạp ${imported.length} nguyên liệu từ công thức "${tpl?.Name}" (quy đổi theo 1 ${formUnit})`,
            'success'
          );
        }
      }
    } catch (e) {
      toast('Lỗi khi nạp công thức mẫu', 'error');
    }
  };

  // Save item & recipes
  const handleSaveItem = async () => {
    if (!formName.trim()) {
      toast('Vui lòng nhập tên món!', 'error');
      return;
    }
    if (formPrice < 0) {
      toast('Giá bán không được âm!', 'error');
      return;
    }

    setSaving(true);
    try {
      const payload = {
        item: {
          Id: editingItem?.Id || 0,
          Code: formCode.trim() || undefined,
          Barcode: formBarcode.trim() || undefined,
          Name: formName.trim(),
          Category: formCategory.trim() || 'Khác',
          Unit: formUnit.trim() || 'cái',
          Price: formPrice,
          CostPrice: bomEstimatedCost > 0 ? Math.round(bomEstimatedCost) : formCostPrice,
          Description: formDescription.trim(),
          IsActive: formIsActive,
        },
        recipes: formRecipes.filter((r) => r.ProductName && Number(r.Amount) > 0),
      };

      const url = editingItem ? `/api/pos/menu/${editingItem.Id}` : '/api/pos/menu';
      const method = editingItem ? 'PUT' : 'POST';

      if (editingItem && !canEdit) {
        toast('Bạn không có quyền chỉnh sửa món!', 'error');
        return;
      }
      if (!editingItem && !canCreate) {
        toast('Bạn không có quyền tạo món mới!', 'error');
        return;
      }

      const res = await fetch(url, {
        method,
        headers: {
          'Content-Type': 'application/json',
          'x-user': encodeURIComponent(user?.FullName || user?.Username || 'staff'),
          'x-user-role': encodeURIComponent(user?.Role || 'staff'),
        },
        body: JSON.stringify(payload),
      });

      const data = await res.json();
      if (!res.ok) {
        toast(data.error || 'Lỗi lưu món', 'error');
        return;
      }

      toast(
        editingItem
          ? `Đã cập nhật món "${formName}" thành công!`
          : `Đã thêm món "${formName}" vào Menu thành công!`,
        'success'
      );

      setModalOpen(false);
      loadMenu();
    } catch {
      toast('Lỗi kết nối khi lưu món', 'error');
    } finally {
      setSaving(false);
    }
  };

  // Quick view BOM
  const handleOpenViewBom = async (item: PosMenuItem, e: React.MouseEvent) => {
    e.stopPropagation();
    try {
      const res = await fetch(`/api/pos/menu/${item.Id}`);
      if (res.ok) {
        const data = await res.json();
        setViewingBomItem(data.item);
      }
    } catch (err) {
      console.error(err);
    }
  };

  const tabCls = (active: boolean) =>
    `py-2.5 text-[13px] font-semibold whitespace-nowrap border-b-2 flex items-center gap-1.5 transition-colors ${
      active ? 'border-[#1a0f07] text-[#1a0f07]' : 'border-transparent text-slate-500 hover:text-slate-800'
    }`;
  const catChipCls = (active: boolean) =>
    `h-9 px-3 rounded-lg text-[13px] font-semibold whitespace-nowrap flex items-center gap-1.5 border transition-colors ${
      active ? 'bg-[#1a0f07] border-[#1a0f07] text-white' : 'bg-white border-[#d6c7b6] text-[#1a0f07] hover:bg-[#f7f2ec]'
    }`;

  return (
    <div className={pageCls}>
      {/* Toolbar */}
      <div className={toolbarCls}>
        <div className="flex flex-wrap items-center gap-2">
          {canCreate && (
            <button type="button" onClick={handleOpenCreate} className={btnPrimary}>
              <Icon name="plus" />
              Thêm món
            </button>
          )}
          {canCreate && (
            <button type="button" onClick={() => setIsImportModalOpen(true)} className={btnSecondary}>
              <Icon name="import" />
              Nhập từ Excel
            </button>
          )}
          {canDelete && items.length > 0 && (
            <button type="button" onClick={handleClearAllMenu} title="Xoá toàn bộ món trong Menu hiện tại" className={btnDanger}>
              <Icon name="trash" />
              Xoá hết menu
            </button>
          )}
          {isSalesStaff && <Badge tone="amber">Chỉ xem thực đơn (nhân viên bán hàng)</Badge>}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <select value={recipeFilter} onChange={(e) => setRecipeFilter(e.target.value as any)} className={inputCls}>
            <option value="all">Tất cả định mức</option>
            <option value="has_recipe">Đã có định mức NVL</option>
            <option value="no_recipe">Chưa có định mức</option>
          </select>
          <SearchInput value={search} onChange={setSearch} placeholder="Tìm tên món, mã món..." />
        </div>
      </div>

      {/* KPI */}
      <KpiGrid cols={4}>
        <Kpi label="Tổng số món" value={totalCount} />
        <Kpi label="Đang bán" value={activeCount} tone="text-emerald-700" />
        <Kpi
          label="Đã có định mức"
          value={withBomCount}
          active={recipeFilter === 'has_recipe'}
          onClick={() => setRecipeFilter(recipeFilter === 'has_recipe' ? 'all' : 'has_recipe')}
        />
        <Kpi
          label="Chưa có định mức"
          value={noBomCount}
          tone={noBomCount > 0 ? 'text-[#a35f2c]' : 'text-slate-900'}
          active={recipeFilter === 'no_recipe'}
          onClick={() => setRecipeFilter(recipeFilter === 'no_recipe' ? 'all' : 'no_recipe')}
        />
      </KpiGrid>

      {/* Nhóm món */}
      <div className="shrink-0 px-4 md:px-5 pb-3 flex items-center gap-1.5 overflow-x-auto [scrollbar-width:none]">
        <button onClick={() => setSelectedCategory('Tất cả')} className={catChipCls(selectedCategory === 'Tất cả')}>
          Tất cả <span className="text-xs opacity-70">({items.length})</span>
        </button>
        {categories.map((cat) => {
          const countInCat = items.filter((i) => i.Category === cat).length;
          return (
            <button key={cat} onClick={() => setSelectedCategory(cat)} className={catChipCls(selectedCategory === cat)}>
              {cat} <span className="text-xs opacity-70">({countInCat})</span>
            </button>
          );
        })}
      </div>

      {/* Danh sách món */}
      <div className="flex-none md:flex-1 md:overflow-y-auto px-4 md:px-5 pb-5 custom-scrollbar">
        {loading ? (
          <div className="h-64 flex items-center justify-center text-xs">
            <Spinner label="Đang tải menu bánh & đồ uống..." />
          </div>
        ) : items.length === 0 ? (
          <div className="h-72 bg-white rounded-lg border border-dashed border-slate-300 flex flex-col items-center justify-center p-8 text-center">
            <span className="text-slate-300 mb-2">
              <Icon name="cake" size={36} />
            </span>
            <h3 className="text-sm font-semibold text-slate-800">Chưa có món nào trong Menu bán hàng</h3>
            <p className="text-xs text-slate-500 mt-1.5 max-w-md leading-relaxed">
              Nhập nhanh danh mục bánh và đồ uống từ file Excel mẫu hoặc thêm từng món.
            </p>
            {canCreate && (
              <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                <button onClick={() => setIsImportModalOpen(true)} className={btnPrimary}>
                  <Icon name="import" />
                  Nhập menu từ Excel
                </button>
                <button onClick={handleOpenCreate} className={btnSecondary}>
                  <Icon name="plus" />
                  Thêm món
                </button>
              </div>
            )}
          </div>
        ) : filteredItems.length === 0 ? (
          <div className="h-56 bg-white rounded-lg border border-slate-200 flex flex-col items-center justify-center p-8 text-center">
            <h3 className="text-sm font-semibold text-slate-800">Không tìm thấy món nào phù hợp</h3>
            <p className="text-xs text-slate-500 mt-1 max-w-sm">Thử từ khoá khác hoặc bỏ bớt bộ lọc.</p>
            {canCreate && (
              <button onClick={handleOpenCreate} className={`${btnSecondary} mt-4`}>
                <Icon name="plus" />
                Thêm món
              </button>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5 gap-3">
            {filteredItems.map((item) => {
              const hasRecipe = (item.RecipeCount || 0) > 0;
              const grossProfit = item.Price - item.CostPrice;
              const marginPercent = item.Price > 0 ? Math.round((grossProfit / item.Price) * 100) : 0;

              return (
                <div
                  key={item.Id}
                  onClick={(e) => {
                    if (canEdit) {
                      handleOpenEdit(item);
                    } else {
                      handleOpenViewBom(item, e);
                    }
                  }}
                  className={`bg-white rounded-2xl border transition-colors cursor-pointer flex flex-col justify-between overflow-hidden group ${
                    !item.IsActive ? 'border-transparent opacity-60' : 'border-transparent hover:border-[#1a0f07]'
                  }`}
                >
                  <div className="p-3 pb-2">
                    <div className="flex items-start justify-between gap-2">
                      <span className="text-xs text-[#7a6656] truncate">{item.Category}</span>
                      {canEdit ? (
                        <button
                          onClick={(e) => handleToggleActive(item, e)}
                          title={item.IsActive ? 'Đang bán (bấm để tạm ngưng)' : 'Tạm ngưng (bấm để bán)'}
                        >
                          <Badge tone={item.IsActive ? 'green' : 'red'}>{item.IsActive ? 'Đang bán' : 'Tạm ngưng'}</Badge>
                        </button>
                      ) : (
                        <Badge tone={item.IsActive ? 'green' : 'red'}>{item.IsActive ? 'Đang bán' : 'Tạm ngưng'}</Badge>
                      )}
                    </div>

                    <h3 className="font-bold text-[#1a0f07] text-sm mt-1 line-clamp-2">{item.Name}</h3>
                    <div className="flex items-center gap-1.5 text-xs tabular-nums text-slate-400 mt-0.5 flex-wrap">
                      <span>{item.Code}</span>
                      {item.Barcode && (
                        <span className="inline-flex items-center gap-1 text-slate-500" title={`Mã vạch: ${item.Barcode}`}>
                          <Icon name="scan" size={11} />
                          {item.Barcode}
                        </span>
                      )}
                    </div>

                    {item.Description && (
                      <p className="text-xs text-slate-500 mt-1 line-clamp-2 leading-relaxed">{item.Description}</p>
                    )}
                  </div>

                  <div className="px-3 py-2 border-t border-slate-100">
                    <div className="flex items-baseline justify-between mb-1.5">
                      <div>
                        <span className="text-xs text-[#7a6656] block">Giá bán</span>
                        <span className="text-sm font-semibold text-slate-900 tabular-nums">{fmtPrice(item.Price)}</span>
                        <span className="text-xs text-slate-400 ml-1">/{item.Unit}</span>
                      </div>
                      <div className="text-right">
                        <span className="text-xs text-[#7a6656] block">Giá vốn</span>
                        <span className="text-xs text-slate-700 tabular-nums">
                          {item.CostPrice > 0 ? fmtPrice(item.CostPrice) : 'Chưa có'}
                        </span>
                        {item.Price > 0 && item.CostPrice > 0 && (
                          <span className="text-xs text-slate-500 block">Lãi ~{marginPercent}%</span>
                        )}
                      </div>
                    </div>

                    <div className="pt-1.5 border-t border-slate-100 flex items-center justify-between text-xs">
                      {hasRecipe ? (
                        <button
                          onClick={(e) => handleOpenViewBom(item, e)}
                          className="text-xs text-slate-600 hover:text-[#a35f2c] hover:underline"
                          title="Xem nhanh các nguyên liệu trong định mức"
                        >
                          {item.RecipeCount} NVL định mức
                        </button>
                      ) : (
                        <span className="text-xs text-[#a35f2c]">Chưa có định mức</span>
                      )}

                      <div className="flex items-center gap-0.5">
                        {canEdit && (
                          <button
                            onClick={(e) => {
                              e.stopPropagation();
                              handleOpenEdit(item);
                            }}
                            className={rowIconBtn}
                            title="Sửa món & định mức"
                          >
                            <Icon name="edit" />
                          </button>
                        )}
                        {canDelete && (
                          <button onClick={(e) => handleDeleteItem(item, e)} className={rowIconBtnDanger} title="Xoá món khỏi menu">
                            <Icon name="trash" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* XEM NHANH ĐỊNH MỨC */}
      {viewingBomItem && (
        <Modal
          title={`Định mức nguyên liệu: ${viewingBomItem.Name}`}
          subtitle={`Mã món: ${viewingBomItem.Code} · ĐVT: ${viewingBomItem.Unit}`}
          onClose={() => setViewingBomItem(null)}
          footer={
            <>
              {canEdit && (
                <button
                  onClick={() => {
                    const it = viewingBomItem;
                    setViewingBomItem(null);
                    handleOpenEdit(it);
                  }}
                  className={btnPrimary}
                >
                  <Icon name="edit" />
                  Sửa định mức
                </button>
              )}
              <button onClick={() => setViewingBomItem(null)} className={btnSecondary}>
                Đóng
              </button>
            </>
          }
        >
          <div className="p-5">
            <p className="text-xs text-slate-600 mb-3">
              Giá vốn <strong>1 {viewingBomItem.Unit}</strong> món này tính từ các nguyên liệu sau (chỉ để tính giá vốn, POS
              không trừ kho nguyên liệu):
            </p>
            <div className="border border-slate-200 rounded-md overflow-hidden">
              <table className="w-full text-left text-xs">
                <thead className={theadCls}>
                  <tr>
                    <th className={thCls}>Nguyên liệu kho</th>
                    <th className={`${thCls} text-right`}>Định mức/món</th>
                    <th className={`${thCls} text-center`}>ĐVT</th>
                    <th className={`${thCls} text-right`}>Đơn giá vốn</th>
                    <th className={`${thCls} text-right`}>Thành tiền</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {(viewingBomItem.Recipes || []).map((r, idx) => {
                    const cost = (Number(r.Amount) || 0) * (Number(r.CostPrice) || 0);
                    return (
                      <tr key={idx}>
                        <td className={`${tdCls} text-slate-800`}>{r.ProductName}</td>
                        <td className={`${tdCls} text-right tabular-nums font-semibold`}>{fmtNum(r.Amount)}</td>
                        <td className={`${tdCls} text-center text-slate-500`}>{r.Unit}</td>
                        <td className={`${tdCls} text-right tabular-nums text-slate-600`}>{fmtPrice(r.CostPrice || 0)}</td>
                        <td className={`${tdCls} text-right tabular-nums text-slate-800`}>{fmtPrice(cost)}</td>
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot className="border-t border-slate-200 bg-slate-50">
                  <tr>
                    <td colSpan={4} className={`${tdCls} text-right text-slate-600`}>
                      Tổng giá vốn NVL
                    </td>
                    <td className={`${tdCls} text-right tabular-nums font-semibold text-slate-900`}>
                      {fmtPrice(viewingBomItem.CostPrice)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </div>
        </Modal>
      )}

      {/* THÊM / SỬA MÓN */}
      {modalOpen && (
        <Modal
          title={editingItem ? `Sửa món: ${editingItem.Name}` : 'Thêm món vào Menu'}
          subtitle="Thông tin bán hàng và định mức nguyên vật liệu để tính giá vốn"
          onClose={() => setModalOpen(false)}
          width="max-w-3xl"
          footer={
            <div className="w-full flex items-center justify-between gap-3">
              <span className="hidden sm:inline text-xs text-slate-500">
                {activeTab === 'info' ? (
                  <>
                    Tab <strong>Định mức NVL</strong> để cấu hình nguyên liệu và giá vốn món
                  </>
                ) : (
                  <>
                    Tổng chi phí nguyên liệu: <strong className="tabular-nums text-slate-800">{fmtPrice(bomEstimatedCost)}</strong>
                  </>
                )}
              </span>
              <div className="flex items-center gap-2">
                <button type="button" onClick={() => setModalOpen(false)} className={btnSecondary}>
                  Huỷ
                </button>
                <button type="button" onClick={handleSaveItem} disabled={saving} className={btnPrimary}>
                  <Icon name="save" />
                  {saving ? 'Đang lưu...' : editingItem ? 'Lưu thay đổi' : 'Thêm vào Menu'}
                </button>
              </div>
            </div>
          }
        >
          {/* Tabs */}
          <div className="flex border-b border-slate-200 px-5 gap-5">
            <button onClick={() => setActiveTab('info')} className={tabCls(activeTab === 'info')}>
              Thông tin món
            </button>
            <button onClick={() => setActiveTab('recipe')} className={tabCls(activeTab === 'recipe')}>
              Định mức NVL (BOM)
              {formRecipes.length > 0 && <Badge>{formRecipes.length}</Badge>}
            </button>
          </div>

          <div className="p-5">
            {activeTab === 'info' ? (
              <div className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                  <div className="sm:col-span-6">
                    <label className={labelCls}>
                      Tên món bánh / đồ uống <span className="text-rose-500">*</span>
                    </label>
                    <input
                      type="text"
                      value={formName}
                      onChange={(e) => setFormName(e.target.value)}
                      placeholder="Ví dụ: Cà phê muối, Bánh Croissant..."
                      className={`${fieldCls} font-semibold`}
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <label className={labelCls}>Mã món</label>
                    <input
                      type="text"
                      value={formCode}
                      onChange={(e) => setFormCode(e.target.value.toUpperCase())}
                      placeholder="DU_CAFE_MUOI"
                      className={`${fieldCls} tabular-nums`}
                    />
                  </div>
                  <div className="sm:col-span-3">
                    <label className={`${labelCls} flex items-center justify-between`}>
                      <span>Mã vạch</span>
                      <button
                        type="button"
                        onClick={() => {
                          const randomEan = '893' + Math.floor(1000000000 + Math.random() * 9000000000);
                          setFormBarcode(randomEan);
                        }}
                        title="Tạo mã vạch ngẫu nhiên"
                        className="text-xs text-[#a35f2c] hover:underline"
                      >
                        Tạo mã
                      </button>
                    </label>
                    <input
                      type="text"
                      value={formBarcode}
                      onChange={(e) => setFormBarcode(e.target.value.trim())}
                      placeholder="Quét mã hoặc nhập..."
                      className={`${fieldCls} tabular-nums`}
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
                  <div>
                    <label className={labelCls}>Nhóm món</label>
                    <input
                      list="category-suggestions"
                      value={formCategory}
                      onChange={(e) => setFormCategory(e.target.value)}
                      placeholder="Chọn hoặc nhập nhóm..."
                      className={fieldCls}
                    />
                    <datalist id="category-suggestions">
                      {categories.map((c) => (
                        <option key={c} value={c} />
                      ))}
                    </datalist>
                  </div>
                  <div>
                    <label className={labelCls}>Đơn vị tính</label>
                    <input
                      list="unit-suggestions"
                      value={formUnit}
                      onChange={(e) => setFormUnit(e.target.value)}
                      placeholder="ly, cái, ổ..."
                      className={fieldCls}
                    />
                    <datalist id="unit-suggestions">
                      {COMMON_UNITS.map((u) => (
                        <option key={u} value={u} />
                      ))}
                    </datalist>
                  </div>
                  <div>
                    <label className={labelCls}>
                      Giá bán (₫) <span className="text-rose-500">*</span>
                    </label>
                    <DecimalInput
                      value={formPrice}
                      onChange={(val) => setFormPrice(val || 0)}
                      className={`${fieldCls} tabular-nums font-semibold text-right`}
                    />
                  </div>
                  <div>
                    <label className={labelCls}>Giá vốn ước tính (₫)</label>
                    <DecimalInput
                      value={bomEstimatedCost > 0 ? Math.round(bomEstimatedCost) : formCostPrice}
                      onChange={(val) => setFormCostPrice(val || 0)}
                      disabled={bomEstimatedCost > 0}
                      className={`${fieldCls} tabular-nums text-right`}
                    />
                    {bomEstimatedCost > 0 && (
                      <span className="text-xs text-slate-500 block mt-0.5">Tự tính từ định mức BOM</span>
                    )}
                  </div>
                </div>

                <div>
                  <label className={labelCls}>Mô tả / thành phần nổi bật</label>
                  <textarea
                    rows={2}
                    value={formDescription}
                    onChange={(e) => setFormDescription(e.target.value)}
                    placeholder="Hương vị, topping, hướng dẫn pha chế hoặc lưu ý..."
                    className={textareaCls}
                  />
                </div>

                <label className="flex items-center gap-2 text-xs text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={formIsActive}
                    onChange={(e) => setFormIsActive(e.target.checked)}
                    className="w-4 h-4 rounded accent-[#c8773a]"
                  />
                  Đang bán món này trên Menu POS
                </label>
              </div>
            ) : (
              <div className="space-y-3">
                <p className="text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-md px-3 py-2 leading-relaxed">
                  Giá vốn <strong>{formName || 'món'}</strong> = Σ (định mức × giá vốn NVL trong kho). Bán hàng POS{' '}
                  <strong>không</strong> trừ kho nguyên liệu. Xuất NVL cho sản xuất lập bằng phiếu xuất kho ở phân hệ Kho.
                </p>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-slate-500">Nạp nhanh từ</span>
                    <select
                      onChange={(e) => handleImportFromRecipeTemplate(Number(e.target.value))}
                      defaultValue=""
                      className={inputCls}
                    >
                      <option value="" disabled>
                        -- Chọn công thức bánh --
                      </option>
                      {recipesTemplates.map((r) => (
                        <option key={r.Id} value={r.Id}>
                          {r.Name} (Cơ sở: {r.BaseYield})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="flex items-center gap-2">
                    {formRecipes.length > 0 && (
                      <button type="button" onClick={() => setFormRecipes([])} className={btnDanger}>
                        Xoá hết định mức
                      </button>
                    )}
                    <button type="button" onClick={handleAddRecipeRow} className={btnSecondary}>
                      <Icon name="plus" />
                      Thêm nguyên liệu
                    </button>
                  </div>
                </div>

                {formRecipes.length === 0 ? (
                  <div className="border border-dashed border-slate-300 rounded-md p-8 text-center">
                    <h4 className="text-xs font-semibold text-slate-700">Món này chưa có định mức nguyên liệu</h4>
                    <p className="text-xs text-slate-500 mt-1 max-w-md mx-auto">
                      Không có định mức thì giá vốn món lấy theo số nhập tay ở tab Thông tin món (phù hợp với món mua sẵn bán
                      thẳng).
                    </p>
                    <button type="button" onClick={handleAddRecipeRow} className={`${btnSecondary} mt-3 mx-auto`}>
                      <Icon name="plus" />
                      Cấu hình định mức
                    </button>
                  </div>
                ) : (
                  <div className="border border-slate-200 rounded-md overflow-hidden">
                    <table className="w-full text-left text-xs">
                      <thead className={theadCls}>
                        <tr>
                          <th className={thCls}>Nguyên liệu trong kho</th>
                          <th className={`${thCls} w-32 text-right`}>Định mức / 1 {formUnit}</th>
                          <th className={`${thCls} w-20 text-center`}>ĐVT</th>
                          <th className={`${thCls} w-28 text-right`}>Đơn giá vốn</th>
                          <th className={`${thCls} w-28 text-right`}>Thành tiền</th>
                          <th className={`${thCls} w-10`}></th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {formRecipes.map((r, idx) => {
                          const lineCost = (Number(r.Amount) || 0) * (Number(r.CostPrice) || 0);
                          return (
                            <tr key={idx}>
                              <td className="px-3 py-1.5">
                                <input
                                  list={`warehouse-prod-list-${idx}`}
                                  value={r.ProductName}
                                  onChange={(e) => handleRecipeProductChange(idx, e.target.value)}
                                  placeholder="Gõ tìm nguyên liệu kho..."
                                  className={fieldCls}
                                />
                                <datalist id={`warehouse-prod-list-${idx}`}>
                                  {warehouseProducts.map((p) => (
                                    <option key={p.Id} value={p.Name}>
                                      {p.Code} - {p.Unit} - Giá: {fmtPrice(p.CostPrice)}
                                    </option>
                                  ))}
                                </datalist>
                              </td>
                              <td className="px-3 py-1.5 text-right">
                                <DecimalInput
                                  value={r.Amount}
                                  onChange={(val) => handleUpdateRecipeRow(idx, 'Amount', val)}
                                  step={0.01}
                                  min={0.0001}
                                  className={`${fieldCls} tabular-nums font-semibold text-right`}
                                />
                              </td>
                              <td className="px-3 py-1.5 text-center text-slate-600">{r.Unit}</td>
                              <td className="px-3 py-1.5 text-right tabular-nums text-slate-600">{fmtPrice(r.CostPrice || 0)}</td>
                              <td className="px-3 py-1.5 text-right tabular-nums text-slate-800">{fmtPrice(lineCost)}</td>
                              <td className="px-3 py-1.5 text-center">
                                <button
                                  type="button"
                                  onClick={() => handleRemoveRecipeRow(idx)}
                                  className={rowIconBtnDanger}
                                  title="Xoá dòng nguyên liệu này"
                                >
                                  <Icon name="x" />
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                      <tfoot className="border-t border-slate-200 bg-slate-50">
                        <tr>
                          <td className="px-3 py-2 text-slate-600">{formRecipes.length} nguyên liệu</td>
                          <td colSpan={3} className="px-3 py-2 text-right text-slate-500">
                            Giá vốn ước tính 1 {formUnit}
                          </td>
                          <td className="px-3 py-2 text-right tabular-nums font-semibold text-slate-900">
                            {fmtPrice(bomEstimatedCost)}
                          </td>
                          <td></td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                )}
              </div>
            )}
          </div>
        </Modal>
      )}

      {/* Import Menu Modal */}
      <PosMenuImportModal isOpen={isImportModalOpen} onClose={() => setIsImportModalOpen(false)} onSuccess={loadMenu} />
    </div>
  );
}
