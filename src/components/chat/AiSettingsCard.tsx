'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { useApp } from '@/contexts/AppContext';
import { useChatApi } from './chatClient';

type Provider = 'deepseek' | 'gemini' | 'openai' | 'custom';

interface Settings {
  enabled: boolean;
  provider: Provider;
  baseUrl: string;
  model: string;
  apiKeySet: boolean;
  apiKeyHint: string;
  disableThinking: boolean;
  dailyBudgetUsd: number;
  maxCallsPerUser: number;
  priceInput: number;
  priceCached: number;
  priceOutput: number;
  maskPhone: boolean;
  chatSuggest: boolean;
  chatOrder: boolean;
  taskParse: boolean;
  remapSuggest: boolean;
  briefEnabled: boolean;
  briefTime: string;
  briefThreadId: number;
  dataAsk: boolean;
  productionPlan: boolean;
  invoiceRead: boolean;
  visionProvider: Provider;
  visionBaseUrl: string;
  visionModel: string;
  visionApiKeySet: boolean;
  visionApiKeyHint: string;
  shopInfo: string;
  replyStyle: string;
}

interface UsageRow {
  feature: string;
  todayCalls: number;
  todayCost: number;
  calls: number;
  cost: number;
  inputTokens: number;
  cachedTokens: number;
  outputTokens: number;
  errors: number;
}

const FEATURE_LABELS: Record<string, string> = {
  chat_suggest: 'Gợi ý trả lời',
  chat_order: 'Điền đơn từ hội thoại',
  task_parse: 'Đọc đơn dán (Lên việc)',
  remap_suggest: 'Gợi ý gán sản phẩm',
  morning_brief: 'Bản tin sáng',
  data_ask: 'Hỏi đáp số liệu',
  production_plan: 'Gợi ý sản xuất',
  invoice_read: 'Đọc ảnh hóa đơn NCC',
  test: 'Kiểm tra kết nối',
};

const inputCls =
  'w-full px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs focus:outline-none focus:ring-2 focus:ring-teal-500/30 focus:border-teal-400';
const usd = (n: number) => '$' + (n < 0.01 && n > 0 ? n.toFixed(4) : n.toFixed(2));

const SHOP_INFO_SAMPLE = `- Bánh sinh nhật đặt trước tối thiểu 4 tiếng, cọc 50% qua chuyển khoản
- Giao nội thành qua Ahamove / Grab, phí ship khách trả tài xế
- Bánh kem bảo quản ngăn mát, dùng trong 24 giờ
- Có viết chữ, cắm nến, tặng dao dĩa miễn phí`;

export default function AiSettingsCard() {
  const { toast } = useApp();
  const api = useChatApi();
  const [s, setS] = useState<Settings | null>(null);
  const [providers, setProviders] = useState<Record<Provider, { label: string; baseUrl: string; model: string }> | null>(null);
  const [usage, setUsage] = useState<UsageRow[]>([]);
  const [apiKey, setApiKey] = useState('');
  const [visionKey, setVisionKey] = useState('');
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testMsg, setTestMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [showAdvanced, setShowAdvanced] = useState(false);
  const [groups, setGroups] = useState<{ threadId: number; name: string; accountName: string }[]>([]);
  const [briefStatus, setBriefStatus] = useState<{ at: string; ok: boolean; message: string } | null>(null);
  const [briefBusy, setBriefBusy] = useState<'' | 'preview' | 'send'>('');
  const [briefPreview, setBriefPreview] = useState('');

  const load = useCallback(async () => {
    try {
      const d = await api<any>('/api/ai/settings');
      if (d.settings) {
        setS(d.settings);
        setProviders(d.providers);
        setUsage(d.usage?.byFeature || []);
        setGroups(d.zaloGroups || []);
        setBriefStatus(d.briefStatus || null);
      }
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  }, [api, toast]);

  useEffect(() => {
    load();
  }, [load]);

  if (!s || !providers) return null;
  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => setS((x) => (x ? { ...x, [k]: v } : x));

  const changeProvider = (p: Provider) => {
    const pr = providers[p];
    setS((x) => (x ? { ...x, provider: p, baseUrl: pr.baseUrl || x.baseUrl, model: pr.model || x.model } : x));
  };

  const save = async () => {
    setSaving(true);
    try {
      const { apiKeySet, apiKeyHint, visionApiKeySet, visionApiKeyHint, ...rest } = s;
      const d = await api<any>('/api/ai/settings', { method: 'PUT', body: { ...rest, apiKey, visionApiKey: visionKey } });
      setS(d.settings);
      setApiKey('');
      setVisionKey('');
      toast('Đã lưu cấu hình trợ lý AI', 'success');
      load();
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const test = async () => {
    setTesting(true);
    setTestMsg(null);
    try {
      const d = await api<any>('/api/ai/settings', {
        method: 'POST',
        body: { action: 'test', provider: s.provider, baseUrl: s.baseUrl, model: s.model, apiKey, disableThinking: s.disableThinking },
      });
      setTestMsg({ ok: true, text: `Kết nối được (${d.model}, ${(d.ms / 1000).toFixed(1)} giây): “${d.reply}”` });
    } catch (e) {
      setTestMsg({ ok: false, text: (e as Error).message });
    } finally {
      setTesting(false);
    }
  };

  const brief = async (action: 'preview' | 'send') => {
    if (action === 'send' && !window.confirm('Gửi bản tin sáng vào nhóm Zalo đang chọn ngay bây giờ?')) return;
    setBriefBusy(action);
    try {
      const d = await api<any>('/api/ai/settings', { method: 'POST', body: { action: `brief_${action}`, threadId: s.briefThreadId || undefined } });
      setBriefPreview(d.text || '');
      if (d.status) setBriefStatus(d.status);
      if (action === 'send') toast('Đã gửi bản tin vào nhóm Zalo', 'success');
      else if (!d.aiOk && d.aiError) toast('AI chưa viết được tóm tắt: ' + d.aiError, 'error');
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBriefBusy('');
    }
  };

  const todayCost = usage.reduce((a, r) => a + r.todayCost, 0);
  const monthCost = usage.reduce((a, r) => a + r.cost, 0);

  return (
    <section className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-bold text-slate-800">Trợ lý AI</h3>
          <p className="text-[11px] text-slate-500 mt-0.5">
            Gợi ý trả lời, điền đơn, đọc đơn dán, gợi ý gán sản phẩm, bản tin sáng. AI chỉ soạn nháp — nhân viên luôn xem, sửa rồi mới gửi / lưu.
          </p>
        </div>
        <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 shrink-0">
          <input type="checkbox" checked={s.enabled} onChange={(e) => set('enabled', e.target.checked)} />
          Bật
        </label>
      </div>

      <div className="grid md:grid-cols-3 gap-3 text-[11px] text-slate-500">
        <label>
          Nhà cung cấp
          <select className={inputCls + ' mt-1'} value={s.provider} onChange={(e) => changeProvider(e.target.value as Provider)}>
            {(Object.keys(providers) as Provider[]).map((p) => (
              <option key={p} value={p}>
                {providers[p].label}
              </option>
            ))}
          </select>
        </label>
        <label>
          Model
          <input className={inputCls + ' mt-1'} value={s.model} onChange={(e) => set('model', e.target.value)} placeholder="deepseek-flash" />
        </label>
        <label>
          Khoá API {s.apiKeySet && <span className="text-emerald-700">(đã lưu {s.apiKeyHint})</span>}
          <input
            type="password"
            autoComplete="off"
            className={inputCls + ' mt-1'}
            value={apiKey}
            onChange={(e) => setApiKey(e.target.value)}
            placeholder={s.apiKeySet ? 'Để trống = giữ khoá cũ' : 'sk-…'}
          />
        </label>
        {s.provider === 'custom' && (
          <label className="md:col-span-3">
            Địa chỉ API (base URL, tương thích OpenAI)
            <input className={inputCls + ' mt-1'} value={s.baseUrl} onChange={(e) => set('baseUrl', e.target.value)} placeholder="https://…/v1" />
          </label>
        )}
      </div>
      {s.provider === 'deepseek' && (
        <p className="text-[11px] text-slate-500">
          Lấy khoá ở platform.deepseek.com → API keys (nạp tiền trước). Dữ liệu hội thoại được xử lý trên máy chủ DeepSeek (Trung Quốc) — SĐT trong
          hội thoại được che trước khi gửi.
        </p>
      )}

      <div className="flex flex-wrap gap-x-5 gap-y-2 text-xs text-slate-700">
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={s.chatSuggest} onChange={(e) => set('chatSuggest', e.target.checked)} />
          Nút “AI” gợi ý trả lời ở ô soạn tin
        </label>
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={s.chatOrder} onChange={(e) => set('chatOrder', e.target.checked)} />
          Nút “AI điền từ hội thoại” khi tạo đơn
        </label>
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={s.taskParse} onChange={(e) => set('taskParse', e.target.checked)} />
          Nút “Dán đơn (AI)” khi lên việc bếp (đơn sỉ / bánh đặt)
        </label>
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={s.remapSuggest} onChange={(e) => set('remapSuggest', e.target.checked)} />
          “AI gợi ý” khi gán lại hàng ngoài danh mục (Đối chiếu tồn kho)
        </label>
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={s.dataAsk} onChange={(e) => set('dataAsk', e.target.checked)} />
          Trang “Hỏi đáp số liệu (AI)” (quản lý / kế toán)
        </label>
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={s.productionPlan} onChange={(e) => set('productionPlan', e.target.checked)} />
          AI giải thích gợi ý sản xuất (Kho thành phẩm)
        </label>
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={s.invoiceRead} onChange={(e) => set('invoiceRead', e.target.checked)} />
          “Đọc ảnh hóa đơn (AI)” khi lập phiếu nhập kho
        </label>
      </div>

      <div className="rounded-xl border border-slate-200 p-3 space-y-2">
        <div className="text-xs font-semibold text-slate-700">Model đọc ảnh (hóa đơn nhà cung cấp)</div>
        <p className="text-[11px] text-slate-500">
          DeepSeek không đọc được ảnh. Nhập khoá Google Gemini (aistudio.google.com → Get API key, có gói miễn phí) để dùng “Đọc ảnh hóa đơn”. Để trống
          = dùng cấu hình chính ở trên (chỉ được nếu cấu hình chính là Gemini / OpenAI). Chi phí đọc ảnh ước tính theo giá ở mục hạn mức nên có thể lệch.
        </p>
        <div className="grid md:grid-cols-3 gap-3 text-[11px] text-slate-500">
          <label>
            Nhà cung cấp
            <select
              className={inputCls + ' mt-1'}
              value={s.visionProvider}
              onChange={(e) => {
                const p = e.target.value as Provider;
                setS((x) => (x ? { ...x, visionProvider: p, visionBaseUrl: providers[p].baseUrl || x.visionBaseUrl, visionModel: providers[p].model || x.visionModel } : x));
              }}
            >
              {(Object.keys(providers) as Provider[])
                .filter((p) => p !== 'deepseek')
                .map((p) => (
                  <option key={p} value={p}>
                    {providers[p].label}
                  </option>
                ))}
            </select>
          </label>
          <label>
            Model
            <input className={inputCls + ' mt-1'} value={s.visionModel} onChange={(e) => set('visionModel', e.target.value)} placeholder="gemini-2.5-flash" />
          </label>
          <label>
            Khoá API {s.visionApiKeySet && <span className="text-emerald-700">(đã lưu {s.visionApiKeyHint})</span>}
            <input
              type="password"
              autoComplete="off"
              className={inputCls + ' mt-1'}
              value={visionKey}
              onChange={(e) => setVisionKey(e.target.value)}
              placeholder={s.visionApiKeySet ? 'Để trống = giữ khoá cũ' : 'AIza…'}
            />
          </label>
          {s.visionProvider === 'custom' && (
            <label className="md:col-span-3">
              Địa chỉ API (tương thích OpenAI)
              <input className={inputCls + ' mt-1'} value={s.visionBaseUrl} onChange={(e) => set('visionBaseUrl', e.target.value)} />
            </label>
          )}
        </div>
      </div>

      <div className="rounded-xl border border-slate-200 p-3 space-y-2">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-slate-700">
          <label className="flex items-center gap-2 font-semibold">
            <input type="checkbox" checked={s.briefEnabled} onChange={(e) => set('briefEnabled', e.target.checked)} />
            Bản tin sáng gửi nhóm Zalo
          </label>
          <label className="flex items-center gap-1.5 text-[11px] text-slate-500">
            Giờ gửi
            <input type="time" className={inputCls + ' !w-28'} value={s.briefTime} onChange={(e) => set('briefTime', e.target.value)} />
          </label>
          <select
            className={inputCls + ' !w-auto min-w-[220px]'}
            value={s.briefThreadId || ''}
            onChange={(e) => set('briefThreadId', Number(e.target.value) || 0)}
          >
            <option value="">— Chọn nhóm Zalo —</option>
            {groups.map((g) => (
              <option key={g.threadId} value={g.threadId}>
                {g.name}
                {g.accountName ? ` (${g.accountName})` : ''}
              </option>
            ))}
          </select>
        </div>
        <p className="text-[11px] text-slate-500">
          Mỗi sáng gửi số liệu hôm qua: doanh thu quầy theo cửa hàng, đơn online, hàng hủy, két / chuyển khoản lệch, việc bếp trễ hạn, hóa đơn và phiếu chi
          chờ duyệt. Số liệu do hệ thống tính; AI chỉ viết vài câu nhận xét ở đầu (AI lỗi vẫn gửi số liệu). Nhóm lấy từ Hộp thư của tài khoản Zalo cá
          nhân đã kết nối.
          {!groups.length && <span className="text-amber-700"> Chưa có nhóm Zalo nào trong Hộp thư.</span>}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <button onClick={() => brief('preview')} disabled={!!briefBusy} className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold hover:bg-slate-50 disabled:opacity-50">
            {briefBusy === 'preview' ? 'Đang soạn…' : 'Xem trước'}
          </button>
          <button
            onClick={() => brief('send')}
            disabled={!!briefBusy || !s.briefThreadId}
            className="px-3 py-1.5 rounded-lg border border-slate-200 text-xs font-semibold hover:bg-slate-50 disabled:opacity-50"
          >
            {briefBusy === 'send' ? 'Đang gửi…' : 'Gửi ngay'}
          </button>
          {briefStatus && (
            <span className={`text-[11px] ${briefStatus.ok ? 'text-slate-500' : 'text-red-600'}`}>
              Lần gần nhất {new Date(briefStatus.at).toLocaleString('vi-VN')}: {briefStatus.message}
            </span>
          )}
        </div>
        {briefPreview && <pre className="whitespace-pre-wrap text-[11px] bg-slate-50 rounded-lg p-3 text-slate-800 font-sans">{briefPreview}</pre>}
      </div>

      <label className="block text-[11px] text-slate-500">
        Thông tin & chính sách tiệm cho AI (giờ mở cửa, đặt cọc, ship, bảo quản, câu khách hay hỏi…)
        <textarea
          className={inputCls + ' mt-1'}
          rows={6}
          value={s.shopInfo}
          onChange={(e) => set('shopInfo', e.target.value)}
          placeholder={SHOP_INFO_SAMPLE}
        />
        <span className="block mt-1 text-slate-400">
          Tên, địa chỉ, hotline, giờ nhận hàng, phí ship và giá món được lấy tự động từ hệ thống — ở đây chỉ ghi phần hệ thống chưa có. AI không trả lời
          ngoài các thông tin này.
        </span>
      </label>
      <label className="block text-[11px] text-slate-500">
        Cách xưng hô / giọng văn
        <textarea className={inputCls + ' mt-1'} rows={2} value={s.replyStyle} onChange={(e) => set('replyStyle', e.target.value)} />
      </label>

      <button type="button" onClick={() => setShowAdvanced((v) => !v)} className="text-[11px] text-teal-700 hover:underline">
        {showAdvanced ? 'Ẩn' : 'Hiện'} hạn mức & giá token
      </button>
      {showAdvanced && (
        <div className="grid md:grid-cols-3 gap-3 text-[11px] text-slate-500">
          <label>
            Hạn mức chi phí / ngày (USD, 0 = không giới hạn)
            <input type="number" min={0} step={0.5} className={inputCls + ' mt-1'} value={s.dailyBudgetUsd} onChange={(e) => set('dailyBudgetUsd', Number(e.target.value) || 0)} />
          </label>
          <label>
            Số lượt tối đa / người / ngày (0 = không giới hạn)
            <input type="number" min={0} className={inputCls + ' mt-1'} value={s.maxCallsPerUser} onChange={(e) => set('maxCallsPerUser', Number(e.target.value) || 0)} />
          </label>
          <div className="space-y-2 pt-4">
            <label className="flex items-center gap-2 text-xs text-slate-700">
              <input type="checkbox" checked={s.maskPhone} onChange={(e) => set('maskPhone', e.target.checked)} />
              Che SĐT trước khi gửi AI
            </label>
            <label className="flex items-center gap-2 text-xs text-slate-700">
              <input type="checkbox" checked={s.disableThinking} onChange={(e) => set('disableThinking', e.target.checked)} />
              Tắt chế độ “suy nghĩ” (DeepSeek — nhanh, rẻ hơn)
            </label>
          </div>
          <label>
            Giá đầu vào (USD / 1 triệu token)
            <input type="number" min={0} step={0.01} className={inputCls + ' mt-1'} value={s.priceInput} onChange={(e) => set('priceInput', Number(e.target.value) || 0)} />
          </label>
          <label>
            Giá đầu vào trúng cache
            <input type="number" min={0} step={0.001} className={inputCls + ' mt-1'} value={s.priceCached} onChange={(e) => set('priceCached', Number(e.target.value) || 0)} />
          </label>
          <label>
            Giá đầu ra
            <input type="number" min={0} step={0.01} className={inputCls + ' mt-1'} value={s.priceOutput} onChange={(e) => set('priceOutput', Number(e.target.value) || 0)} />
          </label>
          <p className="md:col-span-3 text-slate-400">
            Giá chỉ dùng để ước tính chi phí và chặn khi vượt hạn mức — số tiền thật xem ở trang nhà cung cấp.
          </p>
        </div>
      )}

      {testMsg && (
        <div className={`text-[11px] rounded-lg px-3 py-2 ${testMsg.ok ? 'bg-emerald-50 text-emerald-800' : 'bg-red-50 text-red-700'}`}>{testMsg.text}</div>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <button onClick={test} disabled={testing} className="px-4 py-2 rounded-lg border border-slate-200 text-xs font-semibold hover:bg-slate-50 disabled:opacity-50">
          {testing ? 'Đang thử…' : 'Kiểm tra kết nối'}
        </button>
        <button onClick={save} disabled={saving} className="px-4 py-2 rounded-lg bg-teal-600 hover:bg-teal-700 text-white text-xs font-semibold disabled:opacity-50">
          {saving ? 'Đang lưu…' : 'Lưu'}
        </button>
      </div>

      <div className="border-t border-slate-100 pt-3">
        <div className="text-[11px] text-slate-500 mb-2">
          Đã dùng (ước tính): hôm nay <b className="text-slate-800">{usd(todayCost)}</b>
          {s.dailyBudgetUsd > 0 && <> / {usd(s.dailyBudgetUsd)}</>} · 30 ngày <b className="text-slate-800">{usd(monthCost)}</b>
        </div>
        {usage.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full text-[11px]">
              <thead className="text-slate-500">
                <tr className="text-left border-b border-slate-100">
                  <th className="py-1 pr-2 font-medium">Tính năng</th>
                  <th className="py-1 px-2 font-medium text-right">Hôm nay</th>
                  <th className="py-1 px-2 font-medium text-right">30 ngày</th>
                  <th className="py-1 px-2 font-medium text-right">Token vào / cache / ra</th>
                  <th className="py-1 px-2 font-medium text-right">Chi phí</th>
                  <th className="py-1 pl-2 font-medium text-right">Lỗi</th>
                </tr>
              </thead>
              <tbody>
                {usage.map((r) => (
                  <tr key={r.feature} className="border-b border-slate-50">
                    <td className="py-1 pr-2">{FEATURE_LABELS[r.feature] || r.feature}</td>
                    <td className="py-1 px-2 text-right">{r.todayCalls}</td>
                    <td className="py-1 px-2 text-right">{r.calls}</td>
                    <td className="py-1 px-2 text-right text-slate-500">
                      {r.inputTokens.toLocaleString('vi-VN')} / {r.cachedTokens.toLocaleString('vi-VN')} / {r.outputTokens.toLocaleString('vi-VN')}
                    </td>
                    <td className="py-1 px-2 text-right">{usd(r.cost)}</td>
                    <td className={`py-1 pl-2 text-right ${r.errors ? 'text-red-600' : 'text-slate-400'}`}>{r.errors}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}
