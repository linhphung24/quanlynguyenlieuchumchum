import { NextRequest, NextResponse } from 'next/server';
import { remapOrphanProduct, RemapConflictMode } from '@/lib/services/productRemapService';
import { getCurrentUser, getSafeHeaderRole } from '@/lib/serverUtils';

const ALLOWED_ROLES = ['admin', 'manager', 'ketoan', 'accountant'];
const MODES: RemapConflictMode[] = ['sum', 'keep_target', 'use_orphan'];

export async function POST(req: NextRequest) {
  try {
    const role = getSafeHeaderRole(req);
    if (!ALLOWED_ROLES.includes(role)) {
      return NextResponse.json({ error: 'Chỉ admin, quản lý hoặc kế toán được gán lại sản phẩm' }, { status: 403 });
    }

    const body = await req.json();
    const fromName = String(body.fromName || '');
    const toProductId = Number(body.toProductId);
    const conflictMode = MODES.includes(body.conflictMode) ? (body.conflictMode as RemapConflictMode) : null;
    if (!fromName.trim() || !toProductId) {
      return NextResponse.json({ error: 'Thiếu fromName hoặc toProductId' }, { status: 400 });
    }

    const result = await remapOrphanProduct(fromName, toProductId, conflictMode, getCurrentUser(req, body, 'system'));
    return NextResponse.json(result, { status: result.done ? 200 : 409 });
  } catch (err: any) {
    return NextResponse.json({ error: err.message }, { status: 500 });
  }
}
