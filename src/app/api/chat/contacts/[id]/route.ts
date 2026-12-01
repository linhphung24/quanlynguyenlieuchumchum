import { NextRequest, NextResponse } from 'next/server';
import { executeNonQuery, executeScalar, sql } from '@/lib/db';
import { openThreadForContact, normalizePhone } from '@/lib/chat/store';
import { createCustomerFromChat } from '@/lib/chat/customers';
import { requestUser } from '@/lib/chat/common';
import { emitChat } from '@/lib/chat/bus';
import { logAudit } from '@/lib/audit';
import { denyContact } from '@/lib/chat/access';

export const dynamic = 'force-dynamic';

/**
 * POST actions:
 *  { action: 'open-thread' }                         → mở hội thoại để nhắn chủ động
 *  { action: 'link', customerId }                     → gắn liên hệ với khách có sẵn (customerId=null để gỡ)
 *  { action: 'create-customer', name, phone, ... }    → tạo khách (hoặc dùng khách trùng SĐT) rồi gắn
 */
export async function POST(req: NextRequest, { params }: { params: { id: string } }) {
  try {
    const contactId = parseInt(params.id, 10);
    const denied = await denyContact(req, contactId);
    if (denied) return denied;
    const { user } = requestUser(req);
    const body = await req.json();

    if (body.action === 'open-thread') {
      const threadId = await openThreadForContact(contactId);
      return NextResponse.json({ threadId });
    }

    const channel = await executeScalar<string>('SELECT Channel FROM ChatContacts WHERE Id = @Id', {
      Id: { type: sql.Int, value: contactId },
    });
    if (!channel) return NextResponse.json({ error: 'Không tìm thấy liên hệ' }, { status: 404 });

    let customerId: number | null = null;
    let existed = false;
    if (body.action === 'link') {
      customerId = body.customerId ? Number(body.customerId) : null;
    } else if (body.action === 'create-customer') {
      const r = await createCustomerFromChat({ ...body, source: channel }, user);
      customerId = r.id;
      existed = r.existed;
    } else {
      return NextResponse.json({ error: 'Thao tác không hợp lệ' }, { status: 400 });
    }

    await executeNonQuery(
      'UPDATE ChatContacts SET CustomerId = @Cu, Phone = COALESCE(@Ph, Phone), UpdatedAt = SYSUTCDATETIME() WHERE Id = @Id',
      {
        Id: { type: sql.Int, value: contactId },
        Cu: { type: sql.Int, value: customerId },
        Ph: { type: sql.NVarChar(20), value: normalizePhone(body.phone) },
      }
    );
    const threadId = await executeScalar<number>('SELECT TOP 1 Id FROM ChatThreads WHERE ContactId = @Id', {
      Id: { type: sql.Int, value: contactId },
    });
    if (threadId) emitChat({ type: 'thread', threadId });
    await logAudit(user, user, 'UPDATE', 'ChatContacts', String(contactId), customerId ? `Liên kết khách hàng #${customerId}` : 'Gỡ liên kết khách hàng');
    return NextResponse.json({ success: true, customerId, existed });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}
