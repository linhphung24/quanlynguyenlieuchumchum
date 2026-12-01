import { NextRequest, NextResponse } from 'next/server';
import { requirePermission } from '@/lib/serverAuth';
import { getEInvoiceSettings, saveEInvoiceSettings } from '@/lib/einvoice/store';
import { getCertificates, getMeInvoiceConfig, getTemplates, getToken, isSandboxTaxCode } from '@/lib/einvoice/meinvoice';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const FEATURE = 'Menu_EInvoices';

function connInfo() {
  const cfg = getMeInvoiceConfig();
  return cfg ? { configured: true, taxCode: cfg.taxCode, username: cfg.username, sandbox: isSandboxTaxCode(cfg.taxCode) } : { configured: false };
}

export async function GET(req: NextRequest) {
  const a = await requirePermission(req, FEATURE, 'view');
  if (a instanceof NextResponse) return a;
  try {
    return NextResponse.json({ settings: await getEInvoiceSettings(), connection: connInfo() });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}

export async function PUT(req: NextRequest) {
  const a = await requirePermission(req, FEATURE, 'edit');
  if (a instanceof NextResponse) return a;
  try {
    const settings = await saveEInvoiceSettings(await req.json(), a.user);
    return NextResponse.json({ success: true, settings });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 400 });
  }
}

/** POST { action: 'test' } — kiểm tra kết nối: token, mẫu hóa đơn (ký hiệu), chứng thư số ký từ xa */
export async function POST(req: NextRequest) {
  const a = await requirePermission(req, FEATURE, 'edit');
  if (a instanceof NextResponse) return a;
  const cfg = getMeInvoiceConfig();
  if (!cfg) return NextResponse.json({ error: 'Máy chủ chưa có biến môi trường MEINVOICE_CLIENT_ID / _CLIENT_SECRET / _TAXCODE / _USERNAME / _PASSWORD' }, { status: 400 });
  try {
    await getToken(cfg, true);
    const [templates, certificates] = await Promise.all([getTemplates(cfg), getCertificates(cfg).catch(() => [])]);
    return NextResponse.json({
      success: true,
      connection: connInfo(),
      templates: templates.filter((t) => !t.Inactive),
      certificates: certificates.map((c) => ({ serial: c.CertificateSN, name: c.AuthOrganizeName, expires: c.ExpirationTime })),
    });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 400 });
  }
}
