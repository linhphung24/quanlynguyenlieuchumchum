import { NextRequest, NextResponse } from 'next/server';
import { requirePermission } from '@/lib/serverAuth';
import { AiError } from '@/lib/ai/client';
import { readSupplierInvoice } from '@/lib/ai/invoiceRead';

export const dynamic = 'force-dynamic';

/** POST multipart `photo`: AI đọc ảnh hóa đơn NCC → dữ liệu phiếu nhập nháp (chưa lưu phiếu). */
export async function POST(req: NextRequest) {
  const a = await requirePermission(req, 'Menu_Invoices_Import', 'create');
  if (a instanceof NextResponse) return a;
  try {
    const form = await req.formData();
    const f = form.get('photo');
    if (!f || typeof f === 'string') return NextResponse.json({ error: 'Chưa chọn ảnh hóa đơn' }, { status: 400 });
    const file = f as File;
    const result = await readSupplierInvoice({ data: Buffer.from(await file.arrayBuffer()), name: file.name || 'hoa-don.jpg', mime: file.type || 'image/jpeg' }, a.user);
    return NextResponse.json(result);
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: e instanceof AiError ? e.status : 500 });
  }
}
