'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { useApp } from '@/contexts/AppContext';
import { Badge, Icon, btnSecondary, fieldCls, labelCls, thCls, theadCls } from '@/components/shared/ui';
import { ceilMoney } from '@/lib/utils';

/**
 * Tự xác nhận chuyển khoản bằng SMS biến động số dư: iPhone nhận SMS ngân hàng (OCB) → Phím tắt POST lên máy chủ.
 * Server: lib/payments/bankSms.ts, API /api/pos/bank-sms (khoá + nhật ký), /api/payments/bank-sms (iPhone gửi về).
 */

interface LogRow {
  id: number;
  receivedAt: string;
  sender: string;
  text: string;
  amount: number | null;
  matchType: 'web' | 'pos' | null;
  code: string | null;
  status: string;
  message: string;
}

const STATUS: Record<string, { label: string; tone: 'green' | 'red' | 'amber' | 'neutral' | 'blue' }> = {
  paid: { label: 'Đã xác nhận', tone: 'green' },
  partial: { label: 'Chuyển thiếu', tone: 'amber' },
  underpaid: { label: 'Chuyển thiếu', tone: 'amber' },
  already_paid: { label: 'Đơn đã trả', tone: 'amber' },
  cancelled_order: { label: 'Đơn đã huỷ', tone: 'red' },
  not_found: { label: 'Không thấy đơn', tone: 'red' },
  no_code: { label: 'Không có mã đơn', tone: 'neutral' },
  no_amount: { label: 'Không đọc được', tone: 'red' },
  debit: { label: 'Tiền ra', tone: 'neutral' },
  untrusted_sender: { label: 'Sai người gửi', tone: 'red' },
  error: { label: 'Lỗi', tone: 'red' },
  processing: { label: 'Đang xử lý', tone: 'blue' },
};

const fmtTime = (iso: string) =>
  new Date(iso).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' });

export default function BankSmsSettings() {
  const { toast } = useApp();
  const [key, setKey] = useState('');
  const [log, setLog] = useState<LogRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [origin, setOrigin] = useState('');
  const [copied, setCopied] = useState(false);
  const [sample, setSample] = useState('');
  const [testResult, setTestResult] = useState<{ status: string; message: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [openRow, setOpenRow] = useState<number | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/pos/bank-sms', { cache: 'no-store' });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || 'Không tải được');
      setKey(d.key);
      setLog(d.log || []);
      setError('');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    setOrigin(window.location.origin);
    load();
  }, [load]);

  const url = key ? `${origin}/api/payments/bank-sms?key=${key}` : '';

  const copyUrl = () => {
    navigator.clipboard?.writeText(url).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  };

  const rotate = async () => {
    if (!window.confirm('Đổi khoá? Phím tắt trên iPhone đang dùng link cũ sẽ ngừng hoạt động cho tới khi dán link mới.')) return;
    setBusy(true);
    try {
      const res = await fetch('/api/pos/bank-sms', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'rotate' }) });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || 'Lỗi đổi khoá');
      setKey(d.key);
      toast('Đã đổi khoá — nhớ cập nhật link trong Phím tắt iPhone', 'success');
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  const test = async () => {
    if (!sample.trim()) return;
    setBusy(true);
    try {
      const res = await fetch('/api/pos/bank-sms', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'test', text: sample }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || 'Lỗi');
      setTestResult({ status: d.status, message: d.message });
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="bg-white rounded-lg border border-slate-200">
      <div className="px-4 py-2.5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-xs font-semibold text-slate-700 flex items-center gap-2">
            <Icon name="phone" />
            Tự xác nhận bằng SMS ngân hàng (iPhone)
          </h3>
          <p className="text-[11px] text-slate-500 mt-0.5">
            iPhone nhận SMS biến động số dư → Phím tắt gửi nội dung tin về máy chủ → đơn web (mã DHO…) và đơn POS (mã ORD…) có trong nội dung tự chuyển sang đã thanh toán.
          </p>
        </div>
        <button type="button" onClick={load} disabled={loading} className={btnSecondary}>
          <Icon name="refresh" />
          Tải lại
        </button>
      </div>

      <div className="p-4 space-y-5">
        {error ? (
          <p className="text-xs text-red-600">{error}</p>
        ) : (
          <div>
            <label className={labelCls}>Link nhận SMS (bí mật — chỉ dán vào Phím tắt trên iPhone của tiệm)</label>
            <div className="flex items-center gap-2">
              <input type="text" readOnly value={loading && !key ? 'Đang tải...' : url} className={`${fieldCls} font-mono bg-slate-50 select-all`} />
              <button type="button" onClick={copyUrl} disabled={!url} className={`${btnSecondary} whitespace-nowrap`}>
                <Icon name={copied ? 'check' : 'copy'} />
                {copied ? 'Đã chép' : 'Sao chép'}
              </button>
              <button type="button" onClick={rotate} disabled={busy || !key} className={`${btnSecondary} whitespace-nowrap`}>
                Đổi khoá
              </button>
            </div>
            <p className="text-[11px] text-slate-400 mt-1">Ai có link này đều có thể báo &quot;đã nhận tiền&quot; — lộ link thì bấm Đổi khoá.</p>
          </div>
        )}

        <div className="grid lg:grid-cols-2 gap-4">
          <div className="text-xs text-slate-600 space-y-1.5">
            <p className="font-semibold text-slate-700">Cài trên iPhone (app Phím tắt / Shortcuts)</p>
            <ol className="list-decimal pl-4 space-y-1">
              <li>
                Mở <b>Phím tắt</b> → tab <b>Tự động hoá</b> → <b>+</b> → chọn <b>Tin nhắn</b>.
              </li>
              <li>
                <b>Người gửi</b>: chọn liên hệ / tên <b>OCB</b> (hoặc dùng <b>Tin nhắn chứa</b> một chữ luôn có trong tin biến động của OCB). Chọn <b>Chạy ngay</b>, tắt{' '}
                <b>Thông báo khi chạy</b> → Tiếp.
              </li>
              <li>
                Tạo phím tắt mới, thêm tác vụ <b>Lấy nội dung URL</b> (Get Contents of URL): dán link ở trên.
              </li>
              <li>
                Bấm mũi tên mở rộng: <b>Phương thức</b> = POST, <b>Phần thân yêu cầu</b> = JSON, thêm trường văn bản <code>text</code> = biến <b>Đầu vào phím tắt</b> → chọn{' '}
                <b>Nội dung</b>; thêm trường văn bản <code>sender</code> = biến <b>Đầu vào phím tắt</b> → chọn <b>Người gửi</b> (BẮT BUỘC — server chỉ xác nhận đơn khi người gửi là <b>OCB</b>, chặn tin nhắn giả).
              </li>
              <li>Xong. Chuyển thử 1 khoản ≥ 50.000đ vào tài khoản rồi xem Nhật ký bên dưới.</li>
            </ol>
            <p className="text-[11px] text-slate-500 pt-1">
              Lưu ý: OCB không gửi SMS cho giao dịch dưới 50.000đ → các đơn này nhân viên xác nhận tay. iPhone cần bật nguồn, có mạng và đã mở khoá ít nhất 1 lần sau khi khởi động lại.
            </p>
          </div>

          <div>
            <label className={labelCls}>Thử đọc 1 tin SMS (dán nguyên văn — chỉ phân tích, không xác nhận đơn)</label>
            <textarea
              className={`${fieldCls} h-24 py-2 font-mono text-xs`}
              value={sample}
              onChange={(e) => setSample(e.target.value)}
              placeholder="Vd: TK 0123xxx +250,000VND luc 10:15 05/12/26. SD: ... ND: DHO261205001"
            />
            <div className="mt-2 flex items-center gap-2">
              <button type="button" onClick={test} disabled={busy || !sample.trim()} className={btnSecondary}>
                Thử đọc
              </button>
              {testResult && <span className={`text-xs ${testResult.status === 'test' ? 'text-green-700' : 'text-red-600'}`}>{testResult.message}</span>}
            </div>
          </div>
        </div>

        <div>
          <p className="text-xs font-semibold text-slate-700 mb-2">Nhật ký SMS nhận được (50 tin gần nhất)</p>
          <div className="overflow-x-auto border border-slate-200 rounded-md">
            <table className="w-full text-xs">
              <thead className={theadCls}>
                <tr className="text-left">
                  <th className={thCls}>Thời gian</th>
                  <th className={`${thCls} text-right`}>Số tiền</th>
                  <th className={thCls}>Mã đơn</th>
                  <th className={thCls}>Kết quả</th>
                  <th className={thCls}>Chi tiết</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {log.length === 0 && (
                  <tr>
                    <td colSpan={5} className="px-3 py-6 text-center text-slate-400">
                      {loading ? 'Đang tải...' : 'Chưa nhận được tin nào'}
                    </td>
                  </tr>
                )}
                {log.map((r) => {
                  const st = STATUS[r.status] || { label: r.status, tone: 'neutral' as const };
                  return (
                    <React.Fragment key={r.id}>
                      <tr className="align-top cursor-pointer hover:bg-slate-50" onClick={() => setOpenRow(openRow === r.id ? null : r.id)}>
                        <td className="px-3 py-2 whitespace-nowrap tabular-nums">{fmtTime(r.receivedAt)}</td>
                        <td className="px-3 py-2 text-right tabular-nums whitespace-nowrap">{r.amount != null ? ceilMoney(r.amount).toLocaleString('vi-VN') : '—'}</td>
                        <td className="px-3 py-2 whitespace-nowrap font-mono">
                          {r.code || '—'}
                          {r.matchType && <span className="ml-1 text-slate-400">({r.matchType === 'web' ? 'web' : 'POS'})</span>}
                        </td>
                        <td className="px-3 py-2 whitespace-nowrap">
                          <Badge tone={st.tone}>{st.label}</Badge>
                        </td>
                        <td className="px-3 py-2 text-slate-600">{r.message}</td>
                      </tr>
                      {openRow === r.id && (
                        <tr>
                          <td colSpan={5} className="px-3 py-2 bg-slate-50 font-mono text-[11px] text-slate-600 whitespace-pre-wrap break-all">
                            {r.sender ? `[${r.sender}] ` : ''}
                            {r.text}
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </section>
  );
}
