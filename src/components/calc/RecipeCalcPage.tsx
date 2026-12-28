'use client';

import React, { useState, useEffect, useMemo } from 'react';
import { Recipe, RecipeIngredient, Product } from '@/types';
import { useApp } from '@/contexts/AppContext';
import { DecimalInput } from '@/components/shared/DecimalInput';
import { pageCls, toolbarCls, tableWrapCls, tfootCls, inputCls, btnPrimary, btnSecondary, theadCls, thCls, tdCls, KpiGrid, Kpi, Badge, Spinner, fmtMoney, fmtQty } from '@/components/shared/ui';

export default function RecipeCalcPage() {
  const { setActivePage } = useApp();
  const [recipes, setRecipes] = useState<Recipe[]>([]);
  const [selectedRecipeId, setSelectedRecipeId] = useState<number>(0);
  const [targetYield, setTargetYield] = useState<number>(1);
  const [ingredients, setIngredients] = useState<RecipeIngredient[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [ready, setReady] = useState({ recipes: false, products: false, ingredientsOf: 0 });

  useEffect(() => {
    fetch('/api/recipes')
      .then((r) => r.json())
      .then((d) => {
        if (d.recipes && d.recipes.length > 0) {
          setRecipes(d.recipes);
          setSelectedRecipeId(d.recipes[0].Id);
        }
      })
      .finally(() => setReady((r) => ({ ...r, recipes: true })));

    fetch('/api/products')
      .then((r) => r.json())
      .then((d) => {
        setProducts(d.products || []);
        setReady((r) => ({ ...r, products: true }));
      });
  }, []);

  useEffect(() => {
    if (!selectedRecipeId) return;
    let stale = false;
    fetch(`/api/recipes/${selectedRecipeId}/ingredients`)
      .then((r) => r.json())
      .then((d) => {
        if (stale) return;
        setIngredients(d.ingredients || []);
        setReady((r) => ({ ...r, ingredientsOf: selectedRecipeId }));
      });
    return () => {
      stale = true;
    };
  }, [selectedRecipeId]);

  const selectedRecipe = useMemo(() => {
    return recipes.find((r) => r.Id === selectedRecipeId);
  }, [recipes, selectedRecipeId]);

  const calculatedItems = useMemo(() => {
    if (!selectedRecipe) return [];
    const base = selectedRecipe.BaseYield || 1;
    const multiplier = targetYield / base;

    return ingredients.map((ing) => {
      const needed = Number((ing.Amount * multiplier).toFixed(4));
      const prod = products.find(
        (p) => p.Name.toLowerCase() === ing.ProductName.toLowerCase()
      );
      const stock = prod ? prod.StockQty : 0;
      const isShort = stock < needed;
      const subtotal = needed * (prod?.CostPrice || ing.Price);

      return {
        ...ing,
        needed,
        stock,
        isShort,
        unit: ing.Unit || prod?.Unit || 'g',
        price: prod?.CostPrice || ing.Price,
        subtotal,
      };
    });
  }, [selectedRecipe, targetYield, ingredients, products]);

  const loaded = ready.products && ready.ingredientsOf === selectedRecipeId;
  const items = loaded ? calculatedItems : [];
  const totalCost = items.reduce((sum, item) => sum + item.subtotal, 0);
  const shortCount = items.filter((item) => item.isShort).length;

  if (ready.recipes && recipes.length === 0) {
    return (
      <div className={pageCls}>
        <div className="flex-1 flex flex-col items-center justify-center gap-3 p-8 text-center text-[13px] text-slate-600">
          <p className="max-w-sm">Chưa có công thức bánh nào để tính. Nhập công thức trước, rồi quay lại chọn số mẻ.</p>
          <button onClick={() => setActivePage('recipes')} className={btnSecondary}>
            Mở trang Công thức bánh
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className={pageCls}>
      <div className={toolbarCls}>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-[13px]">
          <label className="flex items-center gap-2 min-w-0">
            <span className="font-semibold shrink-0">Làm bánh</span>
            <select value={selectedRecipeId} onChange={(e) => setSelectedRecipeId(Number(e.target.value))} className={`${inputCls} font-semibold max-w-[18rem] min-w-0`}>
              {recipes.map((r) => (
                <option key={r.Id} value={r.Id}>
                  {r.Name}
                </option>
              ))}
            </select>
          </label>
          <label className="flex items-center gap-2">
            <span className="font-semibold">Số lượng</span>
            <DecimalInput min={0.01} step={0.5} value={targetYield} onChange={(val) => setTargetYield(val || 1)} className={`${inputCls} w-24 text-right font-bold`} placeholder="1" />
            <span className="text-slate-600">mẻ/chiếc</span>
          </label>
        </div>
        <button onClick={() => setActivePage('invoices')} className={btnPrimary}>
          Sang trang lập phiếu xuất
        </button>
      </div>

      <KpiGrid cols={2}>
        <Kpi
          label="Kho có đủ nguyên liệu không"
          value={!loaded ? '...' : !items.length ? 'Chưa có nguyên liệu' : shortCount ? `Thiếu ${shortCount} loại` : 'Đủ để làm'}
          hint={shortCount ? 'Xem các dòng tô đỏ bên dưới' : undefined}
          variant={!loaded || !items.length ? 'plain' : shortCount ? 'danger' : 'good'}
        />
        <Kpi
          label="Giá vốn nguyên liệu"
          value={`${fmtMoney(totalCost)} ₫`}
          hint={selectedRecipe ? `${fmtMoney(targetYield ? totalCost / targetYield : 0)} ₫ mỗi mẻ/chiếc · công thức gốc cho ${fmtQty(selectedRecipe.BaseYield)}` : undefined}
        />
      </KpiGrid>

      <div className={tableWrapCls}>
        <table className="w-full text-left text-[13px] border-collapse min-w-[46rem]">
          <thead className={theadCls}>
            <tr>
              <th className={`${thCls} md:pl-5`}>Nguyên liệu</th>
              <th className={`${thCls} w-36 text-right`}>Cần dùng</th>
              <th className={`${thCls} w-36 text-right`}>Trong kho</th>
              <th className={`${thCls} w-40`}>Còn thiếu</th>
              <th className={`${thCls} w-32 text-right`}>Giá vốn</th>
              <th className={`${thCls} w-36 text-right md:pr-5`}>Thành tiền</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {items.length === 0 ? (
              <tr>
                <td colSpan={6} className="p-8 text-center text-slate-500">
                  {loaded ? 'Công thức này chưa có nguyên liệu.' : <Spinner />}
                </td>
              </tr>
            ) : (
              items.map((item, idx) => (
                <tr key={idx} className={item.isShort ? 'bg-[#fbd9d6]/40' : 'hover:bg-slate-50'}>
                  <td className={`${tdCls} md:pl-5 min-w-[10rem] font-semibold`}>{item.ProductName}</td>
                  <td className={`${tdCls} text-right tabular-nums whitespace-nowrap font-bold`}>
                    {fmtQty(item.needed)} {item.unit}
                  </td>
                  <td className={`${tdCls} text-right tabular-nums whitespace-nowrap text-slate-600`}>{fmtQty(item.stock)}</td>
                  <td className={tdCls}>
                    {item.isShort ? <Badge tone="red">Thiếu {fmtQty(Number((item.needed - item.stock).toFixed(4)))} {item.unit}</Badge> : <span className="text-[#1f5e3a]">Đủ</span>}
                  </td>
                  <td className={`${tdCls} text-right tabular-nums text-slate-600`}>{fmtMoney(Number(item.price))}</td>
                  <td className={`${tdCls} text-right tabular-nums font-semibold md:pr-5`}>{fmtMoney(item.subtotal)}</td>
                </tr>
              ))
            )}
          </tbody>
          {items.length > 0 && (
            <tfoot className={tfootCls}>
              <tr>
                <td colSpan={5} className={`${tdCls} md:pl-5 font-semibold`}>{items.length} nguyên liệu</td>
                <td className={`${tdCls} text-right tabular-nums font-bold md:pr-5`}>{fmtMoney(totalCost)}</td>
              </tr>
            </tfoot>
          )}
        </table>
      </div>
    </div>
  );
}
