'use client';

import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { useApp } from '@/contexts/AppContext';
import { ZaloNotificationConfig, LowStockProductItem } from '@/types';
import { safeHeaderValue } from '@/lib/utils';
import {
  pageCls,
  toolbarCls,
  inputCls,
  fieldCls,
  labelCls,
  btnPrimary,
  btnSecondary,
  btnIcon,
  theadCls,
  thCls,
  Divider,
  KpiGrid,
  Kpi,
  Badge,
  Spinner,
  SearchInput,
  Modal,
  Icon,
  fmtQty,
} from '@/components/shared/ui';

type Method = 'bot' | 'oa' | 'webhook';

const METHOD_LABELS: Record<Method, { label: string; hint: string }> = {
  bot: { label: 'Zalo Bot', hint: 'Khuyên dùng, miễn phí' },
  oa: { label: 'Zalo OA', hint: 'Official Account' },
  webhook: { label: 'Webhook', hint: 'n8n, Make, bot riêng' },
};

// Giữ khớp MAX_SEND_TIMES trong services/zaloAlertService.ts
const MAX_SEND_TIMES = 12;
const PRESET_TIMES = ['07:00', '08:00', '12:00', '15:00', '17:00', '20:00'];
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

const parseTimes = (s?: string | null) =>
  Array.from(new Set(String(s || '').split(',').map((t) => t.trim()).filter((t) => TIME_RE.test(t)))).sort();

const nowHHmm = () => {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

export default function ZaloNotificationPage() {
  const { toast, user } = useApp();
  const currentUser = user?.Username || user?.FullName || 'admin';

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [sendingNow, setSendingNow] = useState(false);
  const [detectingChatId, setDetectingChatId] = useState(false);
  const [mainTab, setMainTab] = useState<'products' | 'config'>('products');
  const [showPreview, setShowPreview] = useState(false);

  // Cấu hình
  const [isEnabled, setIsEnabled] = useState(true);
  const [sendTimes, setSendTimes] = useState<string[]>(['08:00']);
  const [newTime, setNewTime] = useState('12:00');
  const [method, setMethod] = useState<Method>('bot');
  const [botToken, setBotToken] = useState('');
  const [chatId, setChatId] = useState('');
  const [oaAccessToken, setOaAccessToken] = useState('');
  const [oaUserId, setOaUserId] = useState('');
  const [webhookUrl, setWebhookUrl] = useState('');
  const [minStockOnly, setMinStockOnly] = useState(true);
  const [includeZeroMinStock, setIncludeZeroMinStock] = useState(false);
  const [selectedProductIds, setSelectedProductIds] = useState<number[]>([]);
  const [showToken, setShowToken] = useState(false);
  const [lastSentAt, setLastSentAt] = useState<string | null>(null);
  const [lastStatus, setLastStatus] = useState('');
  const [dirty, setDirty] = useState(false);

  // Sản phẩm
  const [lowStockProducts, setLowStockProducts] = useState<LowStockProductItem[]>([]);
  const [allProducts, setAllProducts] = useState<LowStockProductItem[]>([]);
  const [productView, setProductView] = useState<'low-stock' | 'all'>('low-stock');
  const [searchTerm, setSearchTerm] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');

  // Đánh dấu có thay đổi chưa lưu
  const edit = <T,>(setter: (v: T) => void) => (v: T) => {
    setter(v);
    setDirty(true);
  };

  const loadConfig = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/alerts/zalo/config');
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'Không thể tải cấu hình Zalo');
      const cfg: ZaloNotificationConfig = data.config;
      setIsEnabled(cfg.IsEnabled);
      const times = parseTimes(cfg.SendTimes || cfg.SendTime);
      setSendTimes(times.length ? times : ['08:00']);
      setMethod(cfg.Method || 'bot');
      setBotToken(cfg.BotToken || '');
      setChatId(cfg.ChatId || '');
      setOaAccessToken(cfg.OaAccessToken || '');
      setOaUserId(cfg.OaUserId || '');
      setWebhookUrl(cfg.WebhookUrl || '');
      setMinStockOnly(cfg.MinStockOnly !== undefined ? cfg.MinStockOnly : true);
      setIncludeZeroMinStock(Boolean(cfg.IncludeZeroMinStock));
      setLastSentAt(cfg.LastSentAt || null);
      setLastStatus(cfg.LastStatus || '');

      // Nguồn duy nhất: Products.IsAlertEnabled (cùng công tắc "Báo Zalo" ở Kho hàng & Giá vốn)
      setSelectedProductIds(
        ((data.allProducts || []) as LowStockProductItem[]).filter((p) => p.IsAlertEnabled !== false).map((p) => p.Id)
      );
      setLowStockProducts(data.lowStockProducts || []);
      setAllProducts(data.allProducts || []);
      setDirty(false);
    } catch (err) {
      toast('Lỗi: ' + (err as Error).message, 'error');
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    loadConfig();
  }, [loadConfig]);

  const handleSave = async () => {
    if (sendTimes.length === 0) {
      toast('Cần ít nhất 1 giờ gửi trong ngày', 'error');
      setMainTab('config');
      return;
    }
    setSaving(true);
    try {
      const payload: Partial<ZaloNotificationConfig> = {
        IsEnabled: isEnabled,
        SendTime: sendTimes[0],
        SendTimes: sendTimes.join(','),
        Method: method,
        BotToken: botToken.trim(),
        ChatId: chatId.trim(),
        OaAccessToken: oaAccessToken.trim(),
        OaUserId: oaUserId.trim(),
        WebhookUrl: webhookUrl.trim(),
        MinStockOnly: minStockOnly,
        IncludeZeroMinStock: includeZeroMinStock,
      };
      const res = await fetch('/api/alerts/zalo/config', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ config: payload, currentUser }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || 'Lưu cấu hình thất bại');
      toast('Đã lưu cấu hình thông báo Zalo', 'success');
      if (data.config) {
        setSendTimes(parseTimes(data.config.SendTimes || data.config.SendTime));
        setLastStatus(data.config.LastStatus || '');
      }
      setDirty(false);
    } catch (err) {
      toast('Lỗi: ' + (err as Error).message, 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleAutoDetectChatId = async () => {
    if (!botToken.trim()) {
      toast('Nhập Bot Token trước khi tìm Chat ID', 'error');
      return;
    }
    setDetectingChatId(true);
    try {
      const res = await fetch('/api/alerts/zalo/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'get_chat_id', botToken: botToken.trim() }),
      });
      const data = await res.json();
      if (!data.success || !data.chatId) throw new Error(data.error || 'Không tìm thấy Chat ID');
      setChatId(data.chatId);
      setDirty(true);
      toast(`Đã tìm thấy "${data.chatName || data.chatId}" và điền Chat ID`, 'success');
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setDetectingChatId(false);
    }
  };

  const handleTestConnection = async () => {
    if (method === 'bot' && (!botToken.trim() || !chatId.trim())) {
      toast('Nhập đủ Bot Token và Chat ID trước khi kiểm tra', 'error');
      setMainTab('config');
      return;
    }
    setTesting(true);
    try {
      const res = await fetch('/api/alerts/zalo/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          isTest: true,
          customConfig: {
            Method: method,
            BotToken: botToken.trim(),
            ChatId: chatId.trim(),
            OaAccessToken: oaAccessToken.trim(),
            OaUserId: oaUserId.trim(),
            WebhookUrl: webhookUrl.trim(),
            SendTimes: sendTimes.join(','),
          },
        }),
      });
      const data = await res.json();
      if (!data.success) throw new Error(data.message || data.error || 'Gửi tin thử thất bại');
      toast('Đã gửi tin thử, kiểm tra Zalo của bạn', 'success');
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setTesting(false);
    }
  };

  const handleSendNow = async () => {
    if (dirty && !confirm('Cấu hình có thay đổi chưa lưu — gửi ngay sẽ dùng cấu hình ĐÃ LƯU. Tiếp tục?')) return;
    if (!dirty && !confirm('Quét kho và gửi ngay thông báo tồn kho qua Zalo?')) return;
    setSendingNow(true);
    try {
      const res = await fetch('/api/alerts/zalo/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ currentUser }),
      });
      const data = await res.json();
      if (!data.success) throw new Error(data.message || data.error || 'Gửi thông báo thất bại');
      toast(data.message || `Đã gửi (${data.count || 0} mặt hàng)`, 'success');
      await loadConfig();
    } catch (err) {
      toast((err as Error).message, 'error');
    } finally {
      setSendingNow(false);
    }
  };

  // Bật/tắt cảnh báo theo sản phẩm — ghi thẳng vào Products.IsAlertEnabled
  const patchAlert = async (ids: number[], value: boolean) => {
    try {
      const res = await fetch('/api/products', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json', 'x-user': safeHeaderValue(currentUser, 'system') },
        body: JSON.stringify(ids.length === 1 ? { id: ids[0], isAlertEnabled: value } : { ids, isAlertEnabled: value }),
      });
      if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || 'Không lưu được');
    } catch (err) {
      toast('Lỗi cập nhật cảnh báo: ' + (err as Error).message, 'error');
      loadConfig();
    }
  };

  const toggleProduct = (p: LowStockProductItem) => {
    const next = !selectedProductIds.includes(p.Id);
    setSelectedProductIds((prev) => (next ? [...prev, p.Id] : prev.filter((id) => id !== p.Id)));
    patchAlert([p.Id], next);
  };

  const setMany = (ids: number[], value: boolean) => {
    if (ids.length === 0) return;
    setSelectedProductIds((prev) => {
      const set = new Set(prev);
      ids.forEach((id) => (value ? set.add(id) : set.delete(id)));
      return Array.from(set);
    });
    toast(`${value ? 'Bật' : 'Tắt'} cảnh báo cho ${ids.length} mặt hàng`, 'info');
    patchAlert(ids, value);
  };

  // Giờ gửi
  const addTime = (t: string) => {
    if (!TIME_RE.test(t)) return toast('Giờ không hợp lệ', 'error');
    if (sendTimes.includes(t)) return toast(`${t} đã có trong lịch`, 'info');
    if (sendTimes.length >= MAX_SEND_TIMES) return toast(`Tối đa ${MAX_SEND_TIMES} lần gửi mỗi ngày`, 'error');
    edit(setSendTimes)([...sendTimes, t].sort());
  };
  const removeTime = (t: string) => edit(setSendTimes)(sendTimes.filter((x) => x !== t));

  const nextSend = useMemo(() => {
    if (!isEnabled || sendTimes.length === 0) return null;
    const now = nowHHmm();
    const today = sendTimes.find((t) => t > now);
    return today ? `${today} hôm nay` : `${sendTimes[0]} ngày mai`;
  }, [isEnabled, sendTimes]);

  // Lọc sản phẩm
  const baseProducts = productView === 'low-stock' ? lowStockProducts : allProducts;
  const categories = useMemo(
    () => Array.from(new Set(baseProducts.map((p) => p.Category).filter(Boolean))).sort((a, b) => a.localeCompare(b, 'vi')),
    [baseProducts]
  );
  const displayProducts = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return baseProducts.filter(
      (p) =>
        (categoryFilter === 'all' || p.Category === categoryFilter) &&
        (!q || p.Name.toLowerCase().includes(q) || (p.Code || '').toLowerCase().includes(q))
    );
  }, [baseProducts, searchTerm, categoryFilter]);

  const selectedSet = useMemo(() => new Set(selectedProductIds), [selectedProductIds]);
  // Mặt hàng thực sự vào tin nhắn = hàng chạm min đang bật "Báo Zalo" (Products.IsAlertEnabled)
  const alertProducts = useMemo(() => lowStockProducts.filter((p) => selectedSet.has(p.Id)), [lowStockProducts, selectedSet]);
  const displayOnCount = displayProducts.filter((p) => selectedSet.has(p.Id)).length;

  const channelReady =
    method === 'bot' ? !!(botToken.trim() && chatId.trim()) : method === 'oa' ? !!(oaAccessToken.trim() && oaUserId.trim()) : !!webhookUrl.trim();

  if (loading) {
    return (
      <div className={`${pageCls} items-center justify-center text-xs`}>
        <Spinner label="Đang tải cấu hình thông báo Zalo..." />
      </div>
    );
  }

  return (
    <div className={pageCls}>
      {/* Toolbar */}
      <div className={toolbarCls}>
        <div className="flex flex-wrap items-center gap-2">
          <button onClick={handleSave} disabled={saving} className={btnPrimary}>
            {saving ? <span className="w-3.5 h-3.5 border-2 border-white/30 border-t-white rounded-full animate-spin" /> : <Icon name="save" />}
            Lưu cấu hình
          </button>
          {dirty && <span className="text-[11px] text-[#a35f2c]">Có thay đổi chưa lưu</span>}
          <Divider />
          <button onClick={handleSendNow} disabled={sendingNow || saving} className={btnSecondary} title="Quét kho và gửi ngay qua Zalo">
            {sendingNow ? <span className="w-3.5 h-3.5 border-2 border-slate-300 border-t-[#c8773a] rounded-full animate-spin" /> : <Icon name="send" />}
            Gửi ngay
          </button>
          <button onClick={handleTestConnection} disabled={testing || saving} className={btnSecondary} title="Gửi 1 tin thử để kiểm tra kết nối">
            {testing ? <span className="w-3.5 h-3.5 border-2 border-slate-300 border-t-[#c8773a] rounded-full animate-spin" /> : <Icon name="check" />}
            Kiểm tra kết nối
          </button>
          <button onClick={() => setShowPreview(true)} className={btnSecondary}>
            <Icon name="eye" />
            Xem tin mẫu
          </button>
          <button onClick={loadConfig} title="Nạp lại" className={btnIcon}>
            <Icon name="refresh" />
          </button>
        </div>
      </div>

      {/* KPI */}
      <KpiGrid>
        <div className="bg-white px-4 py-2.5 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-[11px] text-slate-500">Gửi tự động</p>
            <p className={`text-lg font-semibold leading-tight ${isEnabled ? 'text-slate-900' : 'text-slate-400'}`}>
              {isEnabled ? `${sendTimes.length} lần/ngày` : 'Đang tắt'}
            </p>
            <p className="text-[10px] text-slate-400 truncate">{nextSend ? `Lần tới: ${nextSend}` : 'Bật để gửi theo lịch'}</p>
          </div>
          <Switch checked={isEnabled} onChange={edit(setIsEnabled)} title="Bật/tắt gửi tự động theo lịch" />
        </div>
        <Kpi
          label="Mặt hàng sẽ báo"
          value={
            <>
              {alertProducts.length}
              <span className="text-xs font-normal text-slate-500"> / {lowStockProducts.length} chạm min</span>
            </>
          }
          hint="Hàng chạm min đang bật cảnh báo"
          tone={alertProducts.length > 0 ? 'text-[#c8773a]' : 'text-slate-400'}
          onClick={() => {
            setMainTab('products');
            setProductView('low-stock');
          }}
        />
        <Kpi
          label="Kênh gửi"
          value={<span className="text-sm">{METHOD_LABELS[method].label}</span>}
          hint={channelReady ? 'Đã đủ thông tin kết nối' : 'Chưa đủ thông tin kết nối'}
          tone={channelReady ? 'text-slate-900' : 'text-rose-700'}
          onClick={() => setMainTab('config')}
        />
        <Kpi
          label="Lần gửi gần nhất"
          value={
            <span className="text-sm">
              {lastSentAt
                ? `${new Date(lastSentAt).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })} ${new Date(lastSentAt).toLocaleDateString('vi-VN')}`
                : 'Chưa gửi'}
            </span>
          }
          hint={<span title={lastStatus}>{lastStatus || '—'}</span>}
          tone={lastStatus.startsWith('Lỗi') || lastStatus.startsWith('Thất bại') ? 'text-rose-700' : 'text-slate-900'}
        />
      </KpiGrid>

      {/* Tab */}
      <div className="bg-white border-b border-slate-200 px-4 flex items-center gap-5 text-xs">
        <TabButton active={mainTab === 'products'} onClick={() => setMainTab('products')}>
          Sản phẩm theo dõi
          <span className="ml-1.5 text-slate-400 normal-case">{selectedProductIds.length}</span>
        </TabButton>
        <TabButton active={mainTab === 'config'} onClick={() => setMainTab('config')}>
          Lịch gửi & kênh gửi
          {!channelReady && <span className="ml-1.5 inline-block w-1.5 h-1.5 rounded-full bg-rose-500 align-middle" />}
        </TabButton>
      </div>

      {mainTab === 'products' ? (
        <>
          {/* Bộ lọc sản phẩm */}
          <div className="px-4 py-2 bg-white border-b border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex flex-wrap items-center gap-2">
              <button onClick={() => setMany(displayProducts.map((p) => p.Id), true)} className={btnSecondary} title="Bật cảnh báo cho các dòng đang hiển thị">
                Bật {displayProducts.length} dòng
              </button>
              <button onClick={() => setMany(displayProducts.map((p) => p.Id), false)} className={btnSecondary} title="Tắt cảnh báo cho các dòng đang hiển thị">
                Tắt {displayProducts.length} dòng
              </button>
              <button onClick={() => setMany(lowStockProducts.map((p) => p.Id), true)} className={btnSecondary}>
                Bật hàng chạm min ({lowStockProducts.length})
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select value={productView} onChange={(e) => setProductView(e.target.value as 'low-stock' | 'all')} className={inputCls}>
                <option value="low-stock">Đang chạm min ({lowStockProducts.length})</option>
                <option value="all">Tất cả hàng ({allProducts.length})</option>
              </select>
              <select value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)} className={inputCls}>
                <option value="all">Tất cả danh mục</option>
                {categories.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
              <SearchInput value={searchTerm} onChange={setSearchTerm} placeholder="Tìm tên hoặc mã..." className="w-48" />
            </div>
          </div>

          <div className="flex-1 overflow-y-auto custom-scrollbar bg-white">
            <table className="w-full text-left text-xs border-collapse">
              <thead className={theadCls}>
                <tr>
                  <th className={`${thCls} w-20 text-center`}>Báo Zalo</th>
                  <th className={`${thCls} w-10 text-center`}>#</th>
                  <th className={`${thCls} w-24`}>Mã SP</th>
                  <th className={thCls}>Tên hàng</th>
                  <th className={`${thCls} w-14 text-center`}>ĐVT</th>
                  <th className={`${thCls} w-24 text-right`}>Tồn</th>
                  <th className={`${thCls} w-24 text-right`}>Tối thiểu</th>
                  <th className={`${thCls} w-24 text-right`}>Thiếu</th>
                  <th className={`${thCls} w-28 text-center`}>Tình trạng</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {displayProducts.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="p-8 text-center text-slate-400">
                      {productView === 'low-stock' ? 'Không có mặt hàng nào chạm mức tồn tối thiểu.' : 'Không tìm thấy mặt hàng phù hợp.'}
                    </td>
                  </tr>
                ) : (
                  displayProducts.map((p, idx) => {
                    const on = selectedSet.has(p.Id);
                    const isZero = p.StockQty <= 0;
                    const isLow = p.MinStock > 0 && p.StockQty <= p.MinStock;
                    return (
                      <tr key={p.Id} className="hover:bg-slate-50">
                        <td className="px-3 py-1.5 text-center">
                          <Switch checked={on} onChange={() => toggleProduct(p)} title={on ? 'Đang bật — bấm để tắt' : 'Đang tắt — bấm để bật'} />
                        </td>
                        <td className="px-3 py-1.5 text-center text-slate-400">{idx + 1}</td>
                        <td className="px-3 py-1.5 font-mono text-slate-500">{p.Code || '—'}</td>
                        <td className="px-3 py-1.5">
                          <div className={`font-medium ${on ? 'text-slate-800' : 'text-slate-400'}`}>{p.Name}</div>
                          {p.Category && <div className="text-[11px] text-slate-400">{p.Category}</div>}
                        </td>
                        <td className="px-3 py-1.5 text-center text-slate-600">{p.Unit}</td>
                        <td className={`px-3 py-1.5 text-right font-mono font-semibold ${isZero ? 'text-rose-700' : isLow ? 'text-[#c8773a]' : 'text-slate-900'}`}>
                          {fmtQty(p.StockQty)}
                        </td>
                        <td className="px-3 py-1.5 text-right font-mono text-slate-500">{p.MinStock ? fmtQty(p.MinStock) : <span className="text-slate-300">—</span>}</td>
                        <td className="px-3 py-1.5 text-right font-mono text-[#c8773a]">{p.DeficitQty > 0 ? fmtQty(p.DeficitQty) : <span className="text-slate-300">—</span>}</td>
                        <td className="px-3 py-1.5 text-center">
                          {isZero ? <Badge tone="red">Hết hàng</Badge> : isLow ? <Badge tone="amber">Chạm min</Badge> : <Badge tone="neutral">Đủ hàng</Badge>}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
              {displayProducts.length > 0 && (
                <tfoot className="sticky bottom-0 bg-slate-50 border-t border-slate-200">
                  <tr>
                    <td colSpan={9} className="px-3 py-2 text-[11px] text-slate-500">
                      Đang bật {displayOnCount}/{displayProducts.length} dòng hiển thị · bấm công tắc là lưu ngay, không cần bấm Lưu cấu hình ·
                      cùng công tắc &quot;Báo Zalo&quot; ở Kho hàng &amp; Giá vốn
                    </td>
                  </tr>
                </tfoot>
              )}
            </table>
          </div>
        </>
      ) : (
        <div className="flex-1 overflow-y-auto custom-scrollbar">
          <div className="max-w-6xl mx-auto p-4 grid grid-cols-1 lg:grid-cols-12 gap-4">
            <div className="lg:col-span-7 space-y-4">
              {/* Lịch gửi */}
              <Section title="Lịch gửi trong ngày" hint="Giờ Việt Nam. Hệ thống quét kho và gửi tin vào từng mốc giờ dưới đây.">
                <div className="flex flex-wrap gap-1.5">
                  {sendTimes.length === 0 && <span className="text-xs text-rose-700">Chưa có giờ gửi nào</span>}
                  {sendTimes.map((t) => (
                    <span key={t} className="inline-flex items-center gap-1 h-7 pl-2.5 pr-1 rounded-md border border-[#e8c9a8] bg-[#fdf6ec] text-xs font-mono font-semibold text-slate-800">
                      {t}
                      <button onClick={() => removeTime(t)} title={`Bỏ ${t}`} className="p-0.5 rounded text-slate-400 hover:text-rose-700 hover:bg-white">
                        <Icon name="x" size={12} />
                      </button>
                    </span>
                  ))}
                </div>

                <div className="flex flex-wrap items-center gap-2 mt-3">
                  <input type="time" value={newTime} onChange={(e) => setNewTime(e.target.value)} className={`${inputCls} w-28 font-mono`} />
                  <button onClick={() => addTime(newTime)} disabled={sendTimes.length >= MAX_SEND_TIMES} className={btnSecondary}>
                    <Icon name="plus" />
                    Thêm giờ
                  </button>
                  <span className="text-[11px] text-slate-400">Gợi ý:</span>
                  {PRESET_TIMES.filter((t) => !sendTimes.includes(t)).map((t) => (
                    <button
                      key={t}
                      onClick={() => addTime(t)}
                      className="h-7 px-2 rounded-md border border-dashed border-slate-300 text-[11px] font-mono text-slate-500 hover:border-[#c8773a] hover:text-[#c8773a]"
                    >
                      + {t}
                    </button>
                  ))}
                </div>
                <p className="text-[11px] text-slate-400 mt-2">
                  Tối đa {MAX_SEND_TIMES} lần/ngày. Mỗi mốc chỉ gửi 1 lần; nếu server tắt đúng giờ gửi thì bỏ qua mốc đó sau 30 phút.
                  {nextSend && <span className="text-slate-600"> Lần gửi tới: {nextSend}.</span>}
                </p>
              </Section>

              {/* Kênh gửi */}
              <Section title="Kênh gửi">
                <div className="grid grid-cols-3 gap-2">
                  {(Object.keys(METHOD_LABELS) as Method[]).map((m) => (
                    <button
                      key={m}
                      onClick={() => edit(setMethod)(m)}
                      className={`px-3 py-2 rounded-md border text-left transition-colors ${
                        method === m ? 'border-[#c8773a] bg-[#fdf6ec]' : 'border-slate-200 hover:bg-slate-50'
                      }`}
                    >
                      <div className="text-xs font-semibold text-slate-800">{METHOD_LABELS[m].label}</div>
                      <div className="text-[10px] text-slate-500">{METHOD_LABELS[m].hint}</div>
                    </button>
                  ))}
                </div>

                <div className="mt-3 space-y-3">
                  {method === 'bot' && (
                    <>
                      <p className="text-[11px] text-slate-500">
                        Dán Bot Token → nhắn 1 tin bất kỳ (vd &quot;hi&quot;) cho Bot trên Zalo → bấm <b>Tự tìm Chat ID</b>.
                      </p>
                      <div>
                        <label className={labelCls}>
                          Bot Token <span className="text-rose-600">*</span>
                        </label>
                        <div className="flex gap-2">
                          <input
                            type={showToken ? 'text' : 'password'}
                            value={botToken}
                            onChange={(e) => edit(setBotToken)(e.target.value)}
                            placeholder="VD: 2466435176472872598:eqSUAYzNQ..."
                            className={`${fieldCls} font-mono`}
                          />
                          <button type="button" onClick={() => setShowToken(!showToken)} className={btnIcon} title={showToken ? 'Ẩn' : 'Hiện'}>
                            <Icon name="eye" />
                          </button>
                        </div>
                      </div>
                      <div>
                        <label className={labelCls}>
                          Chat ID / Group ID nhận tin <span className="text-rose-600">*</span>
                        </label>
                        <div className="flex gap-2">
                          <input
                            type="text"
                            value={chatId}
                            onChange={(e) => edit(setChatId)(e.target.value)}
                            placeholder="VD: zgr-936d0ee3ac8c45d21c9d"
                            className={`${fieldCls} font-mono`}
                          />
                          <button onClick={handleAutoDetectChatId} disabled={detectingChatId || !botToken.trim()} className={`${btnSecondary} whitespace-nowrap`}>
                            {detectingChatId ? 'Đang tìm...' : 'Tự tìm Chat ID'}
                          </button>
                        </div>
                      </div>
                    </>
                  )}

                  {method === 'oa' && (
                    <>
                      <div>
                        <label className={labelCls}>
                          OA Access Token <span className="text-rose-600">*</span>
                        </label>
                        <textarea
                          rows={3}
                          value={oaAccessToken}
                          onChange={(e) => edit(setOaAccessToken)(e.target.value)}
                          placeholder="Dán Access Token của Zalo Official Account..."
                          className="w-full bg-white border border-slate-300 rounded-md px-2.5 py-1.5 text-xs font-mono text-slate-800 focus:outline-none focus:border-[#c8773a]"
                        />
                      </div>
                      <div>
                        <label className={labelCls}>
                          User ID người nhận <span className="text-rose-600">*</span>
                        </label>
                        <input type="text" value={oaUserId} onChange={(e) => edit(setOaUserId)(e.target.value)} placeholder="VD: 5546879812345678" className={`${fieldCls} font-mono`} />
                      </div>
                    </>
                  )}

                  {method === 'webhook' && (
                    <div>
                      <label className={labelCls}>
                        Webhook URL <span className="text-rose-600">*</span>
                      </label>
                      <input
                        type="url"
                        value={webhookUrl}
                        onChange={(e) => edit(setWebhookUrl)(e.target.value)}
                        placeholder="https://your-webhook-service.com/api/zalo"
                        className={`${fieldCls} font-mono`}
                      />
                    </div>
                  )}
                </div>
              </Section>

              {/* Điều kiện quét */}
              <Section title="Điều kiện quét kho">
                <div className="space-y-2">
                  <label className="flex items-center gap-2 cursor-pointer text-xs text-slate-700">
                    <input type="checkbox" checked={minStockOnly} onChange={(e) => edit(setMinStockOnly)(e.target.checked)} className="accent-[#c8773a]" />
                    Chỉ quét hàng đã đặt tồn tối thiểu (&gt; 0)
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer text-xs text-slate-700">
                    <input type="checkbox" checked={includeZeroMinStock} onChange={(e) => edit(setIncludeZeroMinStock)(e.target.checked)} className="accent-[#c8773a]" />
                    Gồm cả hàng chưa đặt tồn tối thiểu nhưng đã hết (tồn = 0)
                  </label>
                </div>
              </Section>
            </div>

            <div className="lg:col-span-5">
              <Section title="Xem trước tin nhắn" hint={`Gửi lúc ${sendTimes.join(', ') || '—'}`}>
                <MessagePreview items={alertProducts} limit={6} time={nextSend?.slice(0, 5) || sendTimes[0]} />
              </Section>
            </div>
          </div>
        </div>
      )}

      {showPreview && (
        <Modal title="Tin nhắn mẫu gửi qua Zalo" subtitle={`${alertProducts.length} mặt hàng · gửi lúc ${sendTimes.join(', ')}`} onClose={() => setShowPreview(false)} width="max-w-md">
          <div className="p-4">
            <MessagePreview items={alertProducts} limit={10} time={nextSend?.slice(0, 5) || sendTimes[0]} />
          </div>
        </Modal>
      )}
    </div>
  );
}

function Switch({ checked, onChange, title }: { checked: boolean; onChange: (v: boolean) => void; title?: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      title={title}
      onClick={() => onChange(!checked)}
      className={`relative inline-block w-8 h-[18px] shrink-0 rounded-full transition-colors ${checked ? 'bg-[#c8773a]' : 'bg-slate-300'}`}
    >
      <span className={`absolute top-0.5 left-0.5 w-3.5 h-3.5 rounded-full bg-white transition-transform ${checked ? 'translate-x-3.5' : ''}`} />
    </button>
  );
}

function TabButton({ active, onClick, children }: { active: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`py-2.5 border-b-2 -mb-px text-[11px] uppercase tracking-wide transition-colors ${
        active ? 'border-[#c8773a] text-slate-900 font-semibold' : 'border-transparent text-slate-500 hover:text-slate-700'
      }`}
    >
      {children}
    </button>
  );
}

function Section({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section className="bg-white border border-slate-200 rounded-lg">
      <div className="px-4 py-2.5 border-b border-slate-100">
        <h3 className="text-xs font-semibold text-slate-900">{title}</h3>
        {hint && <p className="text-[11px] text-slate-500">{hint}</p>}
      </div>
      <div className="p-4">{children}</div>
    </section>
  );
}

// Mô phỏng nội dung tin — nội dung thật do formatZaloLowStockMessages (server) tạo
function MessagePreview({ items, limit, time }: { items: LowStockProductItem[]; limit: number; time?: string }) {
  return (
    <div className="rounded-md bg-slate-50 border border-slate-200 p-3 text-[11px] leading-relaxed text-slate-700">
      <div className="text-[10px] text-slate-400 text-center mb-2">Hôm nay {time || ''}</div>
      <div className="bg-white border border-slate-200 rounded-md p-3">
        <div className="font-semibold text-slate-900 border-b border-slate-100 pb-1.5 mb-1.5">
          [CHUM CHUM BAKERY] {items.length > 0 ? 'CẢNH BÁO TỒN KHO TỐI THIỂU' : 'BÁO CÁO TỒN KHO'}
        </div>
        {items.length === 0 ? (
          <p className="text-slate-500">Không có mặt hàng nào cần báo — hệ thống sẽ KHÔNG gửi tin.</p>
        ) : (
          <>
            <p className="text-slate-500 mb-1.5">Phát hiện {items.length} mặt hàng chạm hoặc dưới mức an toàn:</p>
            <ol className="space-y-1">
              {items.slice(0, limit).map((p, i) => (
                <li key={p.Id}>
                  <span className="font-medium text-slate-800">
                    {i + 1}. {p.Name}
                  </span>
                  <div className="text-[10px] text-slate-500">
                    Tồn {fmtQty(p.StockQty)} / tối thiểu {fmtQty(p.MinStock)} {p.Unit}
                    {p.DeficitQty > 0 && <span className="text-[#c8773a]"> · thiếu {fmtQty(p.DeficitQty)}</span>}
                  </div>
                </li>
              ))}
            </ol>
            {items.length > limit && <p className="text-[10px] text-slate-400 mt-1.5">... và {items.length - limit} mặt hàng khác</p>}
          </>
        )}
        <p className="mt-2 pt-1.5 border-t border-slate-100 text-[10px] text-slate-500">Xem chi tiết: kho.chumchumbakery.com</p>
      </div>
    </div>
  );
}
