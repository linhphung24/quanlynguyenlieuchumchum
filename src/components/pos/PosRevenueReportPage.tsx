'use client';

import React, { useState, useEffect, useCallback, useMemo } from 'react';
import { useApp } from '@/contexts/AppContext';
import { fmtPrice, fmtDate, toLocalDateStr } from '@/lib/utils';
import { PosOrder, PosReceiptTemplate } from '@/types';
import PosPrintReceiptModal from './PosPrintReceiptModal';
import DateInput from '@/components/shared/DateInput';
import {
  Badge,
  Divider,
  Icon,
  Kpi,
  KpiGrid,
  Modal,
  SearchInput,
  btnIcon,
  btnPrimary,
  btnSecondary,
  inputCls,
  rowIconBtn,
  tdCls,
  thCls,
  theadCls,
  toolbarCls,
} from '@/components/shared/ui';

interface RevenueSummary {
  totalOrders: number;
  completedOrdersCount: number;
  cancelledOrdersCount: number;
  cancelledAmount: number;
  totalRevenue: number;
  totalSubtotal: number;
  totalDiscount: number;
  totalVat: number;
  averageOrderValue: number;
  cashRevenue: number;
  cashOrdersCount: number;
  qrRevenue: number;
  qrOrdersCount: number;
  otherRevenue: number;
  otherOrdersCount: number;
  dineInRevenue: number;
  dineInCount: number;
  takeawayRevenue: number;
  takeawayCount: number;
  deliveryRevenue: number;
  deliveryCount: number;
}

interface TimelineDataPoint {
  label: string;
  revenue: number;
  orderCount: number;
  cash: number;
  qr: number;
}

interface TopItem {
  rank: number;
  productName: string;
  unit: string;
  orderAppearances: number;
  totalQty: number;
  avgPrice: number;
  totalAmount: number;
  percentOfTotal: number;
}

export default function PosRevenueReportPage() {
  const { toast } = useApp();

  // Filter States
  const [periodPreset, setPeriodPreset] = useState<string>('today');
  const [fromDate, setFromDate] = useState<string>('');
  const [toDate, setToDate] = useState<string>('');
  const [paymentMethod, setPaymentMethod] = useState<string>('all');
  const [orderType, setOrderType] = useState<string>('all');
  const [cashier, setCashier] = useState<string>('all');
  const [orderStatus, setOrderStatus] = useState<string>('completed');
  // Cửa hàng: 'all' = mọi cửa hàng (kèm bảng tách doanh thu từng địa điểm)
  const [store, setStore] = useState<string>('all');
  const [storesList, setStoresList] = useState<{ Id: number; Name: string }[]>([]);
  const [byStore, setByStore] = useState<
    { storeId: number; storeName: string; orders: number; revenue: number; cash: number; nonCash: number }[]
  >([]);

  // Search in table
  const [searchQuery, setSearchQuery] = useState('');

  // Data States
  const [loading, setLoading] = useState(false);
  const [summary, setSummary] = useState<RevenueSummary | null>(null);
  const [timeline, setTimeline] = useState<TimelineDataPoint[]>([]);
  const [topItems, setTopItems] = useState<TopItem[]>([]);
  const [orders, setOrders] = useState<any[]>([]);
  const [cashiersList, setCashiersList] = useState<string[]>([]);
  const [isSingleDay, setIsSingleDay] = useState(true);

  // Selected Order for Detail Modal & Reprint
  const [selectedOrder, setSelectedOrder] = useState<PosOrder | null>(null);
  const [loadingOrderDetail, setLoadingOrderDetail] = useState(false);
  const [receiptTemplate, setReceiptTemplate] = useState<PosReceiptTemplate | null>(null);
  const [showPrintModal, setShowPrintModal] = useState(false);

  // Hover state for chart
  const [hoveredBar, setHoveredBar] = useState<TimelineDataPoint | null>(null);

  // Initialize date range based on preset
  useEffect(() => {
    const now = new Date();
    const y = now.getFullYear();
    const m = now.getMonth();
    const todayStr = toLocalDateStr(now);

    if (periodPreset === 'today') {
      setFromDate(todayStr);
      setToDate(todayStr);
    } else if (periodPreset === 'yesterday') {
      const yDate = new Date();
      yDate.setDate(yDate.getDate() - 1);
      const yStr = toLocalDateStr(yDate);
      setFromDate(yStr);
      setToDate(yStr);
    } else if (periodPreset === '7days') {
      const past7 = new Date();
      past7.setDate(past7.getDate() - 6);
      setFromDate(toLocalDateStr(past7));
      setToDate(todayStr);
    } else if (periodPreset === 'this_month') {
      const start = toLocalDateStr(new Date(y, m, 1));
      setFromDate(start);
      setToDate(todayStr);
    } else if (periodPreset === 'last_month') {
      const start = toLocalDateStr(new Date(y, m - 1, 1));
      const end = toLocalDateStr(new Date(y, m, 0));
      setFromDate(start);
      setToDate(end);
    }
  }, [periodPreset]);

  // Load receipt template
  useEffect(() => {
    fetch('/api/pos/receipt-template')
      .then((res) => res.json())
      .then((data) => {
        if (data && !data.error) setReceiptTemplate(data);
      })
      .catch(() => {});
  }, []);

  // Fetch Report Data
  const loadReport = useCallback(async () => {
    if (!fromDate || !toDate) return;
    setLoading(true);
    try {
      const params = new URLSearchParams({
        fromDate,
        toDate,
        paymentMethod,
        orderType,
        cashier,
        status: orderStatus,
        store,
      });

      const res = await fetch(`/api/pos/reports/revenue?${params.toString()}`);
      const data = await res.json();

      if (!res.ok) {
        throw new Error(data.error || 'Lỗi tải báo cáo doanh thu');
      }

      setSummary(data.summary);
      setTimeline(data.timeline || []);
      setTopItems(data.topItems || []);
      setOrders(data.orders || []);
      setCashiersList(data.cashiers || []);
      setStoresList(data.stores || []);
      setByStore(data.byStore || []);
      setIsSingleDay(Boolean(data.period?.isSingleDay));
    } catch (err: any) {
      console.error(err);
      toast(err.message || 'Lỗi kết nối máy chủ', 'error');
    } finally {
      setLoading(false);
    }
  }, [fromDate, toDate, paymentMethod, orderType, cashier, orderStatus, store, toast]);

  useEffect(() => {
    loadReport();
  }, [loadReport]);

  // View Order Detail
  const handleViewOrder = async (orderId: number) => {
    setLoadingOrderDetail(true);
    try {
      const res = await fetch(`/api/pos/orders/${orderId}`);
      const data = await res.json();
      if (res.ok) {
        setSelectedOrder(data);
      } else {
        toast(data.error || 'Lỗi lấy chi tiết đơn hàng', 'error');
      }
    } catch (err) {
      toast('Lỗi kết nối khi tải chi tiết đơn', 'error');
    } finally {
      setLoadingOrderDetail(false);
    }
  };

  // Reprint Order
  const handleReprintOrder = async (order: any) => {
    if (order.Details && order.Details.length > 0) {
      setSelectedOrder(order);
      setShowPrintModal(true);
    } else {
      setLoadingOrderDetail(true);
      try {
        const res = await fetch(`/api/pos/orders/${order.Id}`);
        const data = await res.json();
        if (res.ok) {
          setSelectedOrder(data);
          setShowPrintModal(true);
        } else {
          toast(data.error || 'Lỗi tải đơn để in', 'error');
        }
      } catch (err) {
        toast('Lỗi khi tải đơn', 'error');
      } finally {
        setLoadingOrderDetail(false);
      }
    }
  };

  // Export CSV
  const handleExportCSV = () => {
    if (!orders || orders.length === 0) {
      toast('Không có dữ liệu đơn hàng để xuất', 'info');
      return;
    }

    const headers = [
      'Mã đơn hàng',
      'Ngày giờ',
      'Bàn / Phòng',
      'Loại đơn',
      'Thu ngân',
      'Phương thức thanh toán',
      'Mã GD tham chiếu',
      'Số món',
      'Tạm tính (VNĐ)',
      'Giảm giá (VNĐ)',
      'Thành tiền (VNĐ)',
      'Trạng thái',
    ];

    const rows = orders.map((o) => [
      `"${o.OrderCode}"`,
      `"${o.PaidAt ? new Date(o.PaidAt).toLocaleString('vi-VN') : ''}"`,
      `"${o.TableName || 'Mang đi'}"`,
      `"${o.OrderType === 'dine_in' ? 'Tại bàn' : o.OrderType === 'takeaway' ? 'Mang về' : 'Giao hàng'}"`,
      `"${o.CreatedBy || ''}"`,
      `"${o.PaymentMethod === 'cash' ? 'Tiền mặt' : o.PaymentMethod === 'qr_transfer' ? 'Chuyển khoản QR' : 'Thẻ / Khác'}"`,
      `"${o.TransactionRef || ''}"`,
      o.ItemCount || 0,
      o.Subtotal || 0,
      o.DiscountAmount || 0,
      o.FinalAmount || 0,
      `"${o.OrderStatus === 'completed' ? 'Hoàn thành' : 'Đã hủy'}"`,
    ]);

    const csvContent =
      '\uFEFF' +
      [headers.join(','), ...rows.map((r) => r.join(','))].join('\r\n');

    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `Bao_cao_doanh_thu_POS_${fromDate}_den_${toDate}.csv`;
    link.click();
    URL.revokeObjectURL(url);
    toast('Đã xuất báo cáo CSV thành công!', 'success');
  };

  // Print Executive Report
  const handlePrintReport = () => {
    window.print();
  };

  // Filtered orders list by search query
  const filteredOrders = useMemo(() => {
    if (!searchQuery.trim()) return orders;
    const q = searchQuery.toLowerCase().trim();
    return orders.filter(
      (o) =>
        (o.OrderCode && o.OrderCode.toLowerCase().includes(q)) ||
        (o.TableName && o.TableName.toLowerCase().includes(q)) ||
        (o.CustomerName && o.CustomerName.toLowerCase().includes(q)) ||
        (o.CustomerPhone && o.CustomerPhone.includes(q)) ||
        (o.TransactionRef && o.TransactionRef.toLowerCase().includes(q)) ||
        (o.CreatedBy && o.CreatedBy.toLowerCase().includes(q))
    );
  }, [orders, searchQuery]);

  // Max value for timeline chart
  const maxTimelineRevenue = useMemo(() => {
    if (!timeline || timeline.length === 0) return 1;
    return Math.max(...timeline.map((t) => t.revenue), 1);
  }, [timeline]);

  // Percentage calculations
  const totalRev = summary?.totalRevenue || 0;
  const cashPercent = totalRev > 0 ? Math.round(((summary?.cashRevenue || 0) / totalRev) * 100) : 0;
  const qrPercent = totalRev > 0 ? Math.round(((summary?.qrRevenue || 0) / totalRev) * 100) : 0;
  const otherPercent = totalRev > 0 ? Math.max(0, 100 - cashPercent - qrPercent) : 0;

  const PRESETS = [
    { id: 'today', label: 'Hôm nay' },
    { id: 'yesterday', label: 'Hôm qua' },
    { id: '7days', label: '7 ngày qua' },
    { id: 'this_month', label: 'Tháng này' },
    { id: 'last_month', label: 'Tháng trước' },
    { id: 'custom', label: 'Tuỳ chọn' },
  ];
  const ORDER_TYPE_LABEL = (t: string) => (t === 'dine_in' ? 'Tại bàn' : t === 'takeaway' ? 'Mang về' : 'Giao hàng');
  const sectionCls = 'bg-white border border-slate-200 rounded-lg overflow-hidden';
  const sectionHeadCls = 'px-4 py-2.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2';
  const sectionTitleCls = 'text-xs font-semibold text-slate-700 flex items-center gap-2';

  return (
    <div className="flex flex-col h-[calc(100vh-4rem)] bg-slate-50 text-slate-800 overflow-hidden print:h-auto print:overflow-visible print:bg-white">
      {/* Toolbar */}
      <div className={`${toolbarCls} print:hidden`}>
        <div className="flex flex-wrap items-center gap-2">
          <select value={periodPreset} onChange={(e) => setPeriodPreset(e.target.value)} className={inputCls}>
            {PRESETS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
          <DateInput
            value={fromDate}
            onChange={(e) => {
              setPeriodPreset('custom');
              setFromDate(e.target.value);
            }}
            className={inputCls}
            title="Từ ngày"
          />
          <span className="text-xs text-slate-400">→</span>
          <DateInput
            value={toDate}
            onChange={(e) => {
              setPeriodPreset('custom');
              setToDate(e.target.value);
            }}
            className={inputCls}
            title="Đến ngày"
          />
          <Divider />
          {storesList.length > 1 && (
            <select value={store} onChange={(e) => setStore(e.target.value)} className={inputCls} title="Cửa hàng">
              <option value="all">Mọi cửa hàng</option>
              {storesList.map((st) => (
                <option key={st.Id} value={String(st.Id)}>
                  {st.Name}
                </option>
              ))}
            </select>
          )}
          <select value={paymentMethod} onChange={(e) => setPaymentMethod(e.target.value)} className={inputCls}>
            <option value="all">Mọi phương thức</option>
            <option value="cash">Tiền mặt</option>
            <option value="qr_transfer">Chuyển khoản VietQR</option>
            <option value="card">Thẻ / Khác</option>
          </select>
          <select value={orderType} onChange={(e) => setOrderType(e.target.value)} className={inputCls}>
            <option value="all">Mọi hình thức</option>
            <option value="dine_in">Tại bàn</option>
            <option value="takeaway">Mang về</option>
            <option value="delivery">Giao hàng</option>
          </select>
          <select value={cashier} onChange={(e) => setCashier(e.target.value)} className={inputCls}>
            <option value="all">Mọi thu ngân</option>
            {cashiersList.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          <select value={orderStatus} onChange={(e) => setOrderStatus(e.target.value)} className={inputCls}>
            <option value="completed">Đơn hoàn thành</option>
            <option value="all">Tất cả đơn (cả đơn huỷ)</option>
            <option value="cancelled">Chỉ đơn huỷ</option>
          </select>
        </div>

        <div className="flex items-center gap-2">
          <button onClick={loadReport} disabled={loading} className={btnIcon} title="Tải lại dữ liệu">
            <Icon name="refresh" />
          </button>
          <button onClick={handleExportCSV} className={btnSecondary} title="Xuất file CSV (UTF-8, mở bằng Excel)">
            <Icon name="download" />
            Xuất Excel
          </button>
          <button onClick={handlePrintReport} className={btnPrimary}>
            <Icon name="print" />
            In báo cáo
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto custom-scrollbar print:overflow-visible">
        {/* Tiêu đề khi in */}
        <div className="hidden print:block mb-6 text-center border-b pb-4">
          <h1 className="text-xl font-bold uppercase text-slate-900 tracking-wider">CHUM CHUM BAKERY</h1>
          <h2 className="text-base font-bold uppercase text-slate-800 mt-3">BÁO CÁO DOANH THU BÁN HÀNG (POS)</h2>
          <p className="text-xs text-slate-600 mt-1">
            Từ ngày <strong>{fmtDate(fromDate)}</strong> đến ngày <strong>{fmtDate(toDate)}</strong>
          </p>
          <p className="text-[10px] text-slate-400 mt-0.5">Ngày xuất báo cáo: {new Date().toLocaleString('vi-VN')}</p>
        </div>

        {/* KPI */}
        <KpiGrid cols={4}>
          <Kpi
            label="Tổng doanh thu thực nhận"
            value={`${fmtPrice(summary?.totalRevenue || 0)} đ`}
            hint={`Đã giảm giá ${fmtPrice(summary?.totalDiscount || 0)} đ`}
          />
          <Kpi
            label="Đơn hoàn thành"
            value={summary?.completedOrdersCount || 0}
            hint={`TB/đơn ${fmtPrice(summary?.averageOrderValue || 0)} đ`}
          />
          <Kpi
            label="Tiền mặt"
            value={`${fmtPrice(summary?.cashRevenue || 0)} đ`}
            hint={`${summary?.cashOrdersCount || 0} đơn · ${cashPercent}%`}
          />
          <Kpi
            label="Chuyển khoản VietQR"
            value={`${fmtPrice(summary?.qrRevenue || 0)} đ`}
            hint={`${summary?.qrOrdersCount || 0} đơn · ${qrPercent}%`}
          />
        </KpiGrid>

        <div className="p-4 space-y-4 print:p-0">
          <p className="text-[11px] text-slate-500 print:hidden">
            Doanh thu bán hàng POS được đối soát riêng ở phân hệ Bán hàng, không tự cộng vào sổ kế toán (thu-chi mua nguyên
            liệu, công nợ nhà cung cấp).
          </p>

          {/* Doanh thu từng địa điểm kinh doanh */}
          {byStore.length > 1 && (
            <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
              <div className="px-4 py-2 border-b border-slate-200 text-sm font-semibold text-slate-700">Doanh thu theo cửa hàng</div>
              <table className="w-full text-sm">
                <thead className="bg-slate-50 text-xs text-slate-500">
                  <tr>
                    <th className="text-left px-4 py-2 font-medium">Cửa hàng</th>
                    <th className="text-right px-4 py-2 font-medium">Số đơn</th>
                    <th className="text-right px-4 py-2 font-medium">Tiền mặt</th>
                    <th className="text-right px-4 py-2 font-medium">Chuyển khoản / khác</th>
                    <th className="text-right px-4 py-2 font-medium">Doanh thu</th>
                  </tr>
                </thead>
                <tbody>
                  {byStore.map((r) => (
                    <tr key={r.storeId} className="border-t border-slate-100">
                      <td className="px-4 py-2">{r.storeName}</td>
                      <td className="px-4 py-2 text-right tabular-nums">{r.orders}</td>
                      <td className="px-4 py-2 text-right tabular-nums">{fmtPrice(r.cash)}</td>
                      <td className="px-4 py-2 text-right tabular-nums">{fmtPrice(r.nonCash)}</td>
                      <td className="px-4 py-2 text-right tabular-nums font-semibold">{fmtPrice(r.revenue)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot className="bg-slate-50 font-semibold">
                  <tr className="border-t border-slate-200">
                    <td className="px-4 py-2">Cộng</td>
                    <td className="px-4 py-2 text-right tabular-nums">{byStore.reduce((a, r) => a + r.orders, 0)}</td>
                    <td className="px-4 py-2 text-right tabular-nums">{fmtPrice(byStore.reduce((a, r) => a + r.cash, 0))}</td>
                    <td className="px-4 py-2 text-right tabular-nums">{fmtPrice(byStore.reduce((a, r) => a + r.nonCash, 0))}</td>
                    <td className="px-4 py-2 text-right tabular-nums">{fmtPrice(byStore.reduce((a, r) => a + r.revenue, 0))}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          )}

          {/* Biểu đồ + cơ cấu */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 print:hidden">
            <div className={`lg:col-span-2 ${sectionCls} flex flex-col`}>
              <div className={sectionHeadCls}>
                <div>
                  <h3 className={sectionTitleCls}>
                    <Icon name="chart" />
                    {isSingleDay ? `Doanh thu theo khung giờ (${fmtDate(fromDate)})` : 'Doanh thu theo ngày'}
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    {isSingleDay
                      ? 'Giờ cao điểm trong ngày'
                      : `Từ ngày ${fmtDate(fromDate)} đến ngày ${fmtDate(toDate)}`}
                  </p>
                </div>
                {hoveredBar && (
                  <div className="text-right">
                    <div className="text-xs font-semibold font-mono text-slate-900">{fmtPrice(hoveredBar.revenue)} đ</div>
                    <div className="text-[10px] text-slate-500">
                      {hoveredBar.orderCount} đơn ({hoveredBar.label})
                    </div>
                  </div>
                )}
              </div>

              <div className="px-4 pb-3 flex-1">
                {timeline.length === 0 ? (
                  <div className="h-48 flex items-center justify-center text-xs text-slate-400">
                    Chưa có dữ liệu bán hàng trong khoảng thời gian này
                  </div>
                ) : (
                  <div className="h-52 w-full pt-4 pb-2 flex items-end gap-1.5 overflow-x-auto custom-scrollbar">
                    {timeline.map((point, idx) => {
                      const heightPercent =
                        maxTimelineRevenue > 0 ? Math.max(6, Math.round((point.revenue / maxTimelineRevenue) * 100)) : 6;
                      const isHovered = hoveredBar?.label === point.label;
                      return (
                        <div
                          key={idx}
                          className="flex-1 min-w-[28px] max-w-[48px] h-full flex flex-col items-center justify-end group cursor-pointer"
                          onMouseEnter={() => setHoveredBar(point)}
                          onMouseLeave={() => setHoveredBar(null)}
                        >
                          <div className="w-full flex flex-col items-center justify-end h-40">
                            {point.revenue > 0 && (
                              <span
                                className={`text-[9px] font-semibold mb-1 transition-opacity ${
                                  isHovered ? 'opacity-100 text-slate-800' : 'opacity-0 group-hover:opacity-100 text-slate-500'
                                }`}
                              >
                                {Math.round(point.revenue / 1000)}k
                              </span>
                            )}
                            <div
                              style={{ height: `${heightPercent}%` }}
                              className={`w-full rounded-t transition-colors ${
                                point.revenue === 0 ? 'bg-slate-100' : isHovered ? 'bg-[#a35f2c]' : 'bg-[#c8773a]'
                              }`}
                            />
                          </div>
                          <span
                            className={`text-[9px] mt-1.5 truncate max-w-full text-center ${
                              isHovered ? 'font-semibold text-slate-800' : 'text-slate-400'
                            }`}
                          >
                            {isSingleDay ? point.label.replace(':00', 'h') : point.label.slice(5).replace('-', '/')}
                          </span>
                        </div>
                      );
                    })}
                  </div>
                )}
                <div className="flex items-center justify-between pt-2 border-t border-slate-100 text-[11px] text-slate-500">
                  <span className="flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-sm bg-[#c8773a] inline-block" />
                    Doanh thu hoàn tất
                  </span>
                  <span>Đơn vị: VNĐ</span>
                </div>
              </div>
            </div>

            <div className={sectionCls}>
              <div className={sectionHeadCls}>
                <h3 className={sectionTitleCls}>
                  <Icon name="wallet" />
                  Cơ cấu kênh thu tiền
                </h3>
              </div>
              <div className="p-4 space-y-3">
                {[
                  { label: 'Tiền mặt', value: summary?.cashRevenue || 0, pct: cashPercent, show: true },
                  { label: 'Chuyển khoản VietQR', value: summary?.qrRevenue || 0, pct: qrPercent, show: true },
                  { label: 'Thẻ / Khác', value: summary?.otherRevenue || 0, pct: otherPercent, show: (summary?.otherRevenue || 0) > 0 },
                ]
                  .filter((r) => r.show)
                  .map((r) => (
                    <div key={r.label}>
                      <div className="flex justify-between text-xs mb-1">
                        <span className="text-slate-700">{r.label}</span>
                        <span className="font-mono text-slate-800">
                          {fmtPrice(r.value)} đ <span className="text-slate-400">({r.pct}%)</span>
                        </span>
                      </div>
                      <div className="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
                        <div style={{ width: `${r.pct}%` }} className="h-full bg-[#c8773a] rounded-full" />
                      </div>
                    </div>
                  ))}

                <div className="pt-3 border-t border-slate-100">
                  <h4 className="text-[11px] text-slate-500 mb-2">Hình thức phục vụ</h4>
                  <table className="w-full text-xs">
                    <tbody className="divide-y divide-slate-100">
                      {[
                        { label: 'Tại bàn', count: summary?.dineInCount || 0, rev: summary?.dineInRevenue || 0 },
                        { label: 'Mang về', count: summary?.takeawayCount || 0, rev: summary?.takeawayRevenue || 0 },
                        { label: 'Giao hàng', count: summary?.deliveryCount || 0, rev: summary?.deliveryRevenue || 0 },
                      ].map((r) => (
                        <tr key={r.label}>
                          <td className="py-1.5 text-slate-700">{r.label}</td>
                          <td className="py-1.5 text-right text-slate-500">{r.count} đơn</td>
                          <td className="py-1.5 text-right font-mono text-slate-800">{fmtPrice(r.rev)} đ</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          </div>

          {/* Món bán chạy */}
          <div className={sectionCls}>
            <div className={sectionHeadCls}>
              <div>
                <h3 className={sectionTitleCls}>
                  <Icon name="trend" />
                  Món bán chạy
                </h3>
                <p className="text-[11px] text-slate-500">Xếp theo doanh thu trong kỳ báo cáo</p>
              </div>
              <Badge>{topItems.length} món đã bán</Badge>
            </div>
            <div className="overflow-x-auto custom-scrollbar">
              <table className="w-full text-left text-xs">
                <thead className={theadCls}>
                  <tr>
                    <th className={`${thCls} w-12 text-center`}>#</th>
                    <th className={thCls}>Tên món</th>
                    <th className={`${thCls} text-center`}>ĐVT</th>
                    <th className={`${thCls} text-center`}>Số lượt gọi</th>
                    <th className={`${thCls} text-right`}>Tổng số lượng</th>
                    <th className={`${thCls} text-right`}>Đơn giá TB</th>
                    <th className={`${thCls} text-right`}>Doanh thu</th>
                    <th className={`${thCls} text-right w-28`}>Tỷ trọng</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {topItems.length === 0 ? (
                    <tr>
                      <td colSpan={8} className="py-8 text-center text-slate-400">
                        Chưa có dữ liệu món bán trong khoảng thời gian này
                      </td>
                    </tr>
                  ) : (
                    topItems.map((item) => (
                      <tr key={item.rank} className="hover:bg-slate-50">
                        <td className={`${tdCls} text-center font-mono text-slate-400`}>{item.rank}</td>
                        <td className={`${tdCls} font-medium text-slate-800`}>{item.productName}</td>
                        <td className={`${tdCls} text-center text-slate-500`}>{item.unit}</td>
                        <td className={`${tdCls} text-center text-slate-600`}>{item.orderAppearances} lần</td>
                        <td className={`${tdCls} text-right font-mono text-slate-800`}>{item.totalQty.toLocaleString('vi-VN')}</td>
                        <td className={`${tdCls} text-right font-mono text-slate-600`}>{fmtPrice(item.avgPrice)}</td>
                        <td className={`${tdCls} text-right font-mono font-semibold text-slate-900`}>{fmtPrice(item.totalAmount)}</td>
                        <td className={`${tdCls} text-right`}>
                          <div className="flex items-center justify-end gap-1.5">
                            <span className="text-[10px] text-slate-500">{item.percentOfTotal}%</span>
                            <div className="w-12 h-1.5 bg-slate-100 rounded-full overflow-hidden">
                              <div
                                style={{ width: `${Math.min(100, item.percentOfTotal * 2)}%` }}
                                className="h-full bg-[#c8773a] rounded-full"
                              />
                            </div>
                          </div>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Danh sách hoá đơn */}
          <div className={sectionCls}>
            <div className={sectionHeadCls}>
              <div>
                <h3 className={sectionTitleCls}>
                  <Icon name="receipt" />
                  Hoá đơn bán hàng ({filteredOrders.length})
                </h3>
                <p className="text-[11px] text-slate-500">Mọi đơn phát sinh trong khoảng thời gian đã chọn</p>
              </div>
              <div className="print:hidden">
                <SearchInput
                  value={searchQuery}
                  onChange={setSearchQuery}
                  placeholder="Mã đơn, bàn, khách, thu ngân..."
                  className="w-64"
                />
              </div>
            </div>
            <div className="overflow-x-auto custom-scrollbar">
              <table className="w-full text-left text-xs">
                <thead className={theadCls}>
                  <tr>
                    <th className={thCls}>Mã hoá đơn</th>
                    <th className={thCls}>Thời gian</th>
                    <th className={thCls}>Khu vực / bàn</th>
                    <th className={thCls}>Hình thức</th>
                    <th className={thCls}>Thu ngân</th>
                    <th className={thCls}>Thanh toán</th>
                    <th className={`${thCls} text-center`}>Số món</th>
                    <th className={`${thCls} text-right`}>Giảm giá</th>
                    <th className={`${thCls} text-right`}>Thành tiền</th>
                    <th className={`${thCls} text-center w-20 print:hidden`}></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {filteredOrders.length === 0 ? (
                    <tr>
                      <td colSpan={10} className="py-8 text-center text-slate-400">
                        Không tìm thấy hoá đơn nào phù hợp với bộ lọc
                      </td>
                    </tr>
                  ) : (
                    filteredOrders.map((ord) => {
                      const isCancelled = ord.OrderStatus === 'cancelled';
                      return (
                        <tr
                          key={ord.Id}
                          className={`hover:bg-slate-50 ${isCancelled ? 'opacity-70' : ''}`}
                          onDoubleClick={() => handleViewOrder(ord.Id)}
                        >
                          <td className={tdCls}>
                            <span className="font-semibold font-mono text-slate-800">{ord.OrderCode}</span>
                            {isCancelled && (
                              <span className="ml-2">
                                <Badge tone="red">Đã huỷ</Badge>
                              </span>
                            )}
                          </td>
                          <td className={`${tdCls} text-slate-600`}>
                            {ord.PaidAt
                              ? new Date(ord.PaidAt).toLocaleString('vi-VN', {
                                  hour: '2-digit',
                                  minute: '2-digit',
                                  day: '2-digit',
                                  month: '2-digit',
                                  year: 'numeric',
                                })
                              : ord.CreatedAt
                              ? new Date(ord.CreatedAt).toLocaleString('vi-VN', {
                                  hour: '2-digit',
                                  minute: '2-digit',
                                  day: '2-digit',
                                  month: '2-digit',
                                })
                              : '-'}
                          </td>
                          <td className={`${tdCls} text-slate-700`}>{ord.TableName || 'Khách mang đi'}</td>
                          <td className={tdCls}>
                            <Badge>{ORDER_TYPE_LABEL(ord.OrderType)}</Badge>
                          </td>
                          <td className={`${tdCls} text-slate-600`}>{ord.CreatedBy || '-'}</td>
                          <td className={`${tdCls} text-slate-700`}>
                            {ord.PaymentMethod === 'cash' ? (
                              'Tiền mặt'
                            ) : ord.PaymentMethod === 'qr_transfer' ? (
                              <span className="inline-flex items-center gap-1">
                                VietQR
                                {ord.TransactionRef && (
                                  <span className="text-[10px] text-slate-400 truncate max-w-[80px]" title={ord.TransactionRef}>
                                    ({ord.TransactionRef})
                                  </span>
                                )}
                              </span>
                            ) : (
                              <span className="text-slate-500">{ord.PaymentMethod || 'Chưa TT'}</span>
                            )}
                          </td>
                          <td className={`${tdCls} text-center text-slate-700`}>{ord.ItemCount || 0}</td>
                          <td className={`${tdCls} text-right font-mono text-slate-500`}>
                            {ord.DiscountAmount > 0 ? `-${fmtPrice(ord.DiscountAmount)}` : '-'}
                          </td>
                          <td className={`${tdCls} text-right font-mono font-semibold text-slate-900`}>
                            {fmtPrice(ord.FinalAmount)}
                          </td>
                          <td className={`${tdCls} text-center print:hidden`}>
                            <div className="flex items-center justify-center gap-0.5">
                              <button onClick={() => handleViewOrder(ord.Id)} className={rowIconBtn} title="Xem chi tiết đơn hàng">
                                <Icon name="eye" />
                              </button>
                              <button onClick={() => handleReprintOrder(ord)} className={rowIconBtn} title="In lại hoá đơn K80">
                                <Icon name="print" />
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
          </div>

          {/* Ký tên khi in */}
          <div className="hidden print:grid grid-cols-3 gap-6 pt-12 mt-12 border-t text-center text-xs">
            <div>
              <p className="font-bold uppercase text-slate-800">Người lập báo cáo</p>
              <p className="text-[10px] text-slate-400 italic mt-0.5">(Ký & ghi rõ họ tên)</p>
              <div className="h-16" />
            </div>
            <div>
              <p className="font-bold uppercase text-slate-800">Quản lý bán hàng</p>
              <p className="text-[10px] text-slate-400 italic mt-0.5">(Ký & ghi rõ họ tên)</p>
              <div className="h-16" />
            </div>
            <div>
              <p className="font-bold uppercase text-slate-800">Chủ cơ sở</p>
              <p className="text-[10px] text-slate-400 italic mt-0.5">(Ký & ghi rõ họ tên)</p>
              <div className="h-16" />
            </div>
          </div>
        </div>
      </div>

      {/* Chi tiết đơn */}
      {selectedOrder && !showPrintModal && (
        <Modal
          title={`Hoá đơn bán hàng ${selectedOrder.OrderCode}`}
          subtitle={`Bàn: ${selectedOrder.TableName || 'Mang đi'} · Thu ngân: ${selectedOrder.CreatedBy || '-'}`}
          onClose={() => setSelectedOrder(null)}
          width="max-w-2xl"
          footer={
            <>
              <button onClick={() => setSelectedOrder(null)} className={btnSecondary}>
                Đóng
              </button>
              <button onClick={() => setShowPrintModal(true)} className={btnPrimary}>
                <Icon name="print" />
                In lại hoá đơn K80
              </button>
            </>
          }
        >
          <div className="p-5 space-y-4">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
              <div>
                <span className="text-slate-400 block text-[11px]">Thời gian TT</span>
                <span className="text-slate-800">
                  {selectedOrder.PaidAt ? new Date(selectedOrder.PaidAt).toLocaleString('vi-VN') : '-'}
                </span>
              </div>
              <div>
                <span className="text-slate-400 block text-[11px]">Hình thức</span>
                <span className="text-slate-800">{ORDER_TYPE_LABEL(selectedOrder.OrderType)}</span>
              </div>
              <div>
                <span className="text-slate-400 block text-[11px]">Phương thức</span>
                <span className="text-slate-800">
                  {selectedOrder.PaymentMethod === 'cash' ? 'Tiền mặt' : 'Chuyển khoản QR'}
                </span>
              </div>
              <div>
                <span className="text-slate-400 block text-[11px]">Trạng thái</span>
                <Badge tone={selectedOrder.OrderStatus === 'completed' ? 'green' : selectedOrder.OrderStatus === 'cancelled' ? 'red' : 'neutral'}>
                  {selectedOrder.OrderStatus === 'completed' ? 'Hoàn thành' : selectedOrder.OrderStatus}
                </Badge>
              </div>
            </div>

            {(selectedOrder.CustomerName || selectedOrder.CustomerPhone) && (
              <div className="flex items-center justify-between text-xs px-3 py-2 bg-[#fdf6ec] rounded-md border border-[#f0dcc6]">
                <div className="flex items-center gap-1.5 text-slate-800">
                  <Icon name="user" />
                  <span className="font-medium">{selectedOrder.CustomerName || 'Khách lẻ'}</span>
                  {selectedOrder.CustomerPhone && <span className="text-slate-500 font-mono">({selectedOrder.CustomerPhone})</span>}
                </div>
                {Boolean(selectedOrder.PointsEarned && selectedOrder.PointsEarned > 0) && (
                  <span className="text-[11px] font-semibold text-[#a35f2c]">+{selectedOrder.PointsEarned} điểm</span>
                )}
              </div>
            )}

            {selectedOrder.Note && (
              <div className="text-xs">
                <span className="text-slate-500 block mb-0.5">Ghi chú đơn hàng</span>
                <p className="whitespace-pre-wrap text-slate-700 leading-relaxed">{selectedOrder.Note}</p>
              </div>
            )}

            <div className="border border-slate-200 rounded-md overflow-hidden">
              <table className="w-full text-left text-xs">
                <thead className={theadCls}>
                  <tr>
                    <th className={thCls}>Món</th>
                    <th className={`${thCls} text-center`}>ĐVT</th>
                    <th className={`${thCls} text-right`}>Đơn giá</th>
                    <th className={`${thCls} text-center`}>SL</th>
                    <th className={`${thCls} text-right`}>Thành tiền</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {selectedOrder.Details && selectedOrder.Details.length > 0 ? (
                    selectedOrder.Details.map((d, i) => (
                      <tr key={i}>
                        <td className={tdCls}>
                          <span className="font-medium text-slate-800">{d.ProductName}</span>
                          {d.Note && <span className="block text-[10px] text-slate-400">({d.Note})</span>}
                        </td>
                        <td className={`${tdCls} text-center text-slate-500`}>{d.Unit}</td>
                        <td className={`${tdCls} text-right font-mono text-slate-600`}>{fmtPrice(d.Price)}</td>
                        <td className={`${tdCls} text-center font-semibold text-slate-800`}>{d.Quantity}</td>
                        <td className={`${tdCls} text-right font-mono font-semibold text-slate-800`}>{fmtPrice(d.Subtotal)}</td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan={5} className="py-4 text-center text-slate-400">
                        Không có chi tiết món
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>

            <div className="space-y-1 text-xs">
              <div className="flex justify-between text-slate-600">
                <span>Tiền hàng</span>
                <span className="font-mono">{fmtPrice(selectedOrder.Subtotal)} đ</span>
              </div>
              {selectedOrder.DiscountAmount > 0 && (
                <div className="flex justify-between text-rose-600">
                  <span>Chiết khấu</span>
                  <span className="font-mono">-{fmtPrice(selectedOrder.DiscountAmount)} đ</span>
                </div>
              )}
              {selectedOrder.VatAmount > 0 && (
                <div className="flex justify-between text-slate-600">
                  <span>Thuế VAT</span>
                  <span className="font-mono">+{fmtPrice(selectedOrder.VatAmount)} đ</span>
                </div>
              )}
              <div className="flex justify-between text-sm font-semibold text-slate-900 pt-1.5 border-t border-slate-200">
                <span>Khách thanh toán</span>
                <span className="font-mono">{fmtPrice(selectedOrder.FinalAmount)} đ</span>
              </div>
              {selectedOrder.PaymentMethod === 'cash' && (
                <div className="flex justify-between text-[11px] text-slate-500 pt-1">
                  <span>Tiền khách đưa: {fmtPrice(selectedOrder.CashReceived)} đ</span>
                  <span>Tiền trả lại: {fmtPrice(selectedOrder.CashChange)} đ</span>
                </div>
              )}
            </div>
          </div>
        </Modal>
      )}

      {/* Print Receipt Modal */}
      <PosPrintReceiptModal
        order={selectedOrder}
        template={receiptTemplate}
        isOpen={showPrintModal}
        onClose={() => setShowPrintModal(false)}
      />
    </div>
  );
}
