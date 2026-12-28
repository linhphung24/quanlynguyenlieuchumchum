'use client';

import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { Recipe, RecipeIngredient, Product } from '@/types';
import { useApp } from '@/contexts/AppContext';
import { DecimalInput } from '@/components/shared/DecimalInput';
import {
  pageCls, toolbarCls, fieldCls, labelCls, btnPrimary, btnSecondary, btnDanger, btnIcon, theadCls, thCls, tdCls, tfootCls, rowIconBtnDanger, selectedRowCls,
  Icon, Modal, SearchInput, Spinner, fmtMoney, fmtQty,
} from '@/components/shared/ui';
import { fmtDate } from '@/lib/utils';

export default function RecipesPage() {
  const { hasPermission, toast } = useApp();
  const [recipes, setRecipes] = useState<Recipe[]>([]);
  const [selectedRecipe, setSelectedRecipe] = useState<Recipe | null>(null);
  const [ingredients, setIngredients] = useState<RecipeIngredient[]>([]);
  const [products, setProducts] = useState<Product[]>([]);

  // Modal
  const [modalOpen, setModalOpen] = useState(false);
  // Id công thức đang sửa, 0 = thêm mới. KHÔNG suy từ selectedRecipe: danh sách tự chọn dòng đầu
  // nên trước đây "Thêm công thức" lưu đè lên công thức đầu tiên.
  const [editingId, setEditingId] = useState(0);
  const [loading, setLoading] = useState(true);
  const [ingredientsOf, setIngredientsOf] = useState<number | null>(null);
  const [search, setSearch] = useState('');
  const [mobileDetail, setMobileDetail] = useState(false);
  const selectedIdRef = useRef<number | null>(null);
  selectedIdRef.current = selectedRecipe?.Id ?? null;
  const [recipeName, setRecipeName] = useState('');
  const [baseYield, setBaseYield] = useState(1);
  const [formIngredients, setFormIngredients] = useState<RecipeIngredient[]>([]);
  const [saving, setSaving] = useState(false);

  const loadRecipes = useCallback(async () => {
    try {
      const res = await fetch('/api/recipes');
      const data = await res.json();
      if (data.recipes) {
        setRecipes(data.recipes);
        if (data.recipes.length > 0) {
          const cur = data.recipes.find((r: Recipe) => r.Id === selectedIdRef.current);
          setSelectedRecipe(cur || data.recipes[0]);
        } else {
          setSelectedRecipe(null);
          setIngredients([]);
        }
      }
    } catch (err) {
      console.error(err);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadRecipes();
    fetch('/api/products')
      .then((r) => r.json())
      .then((d) => setProducts(d.products || []));
  }, [loadRecipes]);

  useEffect(() => {
    if (!selectedRecipe) {
      setIngredients([]);
      return;
    }
    let stale = false; // đã chọn công thức khác thì bỏ kết quả về muộn
    fetch(`/api/recipes/${selectedRecipe.Id}/ingredients`)
      .then((r) => r.json())
      .then((d) => {
        if (stale) return;
        setIngredients(d.ingredients || []);
        setIngredientsOf(selectedRecipe.Id);
      })
      .catch((err) => console.error(err));
    return () => {
      stale = true;
    };
  }, [selectedRecipe]);

  const handleOpenAdd = () => {
    setEditingId(0);
    setRecipeName('');
    setBaseYield(1);
    setFormIngredients([{ RecipeId: 0, ProductName: '', Amount: 100, Unit: 'g', Price: 0 }]);
    setModalOpen(true);
  };

  const handleOpenEdit = async (r: Recipe) => {
    setEditingId(r.Id);
    setRecipeName(r.Name);
    setBaseYield(r.BaseYield);
    try {
      const res = await fetch(`/api/recipes/${r.Id}/ingredients`);
      const d = await res.json();
      setFormIngredients(
        d.ingredients && d.ingredients.length > 0
          ? d.ingredients
          : [{ RecipeId: r.Id, ProductName: '', Amount: 100, Unit: 'g', Price: 0 }]
      );
    } catch {
      setFormIngredients([{ RecipeId: r.Id, ProductName: '', Amount: 100, Unit: 'g', Price: 0 }]);
    }
    setModalOpen(true);
  };

  const handleAddIngredientRow = () => {
    setFormIngredients([
      ...formIngredients,
      { RecipeId: editingId, ProductName: '', Amount: 100, Unit: 'g', Price: 0 },
    ]);
  };

  const handleRemoveIngredientRow = (idx: number) => {
    if (formIngredients.length <= 1) return;
    setFormIngredients(formIngredients.filter((_, i) => i !== idx));
  };

  const handleProductSelect = (idx: number, name: string) => {
    const prod = products.find((p) => p.Name.toLowerCase() === name.toLowerCase());
    const next = [...formIngredients];
    next[idx] = {
      ...next[idx],
      ProductName: name,
      Unit: prod?.Unit || next[idx].Unit || 'kg',
      Price: prod?.CostPrice || 0,
    };
    setFormIngredients(next);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!recipeName.trim()) {
      alert('Tên công thức không được để trống.');
      return;
    }

    const valid = formIngredients
      .filter((i) => i.ProductName.trim() && i.Amount > 0)
      .map((i) => {
        const prod = products.find(
          (p) => p.Name.toLowerCase() === i.ProductName.trim().toLowerCase()
        );
        return {
          ...i,
          Unit: prod?.Unit || i.Unit || 'kg',
        };
      });
    if (valid.length === 0) {
      alert('Vui lòng thêm ít nhất 1 nguyên liệu hợp lệ.');
      return;
    }

    setSaving(true);
    try {
      const res = await fetch('/api/recipes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          recipe: {
            Id: editingId,
            Name: recipeName,
            BaseYield: baseYield,
          },
          ingredients: valid,
        }),
      });

      if (res.ok) {
        toast('Đã lưu công thức bánh thành công', 'success');
        setModalOpen(false);
        loadRecipes();
      } else {
        const d = await res.json();
        alert(d.error || 'Lỗi khi lưu');
      }
    } catch (err: any) {
      alert(err.message);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (r: Recipe) => {
    if (!hasPermission('Menu_Recipes', 'delete')) {
      alert('Bạn không có quyền xóa công thức.');
      return;
    }
    const ok = confirm(`Bạn có chắc muốn xóa công thức '${r.Name}'?`);
    if (!ok) return;

    try {
      const res = await fetch(`/api/recipes?id=${r.Id}`, { method: 'DELETE' });
      if (res.ok) {
        toast('Đã xóa công thức thành công', 'success');
        loadRecipes();
      }
    } catch (err: any) {
      alert(err.message);
    }
  };

  const ready = !!selectedRecipe && ingredientsOf === selectedRecipe.Id;
  const rows = ready ? ingredients : [];
  const totalCost = rows.reduce((sum, ing) => sum + ing.Amount * ing.Price, 0);
  const formCost = formIngredients.reduce((sum, ing) => sum + (ing.Amount || 0) * (ing.Price || 0), 0);
  const shownRecipes = useMemo(() => {
    const q = search.trim().toLowerCase();
    return q ? recipes.filter((r) => r.Name.toLowerCase().includes(q)) : recipes;
  }, [recipes, search]);

  return (
    <div className={pageCls}>
      <div className={toolbarCls}>
        <div className="flex flex-wrap items-center gap-2">
          <button onClick={handleOpenAdd} className={btnPrimary}>
            <Icon name="plus" /> Thêm công thức
          </button>
          <button onClick={loadRecipes} className={btnIcon} title="Nạp lại" aria-label="Nạp lại">
            <Icon name="refresh" />
          </button>
        </div>
        <SearchInput value={search} onChange={setSearch} placeholder="Tìm tên bánh" />
      </div>

      {recipes.length === 0 ? (
        <div className="flex-1 bg-white flex flex-col items-center justify-center gap-3 p-8 text-center text-[13px] text-slate-600">
          {loading ? (
            <Spinner />
          ) : (
            <>
              <p className="max-w-sm">Chưa có công thức nào. Nhập nguyên liệu của một loại bánh để biết giá vốn và lập phiếu xuất theo mẻ.</p>
              <button onClick={handleOpenAdd} className={btnSecondary}>
                Nhập công thức đầu tiên
              </button>
            </>
          )}
        </div>
      ) : (
        <div className="flex-none md:flex-1 flex md:min-h-0 bg-white">
          <ul className={`${mobileDetail ? 'hidden' : 'block'} md:block w-full md:w-80 xl:w-96 shrink-0 md:overflow-y-auto custom-scrollbar md:border-r border-[#e6dccf] divide-y divide-slate-100`}>
            {shownRecipes.map((r) => {
              const isSelected = selectedRecipe?.Id === r.Id;
              return (
                <li key={r.Id}>
                  <button
                    onClick={() => {
                      setSelectedRecipe(r);
                      setMobileDetail(true);
                    }}
                    aria-current={isSelected}
                    className={`w-full text-left px-4 md:px-5 py-3 ${isSelected ? selectedRowCls : 'hover:bg-slate-50'}`}
                  >
                    <span className="block text-sm font-bold">{r.Name}</span>
                    <span className="block text-xs text-slate-500 mt-0.5">
                      Công thức cho {fmtQty(r.BaseYield)} mẻ/chiếc
                      {r.UpdatedAt ? ` · sửa ${fmtDate(r.UpdatedAt.split('T')[0])}` : ''}
                    </span>
                  </button>
                </li>
              );
            })}
            {!shownRecipes.length && <li className="p-6 text-center text-[13px] text-slate-500">Không có bánh nào tên như vậy.</li>}
          </ul>

          {selectedRecipe && (
            <section className={`${mobileDetail ? 'flex' : 'hidden'} md:flex flex-1 min-w-0 flex-col`}>
              <div className="px-4 md:px-5 py-3 border-b border-[#efe6db] flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-start gap-2 min-w-0">
                  <button className={`${btnIcon} md:hidden`} onClick={() => setMobileDetail(false)} title="Về danh sách" aria-label="Về danh sách">
                    <span className="rotate-180">
                      <Icon name="chevronRight" />
                    </span>
                  </button>
                  <div className="min-w-0">
                    <h2 className="text-lg font-extrabold leading-tight">{selectedRecipe.Name}</h2>
                    <p className="text-[13px] text-slate-600">
                      Giá vốn nguyên liệu <b className="text-[#1a0f07] tabular-nums">{fmtMoney(selectedRecipe.BaseYield ? totalCost / selectedRecipe.BaseYield : totalCost)} ₫</b> mỗi mẻ/chiếc
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button onClick={() => handleOpenEdit(selectedRecipe)} className={btnSecondary}>
                    <Icon name="edit" /> Sửa
                  </button>
                  <button onClick={() => handleDelete(selectedRecipe)} className={btnDanger}>
                    <Icon name="trash" /> Xoá
                  </button>
                </div>
              </div>

              <div className="flex-1 md:min-h-0 overflow-auto custom-scrollbar">
                <table className="w-full text-left text-[13px] border-collapse">
                  <thead className={theadCls}>
                    <tr>
                      <th className={`${thCls} md:pl-5`}>Nguyên liệu</th>
                      <th className={`${thCls} w-32 text-right`}>Lượng dùng</th>
                      <th className={`${thCls} w-32 text-right hidden md:table-cell`}>Đơn giá vốn</th>
                      <th className={`${thCls} w-32 text-right md:pr-5`}>Thành tiền</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {rows.length === 0 ? (
                      <tr>
                        <td colSpan={4} className="p-8 text-center text-slate-500">
                          {ready ? 'Công thức này chưa có nguyên liệu.' : <Spinner />}
                        </td>
                      </tr>
                    ) : (
                      rows.map((ing, i) => (
                        <tr key={i} className="hover:bg-slate-50">
                          <td className={`${tdCls} md:pl-5 font-semibold`}>{ing.ProductName}</td>
                          <td className={`${tdCls} text-right tabular-nums whitespace-nowrap`}>
                            {fmtQty(Number(ing.Amount))} {ing.Unit}
                          </td>
                          <td className={`${tdCls} text-right tabular-nums text-slate-600 hidden md:table-cell`}>{fmtMoney(Number(ing.Price))}</td>
                          <td className={`${tdCls} text-right tabular-nums font-semibold md:pr-5`}>{fmtMoney(Number(ing.Amount) * Number(ing.Price))}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                  {rows.length > 0 && (
                    <tfoot className={tfootCls}>
                      <tr>
                        <td className={`${tdCls} md:pl-5 font-semibold`}>{rows.length} nguyên liệu, tính cho {fmtQty(selectedRecipe.BaseYield)} mẻ/chiếc</td>
                        <td />
                        <td className="hidden md:table-cell" />
                        <td className={`${tdCls} text-right tabular-nums font-bold md:pr-5`}>{fmtMoney(totalCost)}</td>
                      </tr>
                    </tfoot>
                  )}
                </table>
              </div>
            </section>
          )}
        </div>
      )}

      {modalOpen && (
        <Modal
          title={editingId ? 'Sửa công thức' : 'Thêm công thức mới'}
          onClose={() => setModalOpen(false)}
          width="max-w-3xl"
          footer={
            <>
              <span className="mr-auto text-[13px] text-slate-600">
                Giá vốn <b className="tabular-nums text-[#1a0f07]">{fmtMoney(formCost)} ₫</b>
              </span>
              <button type="button" onClick={() => setModalOpen(false)} className={btnSecondary}>
                Huỷ
              </button>
              <button type="submit" form="recipe-form" disabled={saving} className={btnPrimary}>
                {saving ? 'Đang lưu...' : 'Lưu công thức'}
              </button>
            </>
          }
        >
          <form id="recipe-form" onSubmit={handleSave} className="p-5 space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="sm:col-span-2">
                <label className={labelCls} htmlFor="recipe-name">Tên bánh *</label>
                <input
                  id="recipe-name"
                  type="text"
                  required
                  autoFocus={!editingId}
                  value={recipeName}
                  onChange={(e) => setRecipeName(e.target.value)}
                  placeholder="VD: Bánh mì hoa cúc 500g"
                  className={fieldCls}
                />
              </div>
              <div>
                <label className={labelCls}>Công thức cho (mẻ/chiếc)</label>
                <DecimalInput min={0.01} step={1} value={baseYield} onChange={(val) => setBaseYield(val || 1)} className={`${fieldCls} text-right`} placeholder="1" />
              </div>
            </div>

            <div>
              <h3 className="text-[13px] font-bold mb-2">Nguyên liệu</h3>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-[13px] min-w-[34rem]">
                  <thead className="text-xs text-[#5b4a3b]">
                    <tr>
                      <th className="pb-1 pr-2 font-semibold">Tên trong danh mục kho</th>
                      <th className="pb-1 pr-2 w-28 text-right font-semibold">Lượng dùng</th>
                      <th className="pb-1 pr-2 w-16 font-semibold" title="Theo danh mục kho">ĐVT</th>
                      <th className="pb-1 pr-2 w-32 text-right font-semibold">Đơn giá (₫)</th>
                      <th className="w-9" />
                    </tr>
                  </thead>
                  <tbody>
                    {formIngredients.map((ing, idx) => (
                      <tr key={idx}>
                        <td className="py-1 pr-2">
                          <input
                            type="text"
                            list="prodRecipeList"
                            value={ing.ProductName}
                            onChange={(e) => handleProductSelect(idx, e.target.value)}
                            placeholder="Tên nguyên liệu"
                            aria-label={`Nguyên liệu ${idx + 1}`}
                            className={fieldCls}
                          />
                        </td>
                        <td className="py-1 pr-2">
                          <DecimalInput
                            min={0}
                            value={ing.Amount}
                            onChange={(val) => {
                              const next = [...formIngredients];
                              next[idx] = { ...next[idx], Amount: val };
                              setFormIngredients(next);
                            }}
                            className={`${fieldCls} text-right font-semibold`}
                            placeholder="0"
                          />
                        </td>
                        <td className="py-1 pr-2 text-slate-600">{ing.Unit || ''}</td>
                        <td className="py-1 pr-2">
                          <DecimalInput
                            min={0}
                            value={ing.Price}
                            onChange={(val) => {
                              const next = [...formIngredients];
                              next[idx] = { ...next[idx], Price: val };
                              setFormIngredients(next);
                            }}
                            className={`${fieldCls} text-right`}
                            placeholder="0"
                          />
                        </td>
                        <td className="py-1 text-right">
                          <button type="button" disabled={formIngredients.length <= 1} onClick={() => handleRemoveIngredientRow(idx)} className={`${rowIconBtnDanger} disabled:opacity-30`} title="Bỏ dòng này" aria-label="Bỏ dòng này">
                            <Icon name="x" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <button type="button" onClick={handleAddIngredientRow} className={`${btnSecondary} mt-2`}>
                <Icon name="plus" /> Thêm nguyên liệu
              </button>
              <datalist id="prodRecipeList">
                {products.map((p) => (
                  <option key={p.Id} value={p.Name}>
                    {p.Code ? `[${p.Code}] ` : ''}
                    {p.Name} (ĐVT: {p.Unit || 'kg'})
                  </option>
                ))}
              </datalist>
            </div>
          </form>
        </Modal>
      )}
    </div>
  );
}
