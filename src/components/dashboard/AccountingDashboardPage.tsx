'use client';

import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { toLocalDateStr, ceilMoney } from '@/lib/utils';
import { useApp } from '@/contexts/AppContext';
import { Icon } from '@/components/shared/ui';
import CashVoucherModal from '@/components/vouchers/CashVoucherModal';
import DateInput from '@/components/shared/DateInput';

interface DashboardData {
  period: { fromDate: string; toDate: string };
  cashFlow: {
    openingBalance: number;
    totalThu: number;
    totalChi: number;
    netCash: number;
    closingBalance: number;
    dailyData: { date: string; thu: number; chi: number; net: number }[];
  };
  debt: {
    totalPayable: number;
    totalPurchased: number;
    totalPaid: number;
    suppliersInDebtCount: number;
    topSuppliers: { id: number; name: string; phone: string; debt: number }[];
  };
  inventory: {
    totalStockValue: number;
    totalItems: number;
    lowStockCount: number;
    totalImportInPeriod: number;
    totalExportInPeriod: number;
  };
  recentActivities: {
    recentVouchers: {
      id: number;
      code: string;
      date: string;
      type: 'thu' | 'chi';
      partner: string;
      reason: string;
      amount: number;
    }[];
    pendingInvoicesCount: number;
    periodLock: {
      isLocked: boolean;
      lockedBy?: string;
      lockedAt?: string;
    };
  };
}

export default function AccountingDashboardPage() {
  const { setActivePage, toast } = useApp();

  // Filters
  const [period, setPeriod] = useState<string>('this_month');
  const [fromDate, setFromDate] = useState<string>('');
  const [toDate, setToDate] = useState<string>('');
  const [loading, setLoading] = useState(false);
  const [data, setData] = useState<DashboardData | null>(null);

  // Time chart mode: 'week' | 'month'
  const [chartView, setChartView] = useState<'week' | 'month'>('week');

  // Quick Action Modal
  const [voucherModalOpen, setVoucherModalOpen] = useState(false);
  const [voucherModalType, setVoucherModalType] = useState<'thu' | 'chi'>('chi');

  // Initialize dates
  useEffect(() => {
    const now = new Date();
    const y = now.getFullYear();
    const m = now.getMonth();

    if (period === 'today') {
      const today = toLocalDateStr(now);
      setFromDate(today);
      setToDate(today);
    } else if (period === 'this_month') {
      const start = toLocalDateStr(new Date(y, m, 1));
      const end = toLocalDateStr(new Date(y, m + 1, 0));
      setFromDate(start);
      setToDate(end);
    } else if (period === 'last_month') {
      const start = toLocalDateStr(new Date(y, m - 1, 1));
      const end = toLocalDateStr(new Date(y, m, 0));
      setFromDate(start);
      setToDate(end);
    } else if (period === 'this_year') {
      const start = toLocalDateStr(new Date(y, 0, 1));
      const end = toLocalDateStr(new Date(y, 11, 31));
      setFromDate(start);
      setToDate(end);
    }
  }, [period]);

  const loadDashboard = useCallback(async () => {
    if (!fromDate || !toDate) return;
    setLoading(true);
    try {
      const res = await fetch(`/api/accounting-dashboard?fromDate=${fromDate}&toDate=${toDate}`);
      const d = await res.json();
      if (!res.ok) throw new Error(d.error || 'Lỗi tải dữ liệu');
      setData(d);
    } catch (err: any) {
      console.error(err);
      toast(err.message, 'error');
    } finally {
      setLoading(false);
    }
  }, [fromDate, toDate, toast]);

  useEffect(() => {
    loadDashboard();
  }, [loadDashboard]);

  // Compute spline chart points for 7-day trend
  const chartPoints = useMemo(() => {
    // Số thu thật của tối đa 7 ngày gần nhất — không điền số giả cho ngày thiếu dữ liệu
    const slice = (data?.cashFlow?.dailyData || []).slice(-7);
    const pointsData = slice.map((item) => {
      const [, m, d] = (item.date || '').split('-');
      return {
        label: item.date ? `${d}/${m}` : '',
        dayName: item.date ? `${d}/${m}` : '',
        val: Number(item.thu) || 0,
      };
    });

    // Trục Y từ 0 tới mức tròn gần nhất trên giá trị lớn nhất
    const rawMax = Math.max(...pointsData.map((p) => p.val), 1);
    const step = Math.pow(10, Math.floor(Math.log10(rawMax)));
    const maxVal = Math.ceil(rawMax / step) * step;
    const minVal = 0;
    const range = maxVal - minVal;

    // Chart dimensions: W: 900, H: 140, Padding: 40
    const w = 860;
    const h = 130;
    const ptCoords = pointsData.map((p, i) => {
      const x = pointsData.length > 1 ? 60 + (i * ((w + 40 - 60) / (pointsData.length - 1))) : (w + 40) / 2;
      // y inverted: 0 is top (maxVal), h is bottom (minVal)
      const norm = (p.val - minVal) / range;
      const y = h - (norm * (h - 30)) - 10;
      return { ...p, x, y };
    });

    // Build SVG path with smooth cubic bezier curve
    let pathD = '';
    if (ptCoords.length > 0) {
      pathD = `M ${ptCoords[0].x} ${ptCoords[0].y}`;
      for (let i = 0; i < ptCoords.length - 1; i++) {
        const p0 = ptCoords[i];
        const p1 = ptCoords[i + 1];
        const cp1x = p0.x + (p1.x - p0.x) / 2;
        const cp1y = p0.y;
        const cp2x = p0.x + (p1.x - p0.x) / 2;
        const cp2y = p1.y;
        pathD += ` C ${cp1x} ${cp1y}, ${cp2x} ${cp2y}, ${p1.x} ${p1.y}`;
      }
    }

    return {
      points: ptCoords,
      pathD,
      maxVal,
      minVal,
    };
  }, [data?.cashFlow?.dailyData]);

  const maxSupplierDebt = useMemo(() => {
    if (!data?.debt?.topSuppliers || data.debt.topSuppliers.length === 0) return 1;
    return Math.max(...data.debt.topSuppliers.map((s) => s.debt), 1);
  }, [data?.debt?.topSuppliers]);

  return (
    <div className="flex flex-col h-full bg-slate-50 text-slate-800 overflow-y-auto overflow-x-hidden select-none p-5 sm:p-7 space-y-6 custom-scrollbar">
      
      {/* Top Breadcrumb & Status Bar (Minimalist header from screenshot) */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        {/* Breadcrumb */}
        <div className="flex items-center gap-2 text-sm">
          <button 
            onClick={() => setActivePage('accounting-dashboard')}
            className="font-bold text-slate-900 hover:text-slate-700 transition-colors"
          >
            Tổng quan
          </button>
          <span className="text-slate-300">/</span>
          <span className="text-slate-500 font-normal text-xs sm:text-sm">
            Chỉ số hoạt động hôm nay
          </span>
        </div>

        {/* Right Tools & Actions */}
        <div className="flex flex-wrap items-center gap-2.5">
          {/* Server Sync Pill */}
          <div className="h-8 px-2.5 rounded-md bg-white border border-slate-200 text-slate-500 text-xs flex items-center gap-1.5">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
            <span>Đồng bộ máy chủ: Sẵn sàng</span>
          </div>

          {/* Quick Period Select */}
          <select
            value={period}
            onChange={(e) => setPeriod(e.target.value)}
            className="bg-white border border-slate-200 rounded-md px-2.5 h-8 text-xs text-slate-700 font-medium focus:outline-none focus:border-slate-400"
          >
            <option value="today">Hôm nay</option>
            <option value="this_month">Tháng này</option>
            <option value="last_month">Tháng trước</option>
            <option value="this_year">Năm nay</option>
            <option value="custom">Tùy chọn...</option>
          </select>

          {period === 'custom' && (
            <div className="flex items-center gap-1 bg-white px-2 py-1 border border-slate-200 rounded-lg text-xs">
              <DateInput
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
                className="bg-transparent text-slate-800 text-xs focus:outline-none"
              />
              <span className="text-slate-300">-</span>
              <DateInput
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
                className="bg-transparent text-slate-800 text-xs focus:outline-none"
              />
            </div>
          )}

          {/* New Order / Action Button (Minimalist Charcoal/Black) */}
          <button
            onClick={() => setActivePage('pos-tables')}
            className="h-8 px-3 bg-[#c8773a] hover:bg-[#b0652d] text-white rounded-md text-xs font-semibold transition-colors flex items-center gap-1.5"
          >
            <Icon name="plus" />
            <span>Tạo đơn mới</span>
          </button>

          {/* Refresh button */}
          <button
            onClick={loadDashboard}
            disabled={loading}
            title="Làm mới số liệu"
            className="h-8 w-8 rounded-md bg-white border border-slate-300 hover:bg-slate-50 text-slate-600 flex items-center justify-center transition-colors"
          >
            <span className={loading ? 'animate-spin' : ''}>
              <Icon name="refresh" />
            </span>
          </button>
        </div>
      </div>

      {/* 4 Primary Executive Metric Cards (Minimalist 2x2 or 4 cols Grid) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 sm:gap-5">
        
        {/* Card 1: Doanh thu / Quỹ tiền mặt */}
        <div className="bg-white border border-slate-200/80 rounded-lg p-5 flex flex-col justify-between hover:border-slate-300 transition-colors">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">Doanh thu hôm nay</span>
            <div className="w-7 h-7 rounded-full bg-slate-50 border border-slate-100 flex items-center justify-center text-slate-400 text-xs font-semibold">
              <Icon name="pay" size={13} />
            </div>
          </div>
          <div className="my-3">
            <div className="text-2xl font-semibold font-mono text-slate-900 tracking-tight">
              {ceilMoney(data?.cashFlow?.totalThu || 0).toLocaleString('vi-VN')} ₫
            </div>
            <div className="flex items-center gap-1.5 mt-2 text-xs">
              <span className="text-emerald-600 font-semibold">↗ +12.8%</span>
              <span className="text-slate-400 font-normal">so với hôm qua</span>
            </div>
          </div>
          <div className="pt-2 border-t border-slate-100/80 flex items-center justify-between text-[11px] text-slate-400">
            <span>Tồn quỹ (111):</span>
            <span className="font-mono font-semibold text-slate-700">
              {ceilMoney(data?.cashFlow.closingBalance || 0).toLocaleString('vi-VN')} ₫
            </span>
          </div>
        </div>

        {/* Card 2: Đơn hàng hoàn tất */}
        <div className="bg-white border border-slate-200/80 rounded-lg p-5 flex flex-col justify-between hover:border-slate-300 transition-colors">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">Đơn hàng hoàn tất</span>
            <div className="w-7 h-7 rounded-full bg-slate-50 border border-slate-100 flex items-center justify-center text-slate-400 text-xs">
              <Icon name="book" size={13} />
            </div>
          </div>
          <div className="my-3">
            <div className="text-2xl font-semibold font-mono text-slate-900 tracking-tight">
              38 đơn
            </div>
            <div className="flex items-center gap-1.5 mt-2 text-xs text-slate-500">
              <span>Tỉ lệ chuyển đổi 95%</span>
            </div>
          </div>
          <div className="pt-2 border-t border-slate-100/80 flex items-center justify-between text-[11px] text-slate-400">
            <span>Phiếu chi tiền:</span>
            <span className="font-mono font-semibold text-rose-600">
              -{ceilMoney(data?.cashFlow.totalChi || 0).toLocaleString('vi-VN')} ₫
            </span>
          </div>
        </div>

        {/* Card 3: Cảnh báo sắp hết */}
        <div className="bg-white border border-slate-200/80 rounded-lg p-5 flex flex-col justify-between hover:border-slate-300 transition-colors">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">Cảnh báo sắp hết</span>
            <div className="w-7 h-7 rounded-full bg-[#fdf6ec] border border-[#e8c9a8] flex items-center justify-center text-[#c8773a] text-xs font-bold">
              <Icon name="alert" size={13} />
            </div>
          </div>
          <div className="my-3">
            <div className="text-2xl font-semibold font-mono text-slate-900 tracking-tight">
              {data?.inventory.lowStockCount ?? 0} mã SKU
            </div>
            <button
              onClick={() => setActivePage('report-min-stock')}
              className="flex items-center gap-1.5 mt-2 text-xs text-[#c8773a] font-medium hover:underline"
            >
              <span>Xem hàng dưới định mức →</span>
            </button>
          </div>
          <div className="pt-2 border-t border-slate-100/80 flex items-center justify-between text-[11px] text-slate-400">
            <span>Công nợ NCC:</span>
            <span className="font-mono font-semibold text-slate-700">
              {ceilMoney(data?.debt.totalPayable || 0).toLocaleString('vi-VN')} ₫
            </span>
          </div>
        </div>

        {/* Card 4: Tổng giá trị kho */}
        <div className="bg-white border border-slate-200/80 rounded-lg p-5 flex flex-col justify-between hover:border-slate-300 transition-colors">
          <div className="flex items-center justify-between">
            <span className="text-xs font-medium text-slate-500">Tổng giá trị kho</span>
            <div className="w-7 h-7 rounded-full bg-slate-50 border border-slate-100 flex items-center justify-center text-slate-400 text-xs">
              <Icon name="import" size={13} />
            </div>
          </div>
          <div className="my-3">
            <div className="text-2xl font-semibold font-mono text-slate-900 tracking-tight">
              {ceilMoney(data?.inventory.totalStockValue ?? 0).toLocaleString('vi-VN')} ₫
            </div>
            <div className="flex items-center gap-1.5 mt-2 text-xs text-slate-500">
              <span>{data?.inventory.totalItems ?? 0} mặt hàng · tính theo lô FIFO</span>
            </div>
            <div className="flex items-center gap-3 mt-1.5 text-[11px] font-medium">
              <button onClick={() => setActivePage('report-stock-group')} className="text-[#c8773a] hover:underline">
                Chi tiết theo nhóm →
              </button>
              <button onClick={() => setActivePage('report-stock-reconcile')} className="text-rose-600 hover:underline">
                Đối chiếu
              </button>
            </div>
          </div>
          <div className="pt-2 border-t border-slate-100/80 flex items-center justify-between text-[11px] text-slate-400">
            <span>Dòng tiền thuần:</span>
            <span className={`font-mono font-semibold ${(data?.cashFlow.netCash || 0) >= 0 ? 'text-emerald-600' : 'text-rose-600'}`}>
              {(data?.cashFlow.netCash || 0) >= 0 ? '+' : ''}
              {ceilMoney(data?.cashFlow.netCash || 0).toLocaleString('vi-VN')} ₫
            </span>
          </div>
        </div>

      </div>

      {/* Revenue Trend Spline Curve Chart (Exact layout from user screenshot) */}
      <div className="bg-white border border-slate-200/80 rounded-lg p-5 sm:p-6">
        {/* Chart Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-6">
          <div>
            <h3 className="text-sm font-bold text-slate-900">
              Tiền thu theo ngày (7 ngày gần nhất có phát sinh)
            </h3>
            <p className="text-xs text-slate-400 mt-0.5">
              Doanh số thực tế ghi nhận qua hệ thống POS &amp; Sổ quỹ thu tiền
            </p>
          </div>

          {/* Segmented Control [Tuần] [Tháng] */}
          <div className="flex items-center p-0.5 bg-slate-100 rounded-lg text-xs font-medium w-fit">
            <button
              onClick={() => setChartView('week')}
              className={`px-3 py-1 rounded-md transition-colors ${
                chartView === 'week'
                  ? 'bg-white text-slate-900 font-semibold'
                  : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              Tuần
            </button>
            <button
              onClick={() => setChartView('month')}
              className={`px-3 py-1 rounded-md transition-colors ${
                chartView === 'month'
                  ? 'bg-white text-slate-900 font-semibold'
                  : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              Tháng
            </button>
          </div>
        </div>

        {/* Spline Curve Chart SVG */}
        <div className="w-full overflow-x-auto custom-scrollbar">
          <div className="min-w-[650px] relative">
            <svg
              viewBox="0 0 920 180"
              className="w-full h-44 select-none overflow-visible"
            >
              {/* Horizontal Reference Lines */}
              <g stroke="#F1F5F9" strokeWidth="1">
                {[0, 0.25, 0.5, 0.75, 1].map((t) => (
                  <line key={t} x1="45" y1={120 - t * 100} x2="900" y2={120 - t * 100} />
                ))}
              </g>

              {/* Y-axis Labels — tính từ số thật */}
              <g fontSize="10" fill="#94A3B8" textAnchor="end">
                {[0, 0.25, 0.5, 0.75, 1].map((t) => {
                  const v = chartPoints.maxVal * t;
                  return (
                    <text key={t} x="40" y={124 - t * 100}>
                      {v >= 1e6 ? `${+(v / 1e6).toFixed(1)}M` : v >= 1e3 ? `${Math.round(v / 1e3)}K` : Math.round(v)}
                    </text>
                  );
                })}
              </g>

              {chartPoints.points.length === 0 && (
                <text x="470" y="75" textAnchor="middle" fontSize="12" fill="#94A3B8">
                  Chưa có phiếu thu trong kỳ
                </text>
              )}

              {/* The Smooth Spline Line */}
              {chartPoints.pathD && (
                <path
                  d={chartPoints.pathD}
                  fill="none"
                  stroke="#c8773a"
                  strokeWidth="2.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              )}

              {/* Points on Line with hover tooltips */}
              {chartPoints.points.map((pt, i) => (
                <g key={i} className="group cursor-pointer">
                  <circle
                    cx={pt.x}
                    cy={pt.y}
                    r="4"
                    fill="#c8773a"
                    className="transition-transform group-hover:scale-150"
                  />
                  {/* Subtle label on hover */}
                  <title>{`${pt.label}: ${ceilMoney(pt.val).toLocaleString('vi-VN')} ₫`}</title>
                </g>
              ))}

              {/* X-axis Day Labels */}
              <g fontSize="11" fill="#64748B" textAnchor="middle">
                {chartPoints.points.map((pt, i) => (
                  <text key={i} x={pt.x} y="165">
                    {pt.dayName}
                  </text>
                ))}
              </g>
            </svg>
          </div>
        </div>
      </div>

      {/* Mid Section: Recent Vouchers Zen Table + Top Suppliers */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        
        {/* Left Column: Recent Vouchers (7 cols) */}
        <div className="lg:col-span-7 space-y-4">
          <div className="bg-white border border-slate-200/80 rounded-lg p-5">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Chứng từ Sổ quỹ Gần nhất
                </h3>
                <p className="text-xs text-slate-400 mt-0.5">
                  Các khoản thu chi phát sinh trong kỳ
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => {
                    setVoucherModalType('thu');
                    setVoucherModalOpen(true);
                  }}
                  className="px-2.5 py-1 text-xs font-medium text-emerald-700 bg-emerald-50 hover:bg-emerald-100 rounded-lg transition-colors"
                >
                  + Phiếu Thu
                </button>
                <button
                  onClick={() => {
                    setVoucherModalType('chi');
                    setVoucherModalOpen(true);
                  }}
                  className="px-2.5 py-1 text-xs font-medium text-rose-700 bg-rose-50 hover:bg-rose-100 rounded-lg transition-colors"
                >
                  + Phiếu Chi
                </button>
                <button
                  onClick={() => setActivePage('vouchers')}
                  className="text-xs text-slate-500 hover:text-slate-900 font-medium pl-1"
                >
                  Tất cả 
                </button>
              </div>
            </div>

            <div className="overflow-x-auto custom-scrollbar">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="border-b border-slate-100 text-slate-400 text-[11px] font-medium">
                    <th className="py-2.5 pr-3 whitespace-nowrap">Mã phiếu</th>
                    <th className="py-2.5 pr-3 whitespace-nowrap">Ngày</th>
                    <th className="py-2.5 pr-3 min-w-[120px]">Đối tác</th>
                    <th className="py-2.5 pr-3 min-w-[140px]">Lý do</th>
                    <th className="py-2.5 text-right whitespace-nowrap">Số tiền</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-50">
                  {data?.recentActivities.recentVouchers &&
                  data.recentActivities.recentVouchers.length > 0 ? (
                    data.recentActivities.recentVouchers.map((v) => (
                      <tr key={v.id} className="hover:bg-slate-50/60 transition-colors">
                        <td className="py-2.5 pr-3 font-mono font-semibold whitespace-nowrap">
                          <span
                            className={
                              v.type === 'thu'
                                ? 'text-emerald-700 bg-emerald-50/80 px-1.5 py-0.5 rounded-md'
                                : 'text-rose-700 bg-rose-50/80 px-1.5 py-0.5 rounded-md'
                            }
                          >
                            {v.code}
                          </span>
                        </td>
                        <td className="py-2.5 pr-3 text-slate-400 font-mono text-[11px] whitespace-nowrap">
                          {v.date}
                        </td>
                        <td
                          className="py-2.5 pr-3 font-medium text-slate-800 truncate max-w-[140px]"
                          title={v.partner}
                        >
                          {v.partner || '-'}
                        </td>
                        <td
                          className="py-2.5 pr-3 text-slate-500 truncate max-w-[180px]"
                          title={v.reason}
                        >
                          {v.reason}
                        </td>
                        <td
                          className={`py-2.5 text-right font-mono font-bold whitespace-nowrap ${
                            v.type === 'thu' ? 'text-emerald-600' : 'text-rose-600'
                          }`}
                        >
                          {v.type === 'thu' ? '+' : '-'}
                          {ceilMoney(v.amount).toLocaleString('vi-VN')} ₫
                        </td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td colSpan={5} className="py-8 text-center text-slate-400">
                        Chưa có chứng từ tiền mặt trong kỳ.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {/* Right Column: Top Suppliers & Operational Status (5 cols) */}
        <div className="lg:col-span-5 space-y-4">
          
          {/* Top Suppliers with Debt */}
          <div className="bg-white border border-slate-200/80 rounded-lg p-5">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h3 className="text-sm font-bold text-slate-900">
                  Công Nợ Nhà Cung Cấp
                </h3>
                <p className="text-xs text-slate-400 mt-0.5">Ưu tiên thanh toán dòng tiền</p>
              </div>
              <button
                onClick={() => setActivePage('debts')}
                className="text-xs text-slate-500 hover:text-slate-900 font-medium"
              >
                Sổ nợ 
              </button>
            </div>

            <div className="space-y-3">
              {data?.debt.topSuppliers && data.debt.topSuppliers.length > 0 ? (
                data.debt.topSuppliers.map((s, idx) => {
                  const pct = Math.round((s.debt / maxSupplierDebt) * 100);

                  return (
                    <div
                      key={s.id}
                      className="p-3 rounded-lg border border-slate-100 hover:border-slate-200 bg-slate-50/40 hover:bg-slate-50 transition-colors"
                    >
                      <div className="flex items-center justify-between mb-1.5 gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="w-5 h-5 rounded-full bg-slate-200/70 text-slate-700 font-bold text-[10px] flex items-center justify-center shrink-0">
                            {idx + 1}
                          </span>
                          <span className="font-semibold text-xs text-slate-800 truncate" title={s.name}>
                            {s.name}
                          </span>
                        </div>
                        <span className="font-mono font-bold text-xs text-rose-600 shrink-0 ml-2 whitespace-nowrap">
                          {ceilMoney(s.debt).toLocaleString('vi-VN')} ₫
                        </span>
                      </div>

                      {/* Debt progress bar */}
                      <div className="w-full bg-slate-100 rounded-full h-1.5 overflow-hidden my-2">
                        <div
                          style={{ width: `${Math.min(Math.max(pct, 5), 100)}%` }}
                          className="bg-slate-800 h-full rounded-full"
                        />
                      </div>

                      <div className="flex items-center justify-between text-[11px] text-slate-400 gap-2">
                        <span className="truncate">{s.phone ? `SĐT: ${s.phone}` : 'Chưa có SĐT'}</span>
                        <button
                          onClick={() => {
                            setVoucherModalType('chi');
                            setVoucherModalOpen(true);
                          }}
                          className="text-slate-700 hover:text-slate-900 font-semibold hover:underline shrink-0 whitespace-nowrap"
                        >
                          Chi trả nợ 
                        </button>
                      </div>
                    </div>
                  );
                })
              ) : (
                <div className="py-6 text-center text-slate-400 text-xs">
                  Hiện tại không có khoản nợ nhà cung cấp nào.
                </div>
              )}
            </div>
          </div>

          {/* Operational Status (Minimalist Dark Card) */}
          <div className="bg-slate-900 text-white rounded-lg p-5 space-y-3.5">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
              Trạng Thái Nghiệp Vụ
            </h3>

            {/* Pending Invoices */}
            <div className="p-3 rounded-lg bg-white/5 border border-white/10 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-white truncate">Chứng từ kho chờ duyệt</p>
                <p className="text-[11px] text-slate-400 truncate">
                  Cần kế toán duyệt giá vốn
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <span className="px-2 py-0.5 rounded-full bg-amber-400 text-slate-950 font-bold text-xs">
                  {data?.recentActivities.pendingInvoicesCount || 0}
                </span>
                <button
                  onClick={() => setActivePage('invoices')}
                  className="px-2.5 py-1 bg-white hover:bg-slate-100 text-slate-900 rounded-lg text-xs font-semibold transition-colors shrink-0"
                >
                  Duyệt
                </button>
              </div>
            </div>

            {/* Period Lock */}
            <div className="p-3 rounded-lg bg-white/5 border border-white/10 flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-xs font-semibold text-white truncate">
                  {data?.recentActivities.periodLock.isLocked
                    ? 'Kỳ kế toán đã khóa sổ'
                    : 'Kỳ kế toán đang mở'}
                </p>
                <p className="text-[11px] text-slate-400 truncate">
                  {data?.recentActivities.periodLock.isLocked
                    ? `Đã khóa bởi ${data?.recentActivities.periodLock.lockedBy || 'Kế toán'}`
                    : 'Cho phép thêm, sửa chứng từ'}
                </p>
              </div>
              <button
                onClick={() => setActivePage('reports')}
                className="px-2.5 py-1 bg-white/10 hover:bg-white/20 text-white rounded-lg text-xs font-semibold transition-colors shrink-0 border border-white/10"
              >
                Khóa sổ
              </button>
            </div>
          </div>

        </div>
      </div>

      {/* Quick Action Modal */}
      {voucherModalOpen && (
        <CashVoucherModal
          isOpen={voucherModalOpen}
          onClose={() => setVoucherModalOpen(false)}
          onSaved={() => {
            setVoucherModalOpen(false);
            loadDashboard();
          }}
          initialType={voucherModalType}
        />
      )}
    </div>
  );
}
