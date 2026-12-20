"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { useApp } from "@/contexts/AppContext";
import { useChatApi } from "@/components/chat/chatClient";
import { toLocalDateStr } from "@/lib/utils";
import {
  Badge,
  Icon,
  Kpi,
  KpiGrid,
  Modal,
  SearchInput,
  Spinner,
  btnIcon,
  btnPrimary,
  btnSecondary,
  fieldCls,
  fmtMoney,
  fmtQty,
  inputCls,
  labelCls,
  pageCls,
  selectedRowCls,
  tdCls,
  thCls,
  theadCls,
  toolbarCls,
} from "@/components/shared/ui";
import { fmtShort } from "./taskTypes";
import ProductionPlanTab from "./ProductionPlanTab";
import FgOpeningTab from "./FgOpeningTab";
import FgVouchersView from "./FgVouchersView";
import TransfersView from "./TransfersView";
import DateInput from '@/components/shared/DateInput';

const FEATURE = "Menu_FinishedGoods";

interface StockRow {
  MenuItemId: number;
  Code: string;
  Name: string;
  Category: string;
  Unit: string;
  Price: number;
  CostPrice: number;
  IsActive: boolean;
  Qty: number;
  InQty: number;
  OutQty: number;
  LastAt: string | null;
}
interface Movement {
  Id: number;
  MenuItemId: number;
  Name: string;
  Unit: string;
  Qty: number;
  Kind: "opening" | "task_in" | "task_out" | "pos_sale" | "adjust" | "waste";
  RefType: string | null;
  RefCode: string | null;
  StepKey: string | null;
  Note: string;
  CreatedBy: string;
  CreatedAt: string;
}
interface ExpirySettings {
  defaultDays: number;
  warnDays: number;
  zaloEnabled: boolean;
  zaloTime: string;
  wasteAutoEnabled?: boolean;
  wasteAutoTime?: string;
}
interface ExpiryItem {
  MenuItemId: number;
  Code: string;
  Name: string;
  Category: string;
  Unit: string;
  CostPrice: number;
  IsActive: boolean;
  ShelfLifeDays: number | null;
  EffectiveDays: number;
  OnHand: number;
  ExpiredQty: number;
  NearQty: number;
  NextLastDay: string | null;
}
interface Lot {
  MenuItemId: number;
  Name: string;
  Category: string;
  Unit: string;
  CostPrice: number;
  Qty: number;
  ProducedAt: string;
  ProducedDate: string;
  LastDay: string;
  DaysLeft: number;
  Status: "expired" | "near" | "ok";
  Source: string;
}
interface ExpiryData {
  settings: ExpirySettings;
  today: string;
  items: ExpiryItem[];
  lots: Lot[];
  zaloStatus?: {
    at: string;
    ok: boolean;
    message: string;
    count: number;
  } | null;
  wasteStatus?: {
    at: string;
    ok: boolean;
    message: string;
    taskCode?: string | null;
  } | null;
}

const KIND_LABELS: Record<Movement["Kind"], string> = {
  opening: "Khai báo tồn đầu",
  task_in: "Nhập từ bếp",
  task_out: "Xuất giao khách",
  pos_sale: "Bán tại quầy (POS)",
  adjust: "Kiểm kê",
  waste: "Huỷ hàng",
};
const WASTE_REASONS = [
  "Hết hạn sử dụng",
  "Hỏng / mốc",
  "Rơi vỡ, méo",
  "Làm lỗi",
  "Dùng thử / tặng",
];

const ddmm = (ymd: string | null) =>
  ymd ? `${ymd.slice(8, 10)}/${ymd.slice(5, 7)}` : "";

function daysLeftLabel(d: number) {
  if (d < 0) return `Quá hạn ${-d} ngày`;
  if (d === 0) return "Hết hạn cuối ngày hôm nay";
  if (d === 1) return "Còn đến hết ngày mai";
  return `Còn ${d + 1} ngày`;
}

function ExpiryBadge({ item }: { item?: ExpiryItem }) {
  if (!item || item.OnHand <= 0) return null;
  if (item.ExpiredQty > 0)
    return <Badge tone="red">Hết hạn {fmtQty(item.ExpiredQty)}</Badge>;
  if (item.NearQty > 0)
    return <Badge tone="amber">Sắp hết hạn {fmtQty(item.NearQty)}</Badge>;
  return item.NextLastDay ? (
    <span className="text-[11px] text-slate-400">
      dùng đến {ddmm(item.NextLastDay)}
    </span>
  ) : null;
}

/**
 * Kho thành phẩm: tồn bánh đã làm theo món Menu bán + hạn dùng theo lô ngày làm + sổ huỷ hàng.
 * Tồn tự tăng/giảm khi việc bếp qua bước quy trình có tính kho; kiểm kê / huỷ hàng ghi tay. Tách hẳn kho nguyên liệu.
 */
export default function FinishedGoodsPage() {
  const { toast, hasPermission, user, stores, storeId } = useApp();
  const api = useChatApi();
  const canEdit = user?.Role === "admin" || hasPermission(FEATURE, "edit");
  const storeName = stores.find((s) => s.Id === storeId)?.Name || "";

  const [tab, setTab] = useState<
    "stock" | "opening" | "vouchers" | "expiry" | "waste" | "transfers" | "plan"
  >("stock");
  const [rows, setRows] = useState<StockRow[]>([]);
  const [expiry, setExpiry] = useState<ExpiryData | null>(null);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("");
  const [filter, setFilter] = useState<
    "" | "instock" | "negative" | "expired" | "near"
  >("");
  const [selected, setSelected] = useState<StockRow | null>(null);
  const [moves, setMoves] = useState<Movement[]>([]);
  const [movesLoading, setMovesLoading] = useState(false);
  const [adjusting, setAdjusting] = useState<{
    row: StockRow | null;
    mode: "count" | "waste";
  } | null>(null);
  const [showSettings, setShowSettings] = useState(false);
  const [wasteConfirm, setWasteConfirm] = useState<number[] | "all" | null>(
    null,
  );
  const [wasteVersion, setWasteVersion] = useState(0);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [d, e] = await Promise.all([
        api<{ items: StockRow[] }>("/api/finished-goods"),
        api<ExpiryData>("/api/finished-goods/expiry"),
      ]);
      setRows(d.items);
      setExpiry(e);
      setSelected((s) =>
        s ? d.items.find((x) => x.MenuItemId === s.MenuItemId) || null : s,
      );
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setLoading(false);
    }
  }, [api, toast]);

  const loadMoves = useCallback(
    async (menuItemId?: number) => {
      setMovesLoading(true);
      try {
        const qs = new URLSearchParams({ limit: "200" });
        if (menuItemId) qs.set("menuItemId", String(menuItemId));
        const d = await api<{ movements: Movement[] }>(
          `/api/finished-goods/movements?${qs}`,
        );
        setMoves(d.movements);
      } catch (e) {
        toast((e as Error).message, "error");
      } finally {
        setMovesLoading(false);
      }
    },
    [api, toast],
  );

  useEffect(() => {
    load();
  }, [load]);
  useEffect(() => {
    if (tab === "stock") loadMoves(selected?.MenuItemId);
  }, [loadMoves, selected?.MenuItemId, tab]);

  const reloadAll = () => {
    load();
    loadMoves(selected?.MenuItemId);
    setWasteVersion((v) => v + 1);
  };

  const expiryById = useMemo(
    () => new Map((expiry?.items || []).map((i) => [i.MenuItemId, i])),
    [expiry],
  );
  const categories = useMemo(
    () =>
      Array.from(new Set(rows.map((r) => r.Category).filter(Boolean))).sort(),
    [rows],
  );
  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((r) => {
      const ex = expiryById.get(r.MenuItemId);
      return (
        (!category || r.Category === category) &&
        (filter !== "instock" || r.Qty > 0) &&
        (filter !== "negative" || r.Qty < 0) &&
        (filter !== "expired" || (ex?.ExpiredQty || 0) > 0) &&
        (filter !== "near" || (ex?.NearQty || 0) > 0) &&
        (!q || `${r.Code} ${r.Name}`.toLowerCase().includes(q))
      );
    });
  }, [rows, search, category, filter, expiryById]);

  const stats = useMemo(() => {
    const inStock = rows.filter((r) => r.Qty > 0);
    const ex = expiry?.items || [];
    return {
      items: inStock.length,
      qty: inStock.reduce((s, r) => s + r.Qty, 0),
      cost: inStock.reduce((s, r) => s + r.Qty * r.CostPrice, 0),
      sale: inStock.reduce((s, r) => s + r.Qty * r.Price, 0),
      negative: rows.filter((r) => r.Qty < 0).length,
      expiredItems: ex.filter((i) => i.ExpiredQty > 0).length,
      expiredQty: ex.reduce((s, i) => s + i.ExpiredQty, 0),
      expiredValue: ex.reduce((s, i) => s + i.ExpiredQty * i.CostPrice, 0),
      nearItems: ex.filter((i) => i.NearQty > 0).length,
      nearQty: ex.reduce((s, i) => s + i.NearQty, 0),
    };
  }, [rows, expiry]);

  const tabBtn = (id: typeof tab, label: string, count?: number) => (
    <button
      type="button"
      onClick={() => setTab(id)}
      className={`h-8 px-3 text-xs font-medium border-b-2 flex items-center gap-1.5 ${
        tab === id
          ? "border-[#c8773a] text-slate-900"
          : "border-transparent text-slate-500 hover:text-slate-800"
      }`}
    >
      {label}
      {!!count && (
        <span className="px-1.5 rounded-full bg-rose-100 text-rose-700 text-[10px]">
          {count}
        </span>
      )}
    </button>
  );

  return (
    <div className={pageCls}>
      <div className={toolbarCls}>
        <div className="flex items-center gap-1">
          {tabBtn("stock", "Tồn kho")}
          {tabBtn("opening", "Khai báo tồn đầu")}
          {tabBtn("vouchers", "Lịch sử nhập hàng bán")}
          {tabBtn("expiry", "Hạn dùng", stats.expiredItems)}
          {tabBtn("waste", "Huỷ hàng")}
          {tabBtn("plan", "Gợi ý sản xuất")}
          {stores.length > 1 && tabBtn("transfers", "Chuyển hàng")}
          {stores.length > 1 && (
            <span className="ml-2 text-xs text-slate-500" title="Đổi kho ở ô chọn cửa hàng góc trên màn hình">
              Kho: <b className="text-slate-800">{storeName}</b>
            </span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {tab === "stock" && (
            <>
              <select
                className={inputCls}
                value={category}
                onChange={(e) => setCategory(e.target.value)}
              >
                <option value="">Tất cả nhóm</option>
                {categories.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
              <SearchInput
                value={search}
                onChange={setSearch}
                placeholder="Tìm mã, tên món..."
              />
            </>
          )}
          {canEdit && (
            <button
              className={btnSecondary}
              onClick={() => setShowSettings(true)}
            >
              <Icon name="settings" /> Cài đặt hạn dùng
              {expiry && (
                <span className="text-slate-400">
                  ({expiry.settings.defaultDays} ngày)
                </span>
              )}
            </button>
          )}
          <button className={btnIcon} title="Tải lại" onClick={reloadAll}>
            <Icon name="refresh" />
          </button>
        </div>
      </div>

      {stats.expiredItems > 0 && tab !== "waste" && (
        <div className="px-4 py-2 bg-rose-50 border-b border-rose-200 text-xs text-rose-800 flex flex-wrap items-center gap-2">
          <Icon name="alert" />
          <span>
            <b>{stats.expiredItems}</b> món đã HẾT HẠN (
            {fmtQty(stats.expiredQty)} cái, giá vốn{" "}
            {fmtMoney(stats.expiredValue)}đ) — đã tự ẩn khỏi web, cần mang đi
            huỷ.
          </span>
          {canEdit && (
            <button
              className={`${btnPrimary} !h-7 ml-auto`}
              onClick={() => setWasteConfirm("all")}
            >
              <Icon name="trash" /> Huỷ tất cả hàng hết hạn
            </button>
          )}
        </div>
      )}

      {tab === "stock" && (
        <>
          <KpiGrid cols={5}>
            <Kpi
              label="Món đang có hàng"
              value={stats.items}
              hint={`${fmtQty(stats.qty)} cái`}
              active={filter === "instock"}
              onClick={() =>
                setFilter((f) => (f === "instock" ? "" : "instock"))
              }
            />
            <Kpi
              label="Giá trị tồn (giá vốn)"
              value={fmtMoney(stats.cost)}
              hint={`Theo giá bán: ${fmtMoney(stats.sale)}`}
            />
            <Kpi
              label="Hết hạn"
              value={stats.expiredItems}
              hint={
                stats.expiredQty ? `${fmtQty(stats.expiredQty)} cái` : undefined
              }
              tone={stats.expiredItems ? "text-rose-700" : "text-slate-900"}
              active={filter === "expired"}
              onClick={() =>
                setFilter((f) => (f === "expired" ? "" : "expired"))
              }
            />
            <Kpi
              label={`Sắp hết hạn (≤ ${expiry?.settings.warnDays ?? 1} ngày)`}
              value={stats.nearItems}
              hint={
                stats.nearQty
                  ? `${fmtQty(stats.nearQty)} cái — ưu tiên bán trước`
                  : undefined
              }
              tone={stats.nearItems ? "text-[#a35f2c]" : "text-slate-900"}
              active={filter === "near"}
              onClick={() => setFilter((f) => (f === "near" ? "" : "near"))}
            />
            <Kpi
              label="Tồn âm (cần kiểm kê)"
              value={stats.negative}
              tone={stats.negative ? "text-rose-700" : "text-slate-900"}
              active={filter === "negative"}
              onClick={() =>
                setFilter((f) => (f === "negative" ? "" : "negative"))
              }
            />
          </KpiGrid>

          <div className="flex-1 flex flex-col lg:flex-row min-h-0">
            <div className="flex-1 overflow-auto custom-scrollbar min-h-[240px]">
              {loading && !rows.length ? (
                <div className="py-16 text-xs">
                  <Spinner />
                </div>
              ) : (
                <table className="w-full text-xs">
                  <thead className={theadCls}>
                    <tr>
                      <th className={`${thCls} text-left`}>Món</th>
                      <th className={`${thCls} text-left hidden md:table-cell`}>
                        ĐVT
                      </th>
                      <th
                        className={`${thCls} text-right hidden md:table-cell`}
                      >
                        Đã nhập
                      </th>
                      <th
                        className={`${thCls} text-right hidden md:table-cell`}
                      >
                        Đã xuất
                      </th>
                      <th className={`${thCls} text-right`}>Tồn</th>
                      <th className={`${thCls} text-left`}>Hạn dùng</th>
                      <th
                        className={`${thCls} text-right hidden md:table-cell`}
                      >
                        Giá trị tồn
                      </th>
                      {canEdit && <th className={`${thCls} w-px`} />}
                    </tr>
                  </thead>
                  <tbody className="bg-white">
                    {shown.map((r) => {
                      const ex = expiryById.get(r.MenuItemId);
                      return (
                        <tr
                          key={r.MenuItemId}
                          className={`border-b border-slate-100 cursor-pointer ${
                            selected?.MenuItemId === r.MenuItemId
                              ? selectedRowCls
                              : "hover:bg-slate-50"
                          }`}
                          onClick={() =>
                            setSelected((s) =>
                              s?.MenuItemId === r.MenuItemId ? null : r,
                            )
                          }
                        >
                          <td className={tdCls}>
                            <div className="font-medium text-slate-800">
                              {r.Name} {!r.IsActive && <Badge>Ngừng bán</Badge>}
                            </div>
                            <div className="text-[11px] text-slate-400">
                              {r.Code}
                              {r.Category ? ` · ${r.Category}` : ""}
                            </div>
                          </td>
                          <td
                            className={`${tdCls} hidden md:table-cell text-slate-500`}
                          >
                            {r.Unit}
                          </td>
                          <td
                            className={`${tdCls} text-right font-mono hidden md:table-cell text-slate-500`}
                          >
                            {r.InQty ? fmtQty(r.InQty) : ""}
                          </td>
                          <td
                            className={`${tdCls} text-right font-mono hidden md:table-cell text-slate-500`}
                          >
                            {r.OutQty ? fmtQty(r.OutQty) : ""}
                          </td>
                          <td
                            className={`${tdCls} text-right font-mono font-semibold ${
                              r.Qty < 0
                                ? "text-rose-700"
                                : r.Qty > 0
                                  ? "text-slate-900"
                                  : "text-slate-300"
                            }`}
                          >
                            {fmtQty(r.Qty)}
                          </td>
                          <td className={tdCls}>
                            <div className="flex flex-col items-start gap-0.5">
                              <ExpiryBadge item={ex} />
                              {ex && (
                                <span className="text-[10px] text-slate-400">
                                  hạn {ex.EffectiveDays} ngày
                                  {ex.ShelfLifeDays ? "" : " (mặc định)"}
                                </span>
                              )}
                            </div>
                          </td>
                          <td
                            className={`${tdCls} text-right font-mono hidden md:table-cell`}
                          >
                            {r.Qty > 0 && r.CostPrice
                              ? fmtMoney(r.Qty * r.CostPrice)
                              : ""}
                          </td>
                          {canEdit && (
                            <td
                              className={`${tdCls} whitespace-nowrap`}
                              onClick={(e) => e.stopPropagation()}
                            >
                              <div className="flex gap-1 justify-end">
                                <button
                                  className={`${btnSecondary} !h-7`}
                                  onClick={() =>
                                    setAdjusting({ row: r, mode: "count" })
                                  }
                                >
                                  Kiểm kê
                                </button>
                                <button
                                  className={`${btnSecondary} !h-7`}
                                  disabled={r.Qty <= 0}
                                  onClick={() =>
                                    setAdjusting({ row: r, mode: "waste" })
                                  }
                                >
                                  Huỷ
                                </button>
                              </div>
                            </td>
                          )}
                        </tr>
                      );
                    })}
                    {!shown.length && (
                      <tr>
                        <td
                          colSpan={8}
                          className="py-10 text-center text-slate-400"
                        >
                          Không có món
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              )}
            </div>

            {/* Sổ phát sinh */}
            <aside className="lg:w-[400px] shrink-0 border-t lg:border-t-0 lg:border-l border-slate-200 bg-white flex flex-col min-h-[220px] lg:min-h-0">
              <div className="px-4 py-2.5 border-b border-slate-100 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <h3 className="text-xs font-semibold text-slate-800 truncate">
                    {selected
                      ? `Thẻ kho: ${selected.Name}`
                      : "Phát sinh gần đây"}
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    {selected
                      ? "Bấm lại dòng để xem tất cả"
                      : "Chọn 1 món để xem thẻ kho"}
                  </p>
                </div>
                {movesLoading && (
                  <span className="w-3.5 h-3.5 border-2 border-slate-300 border-t-[#c8773a] rounded-full animate-spin" />
                )}
              </div>
              <div className="flex-1 overflow-y-auto custom-scrollbar">
                {moves.map((m) => (
                  <div
                    key={m.Id}
                    className="px-4 py-2 border-b border-slate-50 text-xs flex gap-3"
                  >
                    <span
                      className={`w-14 shrink-0 text-right font-mono font-semibold ${m.Qty < 0 ? "text-rose-700" : "text-emerald-700"}`}
                    >
                      {m.Qty > 0 ? "+" : ""}
                      {fmtQty(m.Qty)}
                    </span>
                    <div className="flex-1 min-w-0">
                      <div className="text-slate-700 truncate">
                        {!selected && (
                          <span className="font-medium">{m.Name} · </span>
                        )}
                        {KIND_LABELS[m.Kind]}
                        {m.RefCode && (
                          <span className="font-mono text-slate-400">
                            {" "}
                            · {m.RefCode}
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] text-slate-400 truncate">
                        {m.CreatedBy} · {fmtShort(m.CreatedAt)}
                        {m.Note ? ` · ${m.Note}` : ""}
                      </div>
                    </div>
                  </div>
                ))}
                {!moves.length && !movesLoading && (
                  <p className="px-4 py-8 text-center text-xs text-slate-400">
                    Chưa có phát sinh
                  </p>
                )}
              </div>
            </aside>
          </div>
        </>
      )}

      {tab === "opening" && (
        <FgOpeningTab rows={rows} canEdit={canEdit} onSaved={reloadAll} />
      )}

      {tab === "vouchers" && <FgVouchersView />}

      {tab === "transfers" && <TransfersView />}

      {tab === "plan" && <ProductionPlanTab />}

      {tab === "expiry" && (
        <ExpiryTab
          data={expiry}
          loading={loading}
          canEdit={canEdit}
          onWaste={(ids) => setWasteConfirm(ids)}
        />
      )}

      {tab === "waste" && (
        <WasteTab
          rows={rows}
          version={wasteVersion}
          canEdit={canEdit}
          onNew={() => setAdjusting({ row: null, mode: "waste" })}
        />
      )}

      {adjusting && (
        <AdjustModal
          row={adjusting.row}
          rows={rows}
          mode={adjusting.mode}
          expiredQty={
            adjusting.row
              ? expiryById.get(adjusting.row.MenuItemId)?.ExpiredQty || 0
              : 0
          }
          onClose={() => setAdjusting(null)}
          onDone={() => {
            setAdjusting(null);
            reloadAll();
          }}
        />
      )}

      {showSettings && expiry && (
        <ExpirySettingsModal
          data={expiry}
          onClose={() => setShowSettings(false)}
          onSaved={() => load()}
        />
      )}

      {wasteConfirm && expiry && (
        <WasteExpiredModal
          data={expiry}
          ids={wasteConfirm}
          onClose={() => setWasteConfirm(null)}
          onDone={() => {
            setWasteConfirm(null);
            reloadAll();
          }}
        />
      )}
    </div>
  );
}

/* ======================= Tab Hạn dùng ======================= */
function ExpiryTab({
  data,
  loading,
  canEdit,
  onWaste,
}: {
  data: ExpiryData | null;
  loading: boolean;
  canEdit: boolean;
  onWaste: (ids: number[]) => void;
}) {
  const [status, setStatus] = useState<"" | "expired" | "near" | "ok">("");
  const [search, setSearch] = useState("");
  const lots = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (data?.lots || []).filter(
      (l) =>
        (!status || l.Status === status) &&
        (!q || l.Name.toLowerCase().includes(q)),
    );
  }, [data, status, search]);
  const count = (s: Lot["Status"]) =>
    (data?.lots || [])
      .filter((l) => l.Status === s)
      .reduce((a, l) => a + l.Qty, 0);
  const totals = useMemo(
    () =>
      lots.reduce(
        (a, l) => ({
          qty: a.qty + l.Qty,
          value: a.value + l.Qty * l.CostPrice,
        }),
        { qty: 0, value: 0 },
      ),
    [lots],
  );

  if (loading && !data)
    return (
      <div className="py-16 text-xs">
        <Spinner />
      </div>
    );

  return (
    <>
      <KpiGrid cols={4}>
        <Kpi
          label="Tất cả lô còn tồn"
          value={fmtQty((data?.lots || []).reduce((a, l) => a + l.Qty, 0))}
          active={status === ""}
          onClick={() => setStatus("")}
        />
        <Kpi
          label="Đã hết hạn"
          value={fmtQty(count("expired"))}
          tone="text-rose-700"
          active={status === "expired"}
          onClick={() => setStatus("expired")}
        />
        <Kpi
          label={`Sắp hết hạn (≤ ${data?.settings.warnDays} ngày)`}
          value={fmtQty(count("near"))}
          tone="text-[#a35f2c]"
          active={status === "near"}
          onClick={() => setStatus("near")}
        />
        <Kpi
          label="Còn hạn"
          value={fmtQty(count("ok"))}
          tone="text-emerald-700"
          active={status === "ok"}
          onClick={() => setStatus("ok")}
        />
      </KpiGrid>
      <div className="px-4 py-2 bg-white border-b border-slate-200 flex flex-wrap items-center gap-3 text-[11px] text-slate-500">
        <SearchInput
          value={search}
          onChange={setSearch}
          placeholder="Tìm món..."
        />
        <span>
          Hạn {data?.settings.defaultDays} ngày = bán được trong ngày làm +{" "}
          {(data?.settings.defaultDays || 1) - 1} ngày sau. Lô cũ nhất được tính
          là đã bán / đã xuất trước.
        </span>
      </div>
      <div className="flex-1 overflow-auto custom-scrollbar">
        <table className="w-full text-xs">
          <thead className={theadCls}>
            <tr>
              <th className={`${thCls} text-left`}>Món</th>
              <th className={`${thCls} text-left`}>Ngày làm</th>
              <th className={`${thCls} text-left`}>Dùng đến hết</th>
              <th className={`${thCls} text-left`}>Tình trạng</th>
              <th className={`${thCls} text-right`}>SL</th>
              <th className={`${thCls} text-right hidden md:table-cell`}>
                Giá vốn
              </th>
              <th className={`${thCls} text-left hidden md:table-cell`}>
                Nguồn
              </th>
              {canEdit && <th className={`${thCls} w-px`} />}
            </tr>
          </thead>
          <tbody className="bg-white">
            {lots.map((l, i) => (
              <tr
                key={i}
                className={`border-b border-slate-100 ${l.Status === "expired" ? "bg-rose-50/50" : ""}`}
              >
                <td className={tdCls}>
                  <div className="font-medium text-slate-800">{l.Name}</div>
                  {l.Category && (
                    <div className="text-[11px] text-slate-400">
                      {l.Category}
                    </div>
                  )}
                </td>
                <td className={`${tdCls} text-slate-600`}>
                  {fmtShort(l.ProducedAt)}
                </td>
                <td className={`${tdCls} text-slate-600 font-mono`}>
                  {ddmm(l.LastDay)}
                </td>
                <td className={tdCls}>
                  <Badge
                    tone={
                      l.Status === "expired"
                        ? "red"
                        : l.Status === "near"
                          ? "amber"
                          : "green"
                    }
                  >
                    {daysLeftLabel(l.DaysLeft)}
                  </Badge>
                </td>
                <td className={`${tdCls} text-right font-mono font-semibold`}>
                  {fmtQty(l.Qty)}{" "}
                  <span className="font-normal text-slate-400">{l.Unit}</span>
                </td>
                <td
                  className={`${tdCls} text-right font-mono hidden md:table-cell`}
                >
                  {l.CostPrice ? fmtMoney(l.Qty * l.CostPrice) : ""}
                </td>
                <td
                  className={`${tdCls} text-slate-400 font-mono hidden md:table-cell`}
                >
                  {l.Source}
                </td>
                {canEdit && (
                  <td className={tdCls}>
                    {l.Status === "expired" && (
                      <button
                        className={`${btnSecondary} !h-7`}
                        onClick={() => onWaste([l.MenuItemId])}
                      >
                        Huỷ
                      </button>
                    )}
                  </td>
                )}
              </tr>
            ))}
            {!lots.length && (
              <tr>
                <td colSpan={8} className="py-10 text-center text-slate-400">
                  Không có lô hàng nào
                </td>
              </tr>
            )}
          </tbody>
          {lots.length > 0 && (
            <tfoot className="bg-slate-50 border-t border-slate-200 font-semibold">
              <tr>
                <td className={tdCls} colSpan={4}>
                  Cộng {lots.length} lô
                </td>
                <td className={`${tdCls} text-right font-mono`}>
                  {fmtQty(totals.qty)}
                </td>
                <td
                  className={`${tdCls} text-right font-mono hidden md:table-cell`}
                >
                  {fmtMoney(totals.value)}
                </td>
                <td className="hidden md:table-cell" />
                {canEdit && <td />}
              </tr>
            </tfoot>
          )}
        </table>
      </div>
    </>
  );
}

/* ======================= Tab Huỷ hàng ======================= */
function WasteTab({
  rows,
  version,
  canEdit,
  onNew,
}: {
  rows: StockRow[];
  version: number;
  canEdit: boolean;
  onNew: () => void;
}) {
  const { toast } = useApp();
  const api = useChatApi();
  const [from, setFrom] = useState(() => {
    const d = new Date();
    return toLocalDateStr(new Date(d.getFullYear(), d.getMonth(), 1));
  });
  const [to, setTo] = useState(() => toLocalDateStr(new Date()));
  const [list, setList] = useState<Movement[]>([]);
  const [loading, setLoading] = useState(false);
  const [view, setView] = useState<"ledger" | "tasks">("ledger");
  const priceById = useMemo(
    () => new Map(rows.map((r) => [r.MenuItemId, r])),
    [rows],
  );

  useEffect(() => {
    let alive = true;
    setLoading(true);
    api<{ movements: Movement[] }>(
      `/api/finished-goods/movements?${new URLSearchParams({ kind: "waste", from, to, limit: "1000" })}`,
    )
      .then((d) => alive && setList(d.movements))
      .catch((e) => toast((e as Error).message, "error"))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [api, toast, from, to, version]);

  const withValue = list.map((m) => {
    const p = priceById.get(m.MenuItemId);
    const qty = -m.Qty;
    return {
      ...m,
      WasteQty: qty,
      Cost: qty * (p?.CostPrice || 0),
      Sale: qty * (p?.Price || 0),
    };
  });
  const totals = withValue.reduce(
    (a, m) => ({
      qty: a.qty + m.WasteQty,
      cost: a.cost + m.Cost,
      sale: a.sale + m.Sale,
    }),
    { qty: 0, cost: 0, sale: 0 },
  );
  const expiredCost = withValue
    .filter((m) => m.RefType === "expired" || /hết hạn/i.test(m.Note))
    .reduce((a, m) => a + m.Cost, 0);
  const byItem = useMemo(() => {
    const m = new Map<string, { qty: number; cost: number }>();
    for (const x of withValue) {
      const v = m.get(x.Name) || { qty: 0, cost: 0 };
      v.qty += x.WasteQty;
      v.cost += x.Cost;
      m.set(x.Name, v);
    }
    return Array.from(m.entries())
      .sort((a, b) => b[1].cost - a[1].cost || b[1].qty - a[1].qty)
      .slice(0, 5);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [list, priceById]);

  return (
    <>
      <div className="px-4 py-2 bg-white border-b border-slate-200 flex flex-wrap items-center gap-2">
        <div className="flex rounded-md border border-slate-300 overflow-hidden">
          <button
            type="button"
            onClick={() => setView("ledger")}
            className={`px-3 h-8 text-xs ${view === "ledger" ? "bg-[#fdf6ec] text-[#a35f2c] font-semibold" : "bg-white text-slate-600 hover:bg-slate-50"}`}
          >
            Sổ huỷ theo món
          </button>
          <button
            type="button"
            onClick={() => setView("tasks")}
            className={`px-3 h-8 text-xs border-l border-slate-300 ${view === "tasks" ? "bg-[#fdf6ec] text-[#a35f2c] font-semibold" : "bg-white text-slate-600 hover:bg-slate-50"}`}
          >
            Việc huỷ hàng (ảnh)
          </button>
        </div>
        {canEdit && view === "ledger" && (
          <button className={btnSecondary} onClick={onNew}>
            <Icon name="plus" /> Ghi huỷ hàng
          </button>
        )}
        <span className="text-[11px] text-slate-500 ml-auto">Từ</span>
        <DateInput
          className={inputCls}
          value={from}
          onChange={(e) => setFrom(e.target.value)}
        />
        <span className="text-[11px] text-slate-500">đến</span>
        <DateInput
          className={inputCls}
          value={to}
          onChange={(e) => setTo(e.target.value)}
        />
      </div>
      {view === "tasks" ? (
        <WasteTasksView
          from={from}
          to={to}
          version={version}
          priceById={priceById}
        />
      ) : (
        <>
          <KpiGrid cols={4}>
            <Kpi
              label="Số lần huỷ"
              value={withValue.length}
              hint={`${fmtQty(totals.qty)} cái`}
            />
            <Kpi
              label="Giá trị huỷ (giá vốn)"
              value={fmtMoney(totals.cost)}
              tone={totals.cost ? "text-rose-700" : "text-slate-900"}
            />
            <Kpi
              label="Trong đó do hết hạn"
              value={fmtMoney(expiredCost)}
              hint={
                totals.cost
                  ? `${Math.round((expiredCost / totals.cost) * 100)}% giá trị huỷ`
                  : undefined
              }
            />
            <Kpi
              label="Huỷ nhiều nhất"
              value={<span className="text-sm">{byItem[0]?.[0] || "—"}</span>}
              hint={
                byItem[0]
                  ? `${fmtQty(byItem[0][1].qty)} cái · ${fmtMoney(byItem[0][1].cost)}đ`
                  : undefined
              }
            />
          </KpiGrid>
          <div className="flex-1 overflow-auto custom-scrollbar">
            {loading ? (
              <div className="py-16 text-xs">
                <Spinner />
              </div>
            ) : (
              <table className="w-full text-xs">
                <thead className={theadCls}>
                  <tr>
                    <th className={`${thCls} text-left`}>Thời gian</th>
                    <th className={`${thCls} text-left`}>Món</th>
                    <th className={`${thCls} text-right`}>SL huỷ</th>
                    <th className={`${thCls} text-right`}>Giá vốn</th>
                    <th className={`${thCls} text-right hidden md:table-cell`}>
                      Theo giá bán
                    </th>
                    <th className={`${thCls} text-left`}>Lý do</th>
                    <th className={`${thCls} text-left hidden md:table-cell`}>
                      Người ghi
                    </th>
                  </tr>
                </thead>
                <tbody className="bg-white">
                  {withValue.map((m) => (
                    <tr key={m.Id} className="border-b border-slate-100">
                      <td
                        className={`${tdCls} text-slate-600 whitespace-nowrap`}
                      >
                        {fmtShort(m.CreatedAt)}
                      </td>
                      <td className={`${tdCls} font-medium text-slate-800`}>
                        {m.Name}
                      </td>
                      <td
                        className={`${tdCls} text-right font-mono text-rose-700`}
                      >
                        {fmtQty(m.WasteQty)}{" "}
                        <span className="text-slate-400">{m.Unit}</span>
                      </td>
                      <td className={`${tdCls} text-right font-mono`}>
                        {m.Cost ? fmtMoney(m.Cost) : ""}
                      </td>
                      <td
                        className={`${tdCls} text-right font-mono text-slate-500 hidden md:table-cell`}
                      >
                        {m.Sale ? fmtMoney(m.Sale) : ""}
                      </td>
                      <td className={`${tdCls} text-slate-600`}>
                        {m.Note || "—"}
                        {m.RefType === "task" && m.RefCode && (
                          <span className="ml-1 font-mono text-[11px] text-slate-400">
                            · việc {m.RefCode}
                          </span>
                        )}
                      </td>
                      <td
                        className={`${tdCls} text-slate-500 hidden md:table-cell`}
                      >
                        {m.CreatedBy}
                      </td>
                    </tr>
                  ))}
                  {!withValue.length && (
                    <tr>
                      <td
                        colSpan={7}
                        className="py-10 text-center text-slate-400"
                      >
                        Không có lần huỷ hàng nào trong khoảng này
                      </td>
                    </tr>
                  )}
                </tbody>
                {withValue.length > 0 && (
                  <tfoot className="bg-slate-50 border-t border-slate-200 font-semibold">
                    <tr>
                      <td className={tdCls} colSpan={2}>
                        Cộng {withValue.length} lần
                      </td>
                      <td className={`${tdCls} text-right font-mono`}>
                        {fmtQty(totals.qty)}
                      </td>
                      <td className={`${tdCls} text-right font-mono`}>
                        {fmtMoney(totals.cost)}
                      </td>
                      <td
                        className={`${tdCls} text-right font-mono hidden md:table-cell`}
                      >
                        {fmtMoney(totals.sale)}
                      </td>
                      <td colSpan={2} />
                    </tr>
                  </tfoot>
                )}
              </table>
            )}
          </div>
        </>
      )}
    </>
  );
}

interface WasteTask {
  Id: number;
  Code: string;
  Title: string;
  Detail: string;
  WasteType: "expired" | "damaged" | null;
  Status: string;
  Items: {
    name: string;
    qty: number;
    unit?: string;
    menuItemId?: number | null;
  }[];
  Photos: { id: string; url: string; name: string }[];
  CreatedBy: string;
  CreatedAt: string;
  DisposedBy: string | null;
  DisposedAt: string | null;
  DisposedQty: number;
  AssignedGroupName: string | null;
}

/** Lịch sử việc Hủy hàng: hết hạn (hệ thống tạo buổi tối) / hỏng (nhân viên tạo trên app), ảnh chụp, ai huỷ, lúc nào. */
function WasteTasksView({
  from,
  to,
  version,
  priceById,
}: {
  from: string;
  to: string;
  version: number;
  priceById: Map<number, StockRow>;
}) {
  const { toast } = useApp();
  const api = useChatApi();
  const [tasks, setTasks] = useState<WasteTask[]>([]);
  const [loading, setLoading] = useState(false);
  const [filter, setFilter] = useState<
    "" | "pending" | "done" | "expired" | "damaged"
  >("");

  useEffect(() => {
    let alive = true;
    setLoading(true);
    api<{ tasks: WasteTask[] }>(
      `/api/finished-goods/waste-tasks?${new URLSearchParams({ from, to })}`,
    )
      .then((d) => alive && setTasks(d.tasks))
      .catch((e) => toast((e as Error).message, "error"))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [api, toast, from, to, version]);

  const costOf = (t: WasteTask) =>
    t.Items.reduce(
      (a, i) =>
        a + i.qty * (priceById.get(Number(i.menuItemId))?.CostPrice || 0),
      0,
    );
  const isPending = (t: WasteTask) => t.Status !== "cancelled" && !t.DisposedAt;
  const shown = tasks.filter((t) =>
    filter === "pending"
      ? isPending(t)
      : filter === "done"
        ? !!t.DisposedAt
        : filter
          ? filter === "expired"
            ? t.WasteType === "expired"
            : t.WasteType !== "expired"
          : true,
  );
  const pending = tasks.filter(isPending);
  const done = tasks.filter((t) => !!t.DisposedAt);
  const sum = (l: WasteTask[]) => l.reduce((a, t) => a + costOf(t), 0);
  const toggle = (f: typeof filter) => setFilter((cur) => (cur === f ? "" : f));

  return (
    <>
      <KpiGrid cols={4}>
        <Kpi
          label="Chờ huỷ (chưa trừ kho)"
          value={pending.length}
          hint={`${fmtMoney(sum(pending))}đ giá vốn`}
          tone={pending.length ? "text-[#a35f2c]" : "text-slate-900"}
          active={filter === "pending"}
          onClick={() => toggle("pending")}
        />
        <Kpi
          label="Đã huỷ"
          value={done.length}
          hint={`${fmtMoney(sum(done))}đ giá vốn`}
          active={filter === "done"}
          onClick={() => toggle("done")}
        />
        <Kpi
          label="Do hết hạn (tự tạo)"
          value={tasks.filter((t) => t.WasteType === "expired").length}
          active={filter === "expired"}
          onClick={() => toggle("expired")}
        />
        <Kpi
          label="Do hỏng (tạo trên app)"
          value={tasks.filter((t) => t.WasteType !== "expired").length}
          active={filter === "damaged"}
          onClick={() => toggle("damaged")}
        />
      </KpiGrid>
      <div className="flex-1 overflow-auto custom-scrollbar">
        {loading ? (
          <div className="py-16 text-xs">
            <Spinner />
          </div>
        ) : (
          <table className="w-full text-xs">
            <thead className={theadCls}>
              <tr>
                <th className={`${thCls} text-left`}>Việc</th>
                <th className={`${thCls} text-left`}>Hàng huỷ</th>
                <th className={`${thCls} text-left`}>Lý do</th>
                <th className={`${thCls} text-right`}>Giá vốn</th>
                <th className={`${thCls} text-left`}>Ảnh</th>
                <th className={`${thCls} text-left`}>Trạng thái</th>
              </tr>
            </thead>
            <tbody className="bg-white">
              {shown.map((t) => (
                <tr key={t.Id} className="border-b border-slate-100 align-top">
                  <td className={`${tdCls} whitespace-nowrap`}>
                    <p className="font-mono text-slate-800">{t.Code}</p>
                    <p className="text-slate-400">{fmtShort(t.CreatedAt)}</p>
                    <p className="text-slate-400">{t.CreatedBy}</p>
                  </td>
                  <td className={tdCls}>
                    {t.Items.map((i, k) => (
                      <p key={k} className="text-slate-800">
                        <span className="font-mono text-rose-700">
                          {fmtQty(i.qty)}
                        </span>{" "}
                        {i.unit || ""} {i.name}
                      </p>
                    ))}
                  </td>
                  <td className={`${tdCls} text-slate-600 max-w-xs`}>
                    <Badge tone={t.WasteType === "expired" ? "amber" : "red"}>
                      {t.WasteType === "expired" ? "Hết hạn" : "Hỏng"}
                    </Badge>
                    {t.Detail && (
                      <p className="mt-1 whitespace-pre-line line-clamp-4">
                        {t.Detail}
                      </p>
                    )}
                  </td>
                  <td className={`${tdCls} text-right font-mono`}>
                    {fmtMoney(costOf(t))}
                  </td>
                  <td className={tdCls}>
                    <div className="flex flex-wrap gap-1 max-w-[220px]">
                      {t.Photos.map((p) => (
                        <a
                          key={p.id}
                          href={p.url}
                          target="_blank"
                          rel="noreferrer"
                          className="block h-12 w-12 rounded border border-slate-200 overflow-hidden"
                        >
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={p.url}
                            alt={p.name}
                            className="h-full w-full object-cover"
                          />
                        </a>
                      ))}
                      {!t.Photos.length && (
                        <span className="text-slate-400">—</span>
                      )}
                    </div>
                  </td>
                  <td className={`${tdCls} whitespace-nowrap`}>
                    {t.Status === "cancelled" ? (
                      <Badge tone="neutral">Đã bỏ việc</Badge>
                    ) : t.DisposedAt ? (
                      <>
                        <Badge tone="green">Đã huỷ</Badge>
                        <p className="text-slate-400 mt-0.5">
                          {t.DisposedBy} · {fmtShort(t.DisposedAt)}
                        </p>
                      </>
                    ) : (
                      <>
                        <Badge tone="amber">Chờ huỷ</Badge>
                        {t.AssignedGroupName && (
                          <p className="text-slate-400 mt-0.5">
                            {t.AssignedGroupName}
                          </p>
                        )}
                      </>
                    )}
                  </td>
                </tr>
              ))}
              {!shown.length && (
                <tr>
                  <td colSpan={6} className="py-10 text-center text-slate-400">
                    Không có việc huỷ hàng nào trong khoảng này
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        )}
      </div>
    </>
  );
}

/* ======================= Huỷ hàng hết hạn ======================= */
function WasteExpiredModal({
  data,
  ids,
  onClose,
  onDone,
}: {
  data: ExpiryData;
  ids: number[] | "all";
  onClose: () => void;
  onDone: () => void;
}) {
  const { toast } = useApp();
  const api = useChatApi();
  const [saving, setSaving] = useState(false);
  const targets = data.items.filter(
    (i) => i.ExpiredQty > 0 && (ids === "all" || ids.includes(i.MenuItemId)),
  );
  const total = targets.reduce((a, i) => a + i.ExpiredQty * i.CostPrice, 0);

  const submit = async () => {
    setSaving(true);
    try {
      const r = await api<{ wasted: any[]; unitsRemoved: number }>(
        "/api/finished-goods/expiry",
        {
          method: "POST",
          body: {
            action: "waste_expired",
            menuItemIds: ids === "all" ? undefined : ids,
          },
        },
      );
      toast(
        r.wasted.length
          ? `Đã ghi huỷ ${r.wasted.length} món hết hạn`
          : "Không còn hàng hết hạn để huỷ",
        "success",
      );
      onDone();
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      title="Huỷ hàng hết hạn"
      subtitle="Ghi huỷ đúng số đã quá hạn của mỗi món, lý do “Hết hạn sử dụng”"
      onClose={() => !saving && onClose()}
      footer={
        <>
          <button className={btnSecondary} onClick={onClose} disabled={saving}>
            Huỷ bỏ
          </button>
          <button
            className={btnPrimary}
            onClick={submit}
            disabled={saving || !targets.length}
          >
            <Icon name="trash" />{" "}
            {saving ? "Đang ghi..." : `Xác nhận huỷ ${targets.length} món`}
          </button>
        </>
      }
    >
      <div className="p-5 text-xs space-y-2">
        {targets.length === 0 ? (
          <p className="text-slate-500">Không còn hàng hết hạn.</p>
        ) : (
          <>
            <div className="border border-slate-200 rounded-md divide-y divide-slate-100">
              {targets.map((i) => (
                <div
                  key={i.MenuItemId}
                  className="px-3 py-1.5 flex justify-between gap-3"
                >
                  <span className="text-slate-800">{i.Name}</span>
                  <span className="font-mono text-rose-700">
                    −{fmtQty(i.ExpiredQty)} {i.Unit}
                    {i.CostPrice ? (
                      <span className="text-slate-400">
                        {" "}
                        · {fmtMoney(i.ExpiredQty * i.CostPrice)}đ
                      </span>
                    ) : null}
                  </span>
                </div>
              ))}
            </div>
            <p className="text-slate-600">
              Tổng giá vốn huỷ: <b className="font-mono">{fmtMoney(total)}đ</b>.
              Các chiếc bánh bày trên web đã hết hạn cũng được gỡ.
            </p>
          </>
        )}
      </div>
    </Modal>
  );
}

/* ======================= Cài đặt hạn dùng ======================= */
function ExpirySettingsModal({
  data,
  onClose,
  onSaved,
}: {
  data: ExpiryData;
  onClose: () => void;
  onSaved: () => void;
}) {
  const { toast } = useApp();
  const api = useChatApi();
  const [defaultDays, setDefaultDays] = useState(
    String(data.settings.defaultDays),
  );
  const [warnDays, setWarnDays] = useState(String(data.settings.warnDays));
  const [items, setItems] = useState(
    data.items.filter((i) => i.IsActive || i.OnHand > 0),
  );
  const [search, setSearch] = useState("");
  const [onlyCustom, setOnlyCustom] = useState(false);
  const [bulkCat, setBulkCat] = useState(
    () => data.items.map((i) => i.Category || "").sort()[0] ?? "",
  );
  const [bulkDays, setBulkDays] = useState("");
  const [saving, setSaving] = useState(false);
  const categories = useMemo(
    () => Array.from(new Set(items.map((i) => i.Category || ""))).sort(),
    [items],
  );
  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter(
      (i) =>
        (!onlyCustom || i.ShelfLifeDays) &&
        (!q || `${i.Code} ${i.Name}`.toLowerCase().includes(q)),
    );
  }, [items, search, onlyCustom]);
  const customCount = items.filter((i) => i.ShelfLifeDays).length;
  const [zaloEnabled, setZaloEnabled] = useState(data.settings.zaloEnabled);
  const [zaloTime, setZaloTime] = useState(data.settings.zaloTime);
  const [zaloStatus, setZaloStatus] = useState(data.zaloStatus || null);
  const [sending, setSending] = useState(false);
  const [wasteAutoEnabled, setWasteAutoEnabled] = useState(
    data.settings.wasteAutoEnabled ?? true,
  );
  const [wasteAutoTime, setWasteAutoTime] = useState(
    data.settings.wasteAutoTime || "21:00",
  );
  const [wasteStatus, setWasteStatus] = useState(data.wasteStatus || null);
  const [scanning, setScanning] = useState(false);

  const createWasteNow = async () => {
    setScanning(true);
    try {
      const r = await api<{ message: string; task: { Code: string } | null }>(
        "/api/finished-goods/expiry",
        {
          method: "POST",
          body: { action: "create_waste_task" },
        },
      );
      setWasteStatus({
        at: new Date().toISOString(),
        ok: true,
        message: r.message,
        taskCode: r.task?.Code ?? null,
      });
      toast(r.message, "success");
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setScanning(false);
    }
  };

  const sendZaloNow = async () => {
    setSending(true);
    try {
      const r = await api<{
        at: string;
        ok: boolean;
        message: string;
        count: number;
      }>("/api/finished-goods/expiry", {
        method: "POST",
        body: { action: "send_zalo" },
      });
      setZaloStatus(r);
      toast(r.message, "success");
    } catch (e) {
      setZaloStatus({
        at: new Date().toISOString(),
        ok: false,
        message: (e as Error).message,
        count: 0,
      });
      toast((e as Error).message, "error");
    } finally {
      setSending(false);
    }
  };

  const saveGeneral = async () => {
    setSaving(true);
    try {
      await api("/api/finished-goods/expiry", {
        method: "PUT",
        body: {
          defaultDays: Number(defaultDays),
          warnDays: Number(warnDays),
          zaloEnabled,
          zaloTime,
          wasteAutoEnabled,
          wasteAutoTime,
        },
      });
      toast("Đã lưu cài đặt hạn dùng", "success");
      onSaved();
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setSaving(false);
    }
  };

  const saveItem = async (item: ExpiryItem, raw: string) => {
    const days = raw.trim() === "" ? null : Number(raw);
    if (days === item.ShelfLifeDays) return;
    try {
      await api("/api/finished-goods/expiry", {
        method: "PUT",
        body: { menuItemId: item.MenuItemId, shelfLifeDays: days },
      });
      setItems((list) =>
        list.map((i) =>
          i.MenuItemId === item.MenuItemId ? { ...i, ShelfLifeDays: days } : i,
        ),
      );
      onSaved();
    } catch (e) {
      toast((e as Error).message, "error");
    }
  };

  const saveBulk = async () => {
    const days = bulkDays.trim() === "" ? null : Number(bulkDays);
    try {
      const r = await api<{ updated: number }>("/api/finished-goods/expiry", {
        method: "PUT",
        body: { category: bulkCat, shelfLifeDays: days },
      });
      setItems((list) =>
        list.map((i) =>
          (i.Category || "") === bulkCat ? { ...i, ShelfLifeDays: days } : i,
        ),
      );
      toast(
        `Đã đặt hạn dùng cho ${r.updated} món nhóm "${bulkCat || "Không nhóm"}"`,
        "success",
      );
      onSaved();
    } catch (e) {
      toast((e as Error).message, "error");
    }
  };

  const d = Number(defaultDays) || 1;
  return (
    <Modal
      title="Cài đặt hạn dùng bánh thành phẩm"
      onClose={onClose}
      width="max-w-2xl"
    >
      <div className="p-5 space-y-4 text-xs">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
          <div>
            <label className={labelCls}>Hạn dùng mặc định (ngày)</label>
            <input
              className={fieldCls}
              type="number"
              min={1}
              max={365}
              value={defaultDays}
              onChange={(e) => setDefaultDays(e.target.value)}
            />
          </div>
          <div>
            <label className={labelCls}>Cảnh báo trước (ngày)</label>
            <input
              className={fieldCls}
              type="number"
              min={0}
              max={30}
              value={warnDays}
              onChange={(e) => setWarnDays(e.target.value)}
            />
          </div>
          <button
            className={btnPrimary}
            onClick={saveGeneral}
            disabled={saving}
          >
            <Icon name="save" /> {saving ? "Đang lưu..." : "Lưu cài đặt chung"}
          </button>
        </div>
        <p className="text-[11px] text-slate-500 bg-slate-50 border border-slate-200 rounded-md px-3 py-2">
          Mọi món tự dùng hạn <b>{d} ngày</b> — làm ngày 1 thì bán được đến hết
          ngày {d}, sang ngày {d + 1} là hết hạn. Cảnh báo “sắp hết hạn” khi còn
          ≤ {Number(warnDays) || 0} ngày. Chỉ cần đặt riêng cho món có hạn khác.
        </p>

        <div className="border border-slate-200 rounded-md p-3 space-y-2">
          <div className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-2 font-semibold text-slate-700">
              <input
                type="checkbox"
                checked={zaloEnabled}
                onChange={(e) => setZaloEnabled(e.target.checked)}
              />
              Gửi Zalo báo hạn dùng mỗi sáng lúc
            </label>
            <input
              type="time"
              className={`${inputCls} w-28`}
              value={zaloTime}
              disabled={!zaloEnabled}
              onChange={(e) => setZaloTime(e.target.value)}
            />
            <button
              className={btnSecondary}
              onClick={sendZaloNow}
              disabled={sending}
            >
              <Icon name="send" /> {sending ? "Đang gửi..." : "Gửi thử ngay"}
            </button>
          </div>
          <p className="text-[11px] text-slate-500">
            Tin gồm: bánh đã hết hạn (cần huỷ), bánh hết hạn cuối hôm nay, bánh
            sắp hết hạn. Không có gì cần báo thì không gửi. Gửi qua kênh Zalo đã
            cấu hình ở Quản trị → Thông báo Zalo tồn kho. Đổi giờ / bật tắt xong
            bấm “Lưu cài đặt chung”.
          </p>
          {zaloStatus && (
            <p
              className={`text-[11px] ${zaloStatus.ok ? "text-slate-500" : "text-rose-700"}`}
            >
              Lần gần nhất {fmtShort(zaloStatus.at)}: {zaloStatus.message}
            </p>
          )}
        </div>

        <div className="border border-slate-200 rounded-md p-3 space-y-2">
          <div className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-2 font-semibold text-slate-700">
              <input
                type="checkbox"
                checked={wasteAutoEnabled}
                onChange={(e) => setWasteAutoEnabled(e.target.checked)}
              />
              Tự tạo việc Hủy hàng cho Tổ bán hàng mỗi tối lúc
            </label>
            <input
              type="time"
              className={`${inputCls} w-28`}
              value={wasteAutoTime}
              disabled={!wasteAutoEnabled}
              onChange={(e) => setWasteAutoTime(e.target.value)}
            />
            <button
              className={btnSecondary}
              onClick={createWasteNow}
              disabled={scanning}
            >
              <Icon name="trash" />{" "}
              {scanning ? "Đang quét..." : "Quét & tạo việc ngay"}
            </button>
          </div>
          <p className="text-[11px] text-slate-500">
            Quét toàn bộ kho thành phẩm: bánh đã hết hạn + bánh có hôm nay là
            ngày bán cuối → 1 việc Hủy hàng (chụp ảnh → xác nhận đã hủy, lúc đó
            mới trừ kho và ghi sổ hủy). Món đã có việc hủy chưa xong thì không
            tạo trùng. Không có bánh tới hạn thì không tạo việc. Đổi giờ / bật
            tắt xong bấm “Lưu cài đặt chung”.
          </p>
          {wasteStatus && (
            <p
              className={`text-[11px] ${wasteStatus.ok ? "text-slate-500" : "text-rose-700"}`}
            >
              Lần gần nhất {fmtShort(wasteStatus.at)}: {wasteStatus.message}
            </p>
          )}
        </div>

        <div className="border-t border-slate-200 pt-3 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-semibold text-slate-700">
              Đặt cho cả nhóm:
            </span>
            <select
              className={inputCls}
              value={bulkCat}
              onChange={(e) => setBulkCat(e.target.value)}
            >
              {categories.map((c) => (
                <option key={c} value={c}>
                  {c || "Không nhóm"}
                </option>
              ))}
            </select>
            <input
              className={`${inputCls} w-24`}
              type="number"
              min={1}
              placeholder={`${d} (mặc định)`}
              value={bulkDays}
              onChange={(e) => setBulkDays(e.target.value)}
            />
            <span className="text-slate-500">ngày</span>
            <button className={btnSecondary} onClick={saveBulk}>
              Áp dụng
            </button>
            <span className="text-[10px] text-slate-400">
              (để trống = về mặc định)
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <SearchInput
              value={search}
              onChange={setSearch}
              placeholder="Tìm món..."
            />
            <label className="flex items-center gap-1.5 text-slate-600">
              <input
                type="checkbox"
                checked={onlyCustom}
                onChange={(e) => setOnlyCustom(e.target.checked)}
              />
              Chỉ món đặt riêng ({customCount})
            </label>
          </div>

          <div className="max-h-[45vh] overflow-y-auto custom-scrollbar border border-slate-200 rounded-md">
            <table className="w-full text-xs">
              <thead className={theadCls}>
                <tr>
                  <th className={`${thCls} text-left`}>Món</th>
                  <th className={`${thCls} text-left`}>Nhóm</th>
                  <th className={`${thCls} text-right w-36`}>
                    Hạn dùng (ngày)
                  </th>
                </tr>
              </thead>
              <tbody className="bg-white">
                {shown.map((i) => (
                  <tr key={i.MenuItemId} className="border-b border-slate-100">
                    <td className={tdCls}>{i.Name}</td>
                    <td className={`${tdCls} text-slate-500`}>{i.Category}</td>
                    <td className={`${tdCls} text-right`}>
                      <input
                        key={`${i.MenuItemId}-${i.ShelfLifeDays}`}
                        className={`${inputCls} w-24 text-right ${i.ShelfLifeDays ? "border-[#c8773a] font-semibold" : ""}`}
                        type="number"
                        min={1}
                        max={365}
                        defaultValue={i.ShelfLifeDays ?? ""}
                        placeholder={`${d}`}
                        onBlur={(e) => saveItem(i, e.target.value)}
                        onKeyDown={(e) =>
                          e.key === "Enter" &&
                          (e.target as HTMLInputElement).blur()
                        }
                      />
                    </td>
                  </tr>
                ))}
                {!shown.length && (
                  <tr>
                    <td colSpan={3} className="py-6 text-center text-slate-400">
                      Không có món
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <p className="text-[10px] text-slate-400">
            Ô trống = theo mặc định. Nhập xong bấm Enter hoặc bấm ra ngoài để
            lưu.
          </p>
        </div>
      </div>
    </Modal>
  );
}

/* ======================= Kiểm kê / Huỷ hàng ======================= */
function AdjustModal({
  row: initialRow,
  rows,
  mode,
  expiredQty,
  onClose,
  onDone,
}: {
  row: StockRow | null;
  rows: StockRow[];
  mode: "count" | "waste";
  expiredQty: number;
  onClose: () => void;
  onDone: () => void;
}) {
  const { toast } = useApp();
  const api = useChatApi();
  const [itemId, setItemId] = useState<number>(initialRow?.MenuItemId || 0);
  const row = initialRow || rows.find((r) => r.MenuItemId === itemId) || null;
  const [qty, setQty] = useState(
    mode === "count" && initialRow ? String(initialRow.Qty) : "",
  );
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const n = Number(qty);
  const current = row?.Qty || 0;
  const delta = mode === "count" ? n - current : -n;
  const inStock = useMemo(() => rows.filter((r) => r.Qty > 0), [rows]);

  const submit = async () => {
    if (!row) return toast("Chọn món cần huỷ", "error");
    if (qty === "" || !Number.isFinite(n) || n < 0)
      return toast("Nhập số lượng hợp lệ", "error");
    if (mode === "waste" && !note.trim())
      return toast("Ghi lý do huỷ", "error");
    setSaving(true);
    try {
      await api("/api/finished-goods/adjust", {
        method: "POST",
        body: { menuItemId: row.MenuItemId, mode, qty: n, note },
      });
      toast(mode === "waste" ? "Đã ghi huỷ hàng" : "Đã ghi kiểm kê", "success");
      onDone();
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      title={
        mode === "waste"
          ? `Huỷ hàng${row ? ": " + row.Name : ""}`
          : `Kiểm kê: ${row?.Name || ""}`
      }
      subtitle={
        row
          ? `Tồn hiện tại: ${fmtQty(current)} ${row.Unit}${expiredQty > 0 ? ` · đã hết hạn ${fmtQty(expiredQty)}` : ""}`
          : undefined
      }
      onClose={() => !saving && onClose()}
      footer={
        <>
          <button className={btnSecondary} onClick={onClose} disabled={saving}>
            Huỷ bỏ
          </button>
          <button className={btnPrimary} onClick={submit} disabled={saving}>
            <Icon name="save" /> {saving ? "Đang lưu..." : "Lưu"}
          </button>
        </>
      }
    >
      <div className="p-5 space-y-3 text-xs">
        {!initialRow && (
          <div>
            <label className={labelCls}>Món *</label>
            <select
              className={fieldCls}
              value={itemId}
              onChange={(e) => setItemId(Number(e.target.value))}
            >
              <option value={0}>— Chọn món đang có hàng —</option>
              {inStock.map((r) => (
                <option key={r.MenuItemId} value={r.MenuItemId}>
                  {r.Name} (tồn {fmtQty(r.Qty)})
                </option>
              ))}
            </select>
          </div>
        )}
        <div>
          <label className={labelCls}>
            {mode === "waste" ? "Số lượng huỷ" : "Số đếm thực tế"}
          </label>
          <div className="flex gap-2">
            <input
              className={fieldCls}
              type="number"
              min={0}
              step="any"
              autoFocus
              value={qty}
              onChange={(e) => setQty(e.target.value)}
            />
            {mode === "waste" && expiredQty > 0 && (
              <button
                className={`${btnSecondary} whitespace-nowrap`}
                onClick={() => {
                  setQty(String(expiredQty));
                  setNote("Hết hạn sử dụng");
                }}
              >
                Số hết hạn ({fmtQty(expiredQty)})
              </button>
            )}
          </div>
          {qty !== "" && Number.isFinite(n) && row && (
            <p
              className={`mt-1 text-[11px] ${delta < 0 ? "text-rose-700" : delta > 0 ? "text-emerald-700" : "text-slate-500"}`}
            >
              {delta === 0
                ? "Không chênh lệch"
                : `Ghi ${delta > 0 ? "+" : ""}${fmtQty(delta)} → tồn mới ${fmtQty(current + delta)}`}
            </p>
          )}
        </div>
        <div>
          <label className={labelCls}>
            {mode === "waste" ? "Lý do huỷ *" : "Ghi chú"}
          </label>
          <input
            className={fieldCls}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder={mode === "waste" ? "VD: hết hạn, hỏng, rơi vỡ" : ""}
          />
          {mode === "waste" && (
            <div className="flex flex-wrap gap-1 mt-1.5">
              {WASTE_REASONS.map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => setNote(r)}
                  className={`px-2 py-0.5 rounded border text-[10px] ${
                    note === r
                      ? "border-[#c8773a] text-[#a35f2c] bg-[#fdf6ec]"
                      : "border-slate-200 text-slate-600 hover:bg-slate-50"
                  }`}
                >
                  {r}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </Modal>
  );
}
