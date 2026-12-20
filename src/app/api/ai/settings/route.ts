import { NextRequest, NextResponse } from 'next/server';
import { isManagerRole, requestUser } from '@/lib/chat/common';
import { logAudit } from '@/lib/audit';
import { AiError, callAI } from '@/lib/ai/client';
import { AI_PROVIDERS, AiSettings, getAiSettings, publicAiSettings, saveAiSettings, usageSummary } from '@/lib/ai/settings';

export const dynamic = 'force-dynamic';

/** Quản lý / admin: cấu hình đầy đủ (không có khoá API) + thống kê. Người khác: chỉ biết tính năng nào đang bật. */
export async function GET(req: NextRequest) {
  try {
    const { role } = requestUser(req);
    const s = await getAiSettings();
    const features = {
      enabled: s.enabled && !!s.apiKey,
      chatSuggest: s.enabled && !!s.apiKey && s.chatSuggest,
      chatOrder: s.enabled && !!s.apiKey && s.chatOrder,
    };
    if (!isManagerRole(role)) return NextResponse.json({ features });
    return NextResponse.json({ features, settings: publicAiSettings(s), providers: AI_PROVIDERS, usage: await usageSummary() });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 500 });
  }
}

export async function PUT(req: NextRequest) {
  try {
    const { user, role } = requestUser(req);
    if (!isManagerRole(role)) return NextResponse.json({ error: 'Chỉ quản lý / admin được sửa cấu hình AI' }, { status: 403 });
    const body = await req.json();
    const changed = await saveAiSettings(body || {}, user);
    await logAudit(user, user, 'UPDATE', 'AiSettings', '-', `Cập nhật cấu hình trợ lý AI: ${changed.join(', ')}`);
    return NextResponse.json({ success: true, settings: publicAiSettings(await getAiSettings()) });
  } catch (e: any) {
    return NextResponse.json({ error: e.message }, { status: 400 });
  }
}

/** {action:'test', ...cấu hình đang sửa}: gọi thử 1 câu ngắn (khoá trống = dùng khoá đã lưu). */
export async function POST(req: NextRequest) {
  try {
    const { user, role } = requestUser(req);
    if (!isManagerRole(role)) return NextResponse.json({ error: 'Chỉ quản lý / admin' }, { status: 403 });
    const body = await req.json().catch(() => ({}));
    if (body.action !== 'test') return NextResponse.json({ error: 'Thao tác không hợp lệ' }, { status: 400 });
    const saved = await getAiSettings();
    const s: AiSettings = {
      ...saved,
      provider: body.provider in AI_PROVIDERS ? body.provider : saved.provider,
      baseUrl: String(body.baseUrl || saved.baseUrl).trim(),
      model: String(body.model || saved.model).trim(),
      apiKey: body.apiKey && !String(body.apiKey).startsWith('••••') ? String(body.apiKey).trim() : saved.apiKey,
      disableThinking: body.disableThinking ?? saved.disableThinking,
    };
    const r = await callAI({
      feature: 'test',
      user,
      settings: s,
      skipLimits: true,
      maxTokens: 30,
      timeoutMs: 20000,
      messages: [{ role: 'user', content: 'Trả lời đúng một câu ngắn bằng tiếng Việt: "Kết nối thành công".' }],
    });
    return NextResponse.json({ ok: true, reply: r.content, ms: r.durationMs, model: s.model });
  } catch (e: any) {
    const status = e instanceof AiError ? e.status : 500;
    return NextResponse.json({ ok: false, error: e.message }, { status });
  }
}
