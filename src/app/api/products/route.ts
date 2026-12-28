import { NextRequest, NextResponse } from 'next/server';
import {
  getAllProducts,
  saveProduct,
  deleteProduct,
  toggleProductAlert,
  bulkUpdateProductAlerts,
} from '@/lib/services/productService';
import { getCurrentUser } from '@/lib/serverUtils';

export async function GET(req: NextRequest) {
  try {
    const search = req.nextUrl.searchParams.get('search') || '';
    const products = await getAllProducts(search);
    return NextResponse.json({ products });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const currentUser = getCurrentUser(req, body, 'system');
    const newId = await saveProduct(body, currentUser);
    return NextResponse.json({ success: true, id: newId });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  try {
    const body = await req.json();
    const currentUser = getCurrentUser(req, body, 'system');
    const { id, isAlertEnabled, ids } = body;

    if (Array.isArray(ids)) {
      await bulkUpdateProductAlerts(ids, Boolean(isAlertEnabled), currentUser);
      return NextResponse.json({ success: true, count: ids.length, isAlertEnabled });
    }

    if (id !== undefined) {
      await toggleProductAlert(Number(id), Boolean(isAlertEnabled), currentUser);
      return NextResponse.json({ success: true, id, isAlertEnabled });
    }

    return NextResponse.json({ error: 'Thiếu id hoặc danh sách ids' }, { status: 400 });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}

export async function DELETE(req: NextRequest) {
  try {
    const id = req.nextUrl.searchParams.get('id');
    if (!id) return NextResponse.json({ error: 'Missing ID' }, { status: 400 });
    const currentUser = getCurrentUser(req, undefined, 'system');
    await deleteProduct(Number(id), currentUser);
    return NextResponse.json({ success: true });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
