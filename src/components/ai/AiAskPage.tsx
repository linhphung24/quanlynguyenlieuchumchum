'use client';

import React, { useEffect, useRef, useState } from 'react';
import { useApp } from '@/contexts/AppContext';
import { useChatApi } from '@/components/chat/chatClient';
import { Icon, btnPrimary, btnSecondary, textareaCls, toolbarCls } from '@/components/shared/ui';

interface Turn {
  role: 'user' | 'assistant';
  content: string;
  tools?: { name: string; args: any; error?: string }[];
  error?: boolean;
}

const TOOL_LABELS: Record<string, string> = {
  pos_revenue: 'Doanh thu quầy',
  pos_top_items: 'Món bán chạy',
  fg_waste: 'Hủy hàng',
  fg_stock: 'Tồn thành phẩm',
  online_orders: 'Đơn online',
  material_stock: 'Tồn nguyên liệu',
  material_purchases: 'Nhập nguyên liệu',
  kitchen_tasks: 'Việc bếp',
};

const EXAMPLES = [
  'Doanh thu tuần này so với tuần trước thế nào?',
  'Món nào bán chạy nhất tháng này?',
  'Tháng trước hủy bao nhiêu bánh, món nào hủy nhiều nhất?',
  'Nguyên liệu nào đang dưới định mức?',
  'Tháng này nhập hàng của nhà cung cấp nào nhiều tiền nhất?',
  'Doanh thu theo thứ trong tuần 4 tuần gần đây, thứ mấy bán tốt nhất?',
];

const STORAGE_KEY = 'cc_ai_ask_history';

function dmy(s: string | undefined) {
  return s && /^\d{4}-\d{2}-\d{2}$/.test(s) ? `${s.slice(8, 10)}/${s.slice(5, 7)}` : '';
}

export default function AiAskPage() {
  const { toast } = useApp();
  const api = useChatApi();
  const [turns, setTurns] = useState<Turn[]>([]);
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    try {
      const saved = sessionStorage.getItem(STORAGE_KEY);
      if (saved) setTurns(JSON.parse(saved));
    } catch {}
    api<{ features?: { enabled?: boolean } }>('/api/ai/settings')
      .then((d) => setEnabled(!!d.features?.enabled))
      .catch(() => setEnabled(false));
  }, [api]);

  useEffect(() => {
    try {
      sessionStorage.setItem(STORAGE_KEY, JSON.stringify(turns.slice(-30)));
    } catch {}
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [turns]);

  const ask = async (text?: string) => {
    const question = (text ?? q).trim();
    if (!question || busy) return;
    const history = turns.filter((t) => !t.error).map((t) => ({ role: t.role, content: t.content }));
    setTurns((t) => [...t, { role: 'user', content: question }]);
    setQ('');
    setBusy(true);
    try {
      const d = await api<{ answer: string; toolsUsed: Turn['tools'] }>('/api/ai/ask', { method: 'POST', body: { question, history } });
      setTurns((t) => [...t, { role: 'assistant', content: d.answer, tools: d.toolsUsed }]);
    } catch (e) {
      setTurns((t) => [...t, { role: 'assistant', content: (e as Error).message, error: true }]);
    } finally {
      setBusy(false);
    }
  };

  const reset = () => {
    setTurns([]);
    toast('Đã bắt đầu cuộc hỏi mới', 'success');
  };

  return (
    <div className="flex flex-col h-[calc(100vh-4rem)] bg-[#f4efe8] text-[#1a0f07] overflow-hidden">
      <div className={`${toolbarCls} shrink-0`}>
        <p className="text-[13px] text-[#5b4a3b] flex-1 min-w-[14rem]">AI chỉ đọc số liệu, không sửa gì. Số quan trọng nên xem lại ở báo cáo gốc.</p>
        <button className={btnSecondary} onClick={reset} disabled={busy || !turns.length}>
          <Icon name="refresh" /> Cuộc hỏi mới
        </button>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto custom-scrollbar bg-white">
        <div className="max-w-3xl mx-auto px-4 md:px-5 py-5 space-y-4 text-[13px]">
          {enabled === false && (
            <div className="rounded-xl bg-[#ffe7c7] text-[#6b3a10] px-4 py-3">
              Trợ lý AI chưa bật. Quản lý vào phân hệ Chat, trang Cài đặt kênh chat, mục Trợ lý AI để nhập khoá và bật.
            </div>
          )}
          {!turns.length && (
            <div>
              <h2 className="text-[15px] font-extrabold mb-1">Hỏi thử</h2>
              <ul className="divide-y divide-slate-100">
                {EXAMPLES.map((e) => (
                  <li key={e}>
                    <button
                      onClick={() => ask(e)}
                      disabled={busy || enabled === false}
                      className="w-full flex items-center justify-between gap-3 text-left py-2.5 font-semibold hover:text-[#8a4a17] disabled:text-slate-500 disabled:pointer-events-none"
                    >
                      {e}
                      <Icon name="chevronRight" />
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {turns.map((t, i) =>
            t.role === 'user' ? (
              <div key={i} className="flex justify-end">
                <div className="max-w-[85%] rounded-2xl rounded-br-md bg-[#eed3b8] px-4 py-2.5 whitespace-pre-wrap">{t.content}</div>
              </div>
            ) : (
              <div key={i} className="flex justify-start">
                <div className={`max-w-[90%] rounded-2xl rounded-bl-md px-4 py-3 ${t.error ? 'bg-[#fbd9d6] text-[#8c1d16]' : 'bg-[#f4efe8]'}`}>
                  <div className="whitespace-pre-wrap leading-relaxed">{t.content}</div>
                  {!!t.tools?.length && (
                    <p className="mt-2 text-xs text-[#5b4a3b]">
                      Lấy từ:{' '}
                      {t.tools.map((x, j) => (
                        <span key={j} title={JSON.stringify(x.args)} className={x.error ? 'text-[#8c1d16]' : ''}>
                          {j > 0 && ', '}
                          {TOOL_LABELS[x.name] || x.name}
                          {x.args?.from || x.args?.to ? ` ${dmy(x.args.from)}–${dmy(x.args.to)}` : ''}
                          {x.error ? ' (lỗi)' : ''}
                        </span>
                      ))}
                    </p>
                  )}
                </div>
              </div>
            )
          )}
          {busy && <p className="text-[#5b4a3b]">Đang tra số liệu...</p>}
          <div ref={endRef} />
        </div>
      </div>

      <div className="shrink-0 px-4 md:px-5 py-3 border-t border-[#ddd0c1]">
        <div className="max-w-3xl mx-auto flex gap-2 items-end">
          <textarea
            className={`${textareaCls} flex-1 resize-none`}
            rows={2}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                ask();
              }
            }}
            placeholder="VD: Doanh thu hôm qua của từng cửa hàng?"
            aria-label="Câu hỏi"
            disabled={enabled === false}
          />
          <button className={btnPrimary} onClick={() => ask()} disabled={busy || !q.trim() || enabled === false}>
            <Icon name="send" /> Hỏi
          </button>
        </div>
      </div>
    </div>
  );
}
