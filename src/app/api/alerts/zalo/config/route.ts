import { NextRequest, NextResponse } from 'next/server';
import {
  getZaloNotificationConfig,
  saveZaloNotificationConfig,
  getLowStockProducts,
} from '@/lib/services/zaloAlertService';
import { getAllProducts } from '@/lib/services/productService';

export const dynamic = 'force-dynamic';

export async function GET() {
  try {
    const config = await getZaloNotificationConfig();
    const [lowStockProducts, rawAllProducts] = await Promise.all([
      getLowStockProducts(config, false),
      getAllProducts(''),
    ]);

    const allProducts = rawAllProducts
      .filter((p) => p.IsActive)
      .map((p) => {
        const stock = Number(p.StockQty) || 0;
        const min = Number(p.MinStock) || 0;
        return {
          Id: p.Id,
          Code: p.Code,
          Name: p.Name,
          Category: p.Category,
          Unit: p.Unit,
          StockQty: stock,
          MinStock: min,
          DeficitQty: Math.max(0, min - stock),
          CostPrice: p.CostPrice,
          SellPrice: p.SellPrice,
          Supplier: p.Supplier,
          IsAlertEnabled: p.IsAlertEnabled !== false,
        };
      });

    return NextResponse.json({
      success: true,
      config,
      lowStockProducts,
      allProducts,
      totalCount: lowStockProducts.length,
    });
  } catch (error: any) {
    console.error('GET /api/alerts/zalo/config error:', error);
    return NextResponse.json(
      { success: false, error: error.message || 'Lỗi khi tải cấu hình Zalo' },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { config, currentUser } = body;

    if (!config) {
      return NextResponse.json(
        { success: false, error: 'Thiếu dữ liệu cấu hình' },
        { status: 400 }
      );
    }

    await saveZaloNotificationConfig(config, currentUser || 'admin');
    const updated = await getZaloNotificationConfig();

    return NextResponse.json({
      success: true,
      message: 'Lưu cấu hình thông báo Zalo thành công',
      config: updated,
    });
  } catch (error: any) {
    console.error('POST /api/alerts/zalo/config error:', error);
    return NextResponse.json(
      { success: false, error: error.message || 'Lỗi khi lưu cấu hình Zalo' },
      { status: 500 }
    );
  }
}
