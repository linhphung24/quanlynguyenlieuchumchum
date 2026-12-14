import { NextRequest, NextResponse } from 'next/server';
import { executeQuery, sql } from '@/lib/db';
import { ensurePosOrderSchema } from '@/lib/pos/orderSchema';
import { listStores } from '@/lib/stores';

export const dynamic = 'force-dynamic';

export async function GET(req: NextRequest) {
  try {
    const { searchParams } = new URL(req.url);
    const now = new Date();
    const y = now.getFullYear();
    const m = now.getMonth();

    const todayStr = now.toISOString().split('T')[0];
    const defaultFrom = new Date(y, m, 1).toISOString().split('T')[0];
    const defaultTo = todayStr;

    const fromDate = searchParams.get('fromDate') || defaultFrom;
    const toDate = searchParams.get('toDate') || defaultTo;
    const paymentMethod = searchParams.get('paymentMethod') || 'all';
    const orderType = searchParams.get('orderType') || 'all';
    const cashier = searchParams.get('cashier') || 'all';
    const status = searchParams.get('status') || 'completed'; // 'completed' | 'all' | 'cancelled'
    // Cửa hàng: 'all' (mặc định — kèm bảng tách theo cửa hàng) hoặc Id cửa hàng
    const storeParam = searchParams.get('store') || 'all';
    const storeFilter = storeParam !== 'all' && Number(storeParam) > 0 ? Number(storeParam) : null;
    await ensurePosOrderSchema();

    // Base conditions for orders
    let filterClause = `WHERE CAST(COALESCE(o.PaidAt, o.CreatedAt) AS DATE) >= @FromDate 
                        AND CAST(COALESCE(o.PaidAt, o.CreatedAt) AS DATE) <= @ToDate`;

    const params: Record<string, { type: any; value: any }> = {
      FromDate: { type: sql.Date, value: fromDate },
      ToDate: { type: sql.Date, value: toDate },
    };

    if (paymentMethod !== 'all') {
      filterClause += ` AND o.PaymentMethod = @PaymentMethod`;
      params.PaymentMethod = { type: sql.NVarChar(20), value: paymentMethod };
    }

    if (orderType !== 'all') {
      filterClause += ` AND o.OrderType = @OrderType`;
      params.OrderType = { type: sql.NVarChar(20), value: orderType };
    }

    if (cashier !== 'all') {
      filterClause += ` AND o.CreatedBy = @Cashier`;
      params.Cashier = { type: sql.NVarChar(100), value: cashier };
    }

    if (storeFilter) {
      filterClause += ` AND o.StoreId = @StoreId`;
      params.StoreId = { type: sql.Int, value: storeFilter };
    }

    // 1. Overall Summary
    const summaryQuery = `
      SELECT
        COUNT(*) as TotalOrders,
        ISNULL(SUM(CASE WHEN o.OrderStatus = 'completed' THEN o.FinalAmount ELSE 0 END), 0) as TotalRevenue,
        ISNULL(SUM(CASE WHEN o.OrderStatus = 'completed' THEN o.Subtotal ELSE 0 END), 0) as TotalSubtotal,
        ISNULL(SUM(CASE WHEN o.OrderStatus = 'completed' THEN o.DiscountAmount ELSE 0 END), 0) as TotalDiscount,
        ISNULL(SUM(CASE WHEN o.OrderStatus = 'completed' THEN o.VatAmount ELSE 0 END), 0) as TotalVat,

        -- Payment breakdown
        ISNULL(SUM(CASE WHEN o.OrderStatus = 'completed' AND o.PaymentMethod = 'cash' THEN o.FinalAmount ELSE 0 END), 0) as CashRevenue,
        ISNULL(SUM(CASE WHEN o.OrderStatus = 'completed' AND o.PaymentMethod = 'cash' THEN 1 ELSE 0 END), 0) as CashOrdersCount,

        ISNULL(SUM(CASE WHEN o.OrderStatus = 'completed' AND o.PaymentMethod = 'qr_transfer' THEN o.FinalAmount ELSE 0 END), 0) as QrRevenue,
        ISNULL(SUM(CASE WHEN o.OrderStatus = 'completed' AND o.PaymentMethod = 'qr_transfer' THEN 1 ELSE 0 END), 0) as QrOrdersCount,

        ISNULL(SUM(CASE WHEN o.OrderStatus = 'completed' AND o.PaymentMethod NOT IN ('cash', 'qr_transfer') THEN o.FinalAmount ELSE 0 END), 0) as OtherRevenue,
        ISNULL(SUM(CASE WHEN o.OrderStatus = 'completed' AND o.PaymentMethod NOT IN ('cash', 'qr_transfer') THEN 1 ELSE 0 END), 0) as OtherOrdersCount,

        -- Order Type breakdown
        ISNULL(SUM(CASE WHEN o.OrderStatus = 'completed' AND o.OrderType = 'dine_in' THEN o.FinalAmount ELSE 0 END), 0) as DineInRevenue,
        ISNULL(SUM(CASE WHEN o.OrderStatus = 'completed' AND o.OrderType = 'dine_in' THEN 1 ELSE 0 END), 0) as DineInCount,

        ISNULL(SUM(CASE WHEN o.OrderStatus = 'completed' AND o.OrderType = 'takeaway' THEN o.FinalAmount ELSE 0 END), 0) as TakeawayRevenue,
        ISNULL(SUM(CASE WHEN o.OrderStatus = 'completed' AND o.OrderType = 'takeaway' THEN 1 ELSE 0 END), 0) as TakeawayCount,

        ISNULL(SUM(CASE WHEN o.OrderStatus = 'completed' AND o.OrderType = 'delivery' THEN o.FinalAmount ELSE 0 END), 0) as DeliveryRevenue,
        ISNULL(SUM(CASE WHEN o.OrderStatus = 'completed' AND o.OrderType = 'delivery' THEN 1 ELSE 0 END), 0) as DeliveryCount,

        -- Status breakdown
        ISNULL(SUM(CASE WHEN o.OrderStatus = 'completed' THEN 1 ELSE 0 END), 0) as CompletedOrdersCount,
        ISNULL(SUM(CASE WHEN o.OrderStatus = 'cancelled' THEN 1 ELSE 0 END), 0) as CancelledOrdersCount,
        ISNULL(SUM(CASE WHEN o.OrderStatus = 'cancelled' THEN o.FinalAmount ELSE 0 END), 0) as CancelledAmount
      FROM PosOrders o
      ${filterClause}
    `;

    const summaryRows = await executeQuery<any>(summaryQuery, params);
    const s = summaryRows[0] || {};
    const completedCount = Number(s.CompletedOrdersCount) || 0;
    const totalRev = Number(s.TotalRevenue) || 0;
    const aov = completedCount > 0 ? Math.round(totalRev / completedCount) : 0;

    const summary = {
      totalOrders: Number(s.TotalOrders) || 0,
      completedOrdersCount: completedCount,
      cancelledOrdersCount: Number(s.CancelledOrdersCount) || 0,
      cancelledAmount: Number(s.CancelledAmount) || 0,
      totalRevenue: totalRev,
      totalSubtotal: Number(s.TotalSubtotal) || 0,
      totalDiscount: Number(s.TotalDiscount) || 0,
      totalVat: Number(s.TotalVat) || 0,
      averageOrderValue: aov,
      cashRevenue: Number(s.CashRevenue) || 0,
      cashOrdersCount: Number(s.CashOrdersCount) || 0,
      qrRevenue: Number(s.QrRevenue) || 0,
      qrOrdersCount: Number(s.QrOrdersCount) || 0,
      otherRevenue: Number(s.OtherRevenue) || 0,
      otherOrdersCount: Number(s.OtherOrdersCount) || 0,
      dineInRevenue: Number(s.DineInRevenue) || 0,
      dineInCount: Number(s.DineInCount) || 0,
      takeawayRevenue: Number(s.TakeawayRevenue) || 0,
      takeawayCount: Number(s.TakeawayCount) || 0,
      deliveryRevenue: Number(s.DeliveryRevenue) || 0,
      deliveryCount: Number(s.DeliveryCount) || 0,
    };

    // 2. Timeline Chart Data
    const isSingleDay = fromDate === toDate;
    let timeline: Array<{ label: string; revenue: number; orderCount: number; cash: number; qr: number }> = [];

    if (isSingleDay) {
      // Hourly distribution (06:00 to 22:00)
      const hourlyQuery = `
        SELECT
          DATEPART(HOUR, COALESCE(o.PaidAt, o.CreatedAt)) as TimeHour,
          COUNT(*) as OrderCount,
          ISNULL(SUM(o.FinalAmount), 0) as Revenue,
          ISNULL(SUM(CASE WHEN o.PaymentMethod = 'cash' THEN o.FinalAmount ELSE 0 END), 0) as CashRevenue,
          ISNULL(SUM(CASE WHEN o.PaymentMethod = 'qr_transfer' THEN o.FinalAmount ELSE 0 END), 0) as QrRevenue
        FROM PosOrders o
        ${filterClause} AND o.OrderStatus = 'completed'
        GROUP BY DATEPART(HOUR, COALESCE(o.PaidAt, o.CreatedAt))
        ORDER BY TimeHour ASC
      `;
      const hourlyRows = await executeQuery<any>(hourlyQuery, params);
      const hourMap = new Map<number, { revenue: number; orderCount: number; cash: number; qr: number }>();
      for (const hr of hourlyRows) {
        hourMap.set(Number(hr.TimeHour), {
          revenue: Number(hr.Revenue) || 0,
          orderCount: Number(hr.OrderCount) || 0,
          cash: Number(hr.CashRevenue) || 0,
          qr: Number(hr.QrRevenue) || 0,
        });
      }

      for (let h = 6; h <= 22; h++) {
        const item = hourMap.get(h) || { revenue: 0, orderCount: 0, cash: 0, qr: 0 };
        timeline.push({
          label: `${String(h).padStart(2, '0')}:00`,
          revenue: item.revenue,
          orderCount: item.orderCount,
          cash: item.cash,
          qr: item.qr,
        });
      }
    } else {
      // Daily distribution
      const dailyQuery = `
        SELECT
          CONVERT(VARCHAR(10), CAST(COALESCE(o.PaidAt, o.CreatedAt) AS DATE), 120) as DateStr,
          COUNT(*) as OrderCount,
          ISNULL(SUM(o.FinalAmount), 0) as Revenue,
          ISNULL(SUM(CASE WHEN o.PaymentMethod = 'cash' THEN o.FinalAmount ELSE 0 END), 0) as CashRevenue,
          ISNULL(SUM(CASE WHEN o.PaymentMethod = 'qr_transfer' THEN o.FinalAmount ELSE 0 END), 0) as QrRevenue
        FROM PosOrders o
        ${filterClause} AND o.OrderStatus = 'completed'
        GROUP BY CAST(COALESCE(o.PaidAt, o.CreatedAt) AS DATE)
        ORDER BY DateStr ASC
      `;
      const dailyRows = await executeQuery<any>(dailyQuery, params);
      timeline = dailyRows.map((r) => ({
        label: r.DateStr,
        revenue: Number(r.Revenue) || 0,
        orderCount: Number(r.OrderCount) || 0,
        cash: Number(r.CashRevenue) || 0,
        qr: Number(r.QrRevenue) || 0,
      }));
    }

    // 3. Top Best-Selling Items
    const topItemsQuery = `
      SELECT TOP 25
        d.ProductName,
        ISNULL(d.Unit, N'cái') as Unit,
        COUNT(DISTINCT o.Id) as OrderAppearances,
        ISNULL(SUM(d.Quantity), 0) as TotalQty,
        AVG(d.Price) as AvgPrice,
        ISNULL(SUM(d.Subtotal), 0) as TotalAmount
      FROM PosOrderDetails d
      INNER JOIN PosOrders o ON d.OrderId = o.Id
      ${filterClause} AND o.OrderStatus = 'completed' AND d.Status <> 'cancelled'
      GROUP BY d.ProductName, d.Unit
      ORDER BY TotalAmount DESC
    `;
    const topItemsRows = await executeQuery<any>(topItemsQuery, params);
    const topItems = topItemsRows.map((item, idx) => ({
      rank: idx + 1,
      productName: item.ProductName,
      unit: item.Unit,
      orderAppearances: Number(item.OrderAppearances) || 0,
      totalQty: Number(item.TotalQty) || 0,
      avgPrice: Math.round(Number(item.AvgPrice) || 0),
      totalAmount: Math.round(Number(item.TotalAmount) || 0),
      percentOfTotal: totalRev > 0 ? Number(((Number(item.TotalAmount) / totalRev) * 100).toFixed(1)) : 0,
    }));

    // 4. Detailed Orders List
    let orderStatusFilter = '';
    if (status === 'completed') {
      orderStatusFilter = `AND o.OrderStatus = 'completed'`;
    } else if (status === 'cancelled') {
      orderStatusFilter = `AND o.OrderStatus = 'cancelled'`;
    }

    const ordersQuery = `
      SELECT TOP 300
        o.Id,
        o.OrderCode,
        o.ShiftId,
        o.TableId,
        o.TableName,
        o.OrderType,
        o.CustomerName,
        o.CustomerPhone,
        o.Subtotal,
        o.DiscountAmount,
        o.VatAmount,
        o.FinalAmount,
        o.PaymentMethod,
        o.CashReceived,
        o.CashChange,
        o.PaymentStatus,
        o.OrderStatus,
        o.TransactionRef,
        o.PaidAt,
        o.CreatedBy,
        o.CreatedAt,
        o.Note,
        o.CustomerId,
        o.CustomerCode,
        o.PointsEarned,
        o.PointsUsed,
        o.PointsDiscount,
        (SELECT COUNT(*) FROM PosOrderDetails d WHERE d.OrderId = o.Id AND d.Status <> 'cancelled') as ItemCount
      FROM PosOrders o
      ${filterClause} ${orderStatusFilter}
      ORDER BY COALESCE(o.PaidAt, o.CreatedAt) DESC, o.Id DESC
    `;
    const ordersRows = await executeQuery<any>(ordersQuery, params);

    // 5. Cashier List for Filter
    const cashiersRows = await executeQuery<any>(`
      SELECT DISTINCT CreatedBy 
      FROM PosOrders 
      WHERE CreatedBy IS NOT NULL AND LTRIM(RTRIM(CreatedBy)) <> ''
      ORDER BY CreatedBy ASC
    `);
    const cashiers = cashiersRows.map((r) => r.CreatedBy).filter(Boolean);

    // 6. Doanh thu tách theo cửa hàng (đơn đã thanh toán trong kỳ, theo các bộ lọc khác)
    const [stores, byStoreRows] = await Promise.all([
      listStores({ includeInactive: true }),
      executeQuery<any>(
        `SELECT o.StoreId, COUNT(*) AS Orders, ISNULL(SUM(o.FinalAmount), 0) AS Revenue,
                ISNULL(SUM(CASE WHEN o.PaymentMethod = 'cash' THEN o.FinalAmount ELSE 0 END), 0) AS Cash,
                ISNULL(SUM(CASE WHEN o.PaymentMethod <> 'cash' THEN o.FinalAmount ELSE 0 END), 0) AS NonCash
         FROM PosOrders o
         ${filterClause} AND o.PaymentStatus = 'paid'
         GROUP BY o.StoreId`,
        params
      ),
    ]);
    const storeName = new Map(stores.map((st) => [st.Id, st.Name]));
    const byStore = byStoreRows.map((r) => ({
      storeId: Number(r.StoreId) || 1,
      storeName: storeName.get(Number(r.StoreId) || 1) || `Cửa hàng #${r.StoreId}`,
      orders: Number(r.Orders) || 0,
      revenue: Number(r.Revenue) || 0,
      cash: Number(r.Cash) || 0,
      nonCash: Number(r.NonCash) || 0,
    }));

    return NextResponse.json({
      period: { fromDate, toDate, isSingleDay },
      filters: { paymentMethod, orderType, cashier, status, store: storeFilter ? String(storeFilter) : 'all' },
      stores: stores.filter((st) => st.Kind === 'store').map((st) => ({ Id: st.Id, Name: st.Name })),
      byStore,
      summary,
      timeline,
      topItems,
      orders: ordersRows,
      cashiers,
    });
  } catch (error: any) {
    console.error('Error in POS revenue report API:', error);
    return NextResponse.json({ error: error.message || 'Lỗi tạo báo cáo doanh thu bán hàng' }, { status: 500 });
  }
}
