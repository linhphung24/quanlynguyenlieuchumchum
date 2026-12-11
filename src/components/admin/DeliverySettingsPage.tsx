'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { useApp } from '@/contexts/AppContext';
import { useChatApi } from '@/components/chat/chatClient';
import { Badge, Icon, Spinner, btnPrimary, btnSecondary, fieldCls, labelCls, pageCls, textareaCls, toolbarCls } from '@/components/shared/ui';

interface Settings {
  pickupName: string;
  pickupPhone: string;
  pickupAddress: string;
  pickupLat: number | null;
  pickupLng: number | null;
  driverNote: string;
  ahamoveEnabled: boolean;
  ahamoveEnv: 'staging' | 'production';
  ahamoveApiKey: string;
  ahamoveMobile: string;
  ahamoveService: string;
  ahamovePayment: 'CASH_BY_RECIPIENT' | 'CASH' | 'BALANCE';
  lalamoveEnabled: boolean;
  lalamoveEnv: 'sandbox' | 'production';
  lalamoveApiKey: string;
  lalamoveSecret: string;
  lalamoveService: string;
  goongKey: string;
}

interface Hooks {
  ahamove: string;
  lalamove: string;
}

/** Quản trị → Vận chuyển (gọi ship): điểm lấy hàng, Ahamove, Lalamove, tra toạ độ, webhook. */
export default function DeliverySettingsPage() {
  const api = useChatApi();
  const { toast, hasPermission, user } = useApp();
  const canEdit = user?.Role === 'admin' || hasPermission('Menu_OnlineShop', 'edit');
  const [s, setS] = useState<Settings | null>(null);
  const [hooks, setHooks] = useState<Hooks | null>(null);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [coords, setCoords] = useState('');
  const [test, setTest] = useState<{ ahamove?: string; lalamove?: string }>({});
  const [lalaServices, setLalaServices] = useState<{ key: string; description: string; city: string }[]>([]);
  const [ahaServices, setAhaServices] = useState<{ id: string; name: string }[]>([]);

  const load = useCallback(async () => {
    try {
      const r = await api<{ settings: Settings; webhooks: Hooks }>('/api/delivery/settings');
      setS(r.settings);
      setHooks(r.webhooks);
      setCoords(r.settings.pickupLat != null ? `${r.settings.pickupLat}, ${r.settings.pickupLng}` : '');
      setDirty(false);
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  }, [api, toast]);

  useEffect(() => {
    load();
  }, [load]);

  const upd = <K extends keyof Settings>(k: K, v: Settings[K]) => {
    setS((x) => (x ? { ...x, [k]: v } : x));
    setDirty(true);
  };

  const save = async () => {
    if (!s) return;
    setBusy('save');
    try {
      const r = await api<{ settings: Settings; webhooks: Hooks }>('/api/delivery/settings', { method: 'PUT', body: s });
      setS(r.settings);
      setHooks(r.webhooks);
      setDirty(false);
      toast('Đã lưu cấu hình vận chuyển', 'success');
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(null);
    }
  };

  const post = async <T,>(body: Record<string, unknown>, key: string) => {
    setBusy(key);
    try {
      return await api<T>('/api/delivery/settings', { method: 'POST', body });
    } finally {
      setBusy(null);
    }
  };

  const findPickup = async () => {
    if (!s) return;
    try {
      const r = await post<{ lat: number; lng: number; label: string | null }>({ action: 'geocode', address: s.pickupAddress, coords }, 'geo');
      upd('pickupLat', r.lat);
      upd('pickupLng', r.lng);
      setCoords(`${r.lat}, ${r.lng}`);
      toast(r.label ? `Tìm thấy: ${r.label}` : 'Đã lấy toạ độ', 'success');
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };

  const runTest = async (provider: 'ahamove' | 'lalamove') => {
    if (dirty) return toast('Bấm Lưu trước khi kiểm tra kết nối', 'error');
    try {
      const r = await post<any>({ action: 'test', provider }, 'test-' + provider);
      if (provider === 'ahamove') {
        setAhaServices(r.services || []);
        setTest((x) => ({ ...x, ahamove: `Kết nối được · ${r.services?.length || 0} dịch vụ quanh điểm lấy hàng` }));
      } else {
        const list = (r.cities || []).flatMap((c: any) => (c.services || []).map((x: any) => ({ ...x, city: c.name })));
        setLalaServices(list);
        setTest((x) => ({ ...x, lalamove: `Kết nối được · ${r.cities?.length || 0} thành phố` }));
      }
    } catch (e) {
      setTest((x) => ({ ...x, [provider]: 'Lỗi: ' + (e as Error).message }));
    }
  };

  const registerLala = async () => {
    try {
      await post({ action: 'lalamove_webhook' }, 'hook');
      toast('Đã đăng ký webhook với Lalamove', 'success');
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };

  const rotate = async () => {
    if (!window.confirm('Đổi khoá webhook? Phải khai lại URL mới ở Ahamove và bấm đăng ký lại với Lalamove.')) return;
    try {
      const r = await post<{ webhooks: Hooks }>({ action: 'rotate_key' }, 'rotate');
      setHooks(r.webhooks);
      toast('Đã đổi khoá webhook', 'success');
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  };

  const copy = (v: string) => {
    navigator.clipboard?.writeText(v).then(() => toast('Đã chép', 'success'));
  };

  if (!s) {
    return (
      <div className={pageCls}>
        <div className="flex-1 flex items-center justify-center">
          <Spinner />
        </div>
      </div>
    );
  }

  const pickupOk = !!s.pickupAddress && s.pickupLat != null && !!s.pickupPhone;

  return (
    <div className={pageCls}>
      <div className={toolbarCls}>
        <div className="flex items-center gap-2 text-xs text-slate-600">
          {dirty ? <Badge tone="amber">Có thay đổi chưa lưu</Badge> : <span>Nhân viên bấm "Gọi ship" ở đơn đi ship (Công việc bếp / Đơn đặt hàng web)</span>}
        </div>
        {canEdit && (
          <button className={btnPrimary} disabled={!dirty || busy === 'save'} onClick={save}>
            {busy === 'save' ? <Spinner /> : <Icon name="check" />} Lưu
          </button>
        )}
      </div>

      <div className="flex-1 overflow-y-auto custom-scrollbar p-4">
        <div className="max-w-4xl mx-auto space-y-4 text-xs">
          <Card title="Điểm lấy hàng (tiệm)" right={pickupOk ? <Badge tone="green">Đủ thông tin</Badge> : <Badge tone="amber">Thiếu</Badge>}>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Tên người gửi">
                <input className={fieldCls} value={s.pickupName} onChange={(e) => upd('pickupName', e.target.value)} disabled={!canEdit} />
              </Field>
              <Field label="SĐT tiệm (tài xế gọi) *">
                <input className={fieldCls} value={s.pickupPhone} onChange={(e) => upd('pickupPhone', e.target.value)} disabled={!canEdit} />
              </Field>
            </div>
            <Field label="Địa chỉ lấy hàng * (số nhà, đường, phường, quận, thành phố)">
              <input className={fieldCls} value={s.pickupAddress} onChange={(e) => upd('pickupAddress', e.target.value)} disabled={!canEdit} />
            </Field>
            <div className="flex items-end gap-2">
              <div className="flex-1">
                <Field label="Toạ độ * (dán từ Google Maps: chuột phải vào tiệm → chép số đầu tiên, hoặc dán link)">
                  <input
                    className={fieldCls}
                    value={coords}
                    onChange={(e) => {
                      setCoords(e.target.value);
                      const m = e.target.value.match(/(-?\d{1,2}\.\d+)\s*,\s*(-?\d{1,3}\.\d+)/);
                      if (m) {
                        upd('pickupLat', Number(m[1]));
                        upd('pickupLng', Number(m[2]));
                      }
                    }}
                    placeholder="21.0285, 105.8542"
                    disabled={!canEdit}
                  />
                </Field>
              </div>
              {canEdit && (
                <button className={btnSecondary} disabled={busy === 'geo'} onClick={findPickup}>
                  {busy === 'geo' ? <Spinner /> : <Icon name="search" />} Tìm theo địa chỉ / link
                </button>
              )}
              {s.pickupLat != null && (
                <a className={btnSecondary} href={`https://www.google.com/maps?q=${s.pickupLat},${s.pickupLng}`} target="_blank" rel="noreferrer">
                  Xem bản đồ
                </a>
              )}
            </div>
            <Field label="Ghi chú mặc định cho tài xế">
              <textarea className={textareaCls} rows={2} value={s.driverNote} onChange={(e) => upd('driverNote', e.target.value)} disabled={!canEdit} />
            </Field>
            <Field label="Khoá Goong.io (tra toạ độ địa chỉ khách — chính xác hơn với địa chỉ Việt Nam; trống = dùng OpenStreetMap)">
              <input className={fieldCls} value={s.goongKey} onChange={(e) => upd('goongKey', e.target.value)} disabled={!canEdit} placeholder="Tuỳ chọn" />
            </Field>
          </Card>

          <Card
            title="Ahamove"
            right={
              <label className="flex items-center gap-1.5">
                <input type="checkbox" checked={s.ahamoveEnabled} onChange={(e) => upd('ahamoveEnabled', e.target.checked)} disabled={!canEdit} /> Bật
              </label>
            }
          >
            <p className="text-slate-500">
              Đăng ký key tích hợp tại business.ahamove.com/integration-request → Ahamove gửi API key (thử nghiệm trước, chạy thật xin key production).
            </p>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Môi trường">
                <select className={fieldCls} value={s.ahamoveEnv} onChange={(e) => upd('ahamoveEnv', e.target.value as Settings['ahamoveEnv'])} disabled={!canEdit}>
                  <option value="staging">Thử nghiệm (staging)</option>
                  <option value="production">Chạy thật (production)</option>
                </select>
              </Field>
              <Field label="SĐT tài khoản Ahamove *">
                <input className={fieldCls} value={s.ahamoveMobile} onChange={(e) => upd('ahamoveMobile', e.target.value)} disabled={!canEdit} placeholder="84912345678" />
              </Field>
              <Field label="API key *">
                <input className={fieldCls} value={s.ahamoveApiKey} onChange={(e) => upd('ahamoveApiKey', e.target.value)} disabled={!canEdit} />
              </Field>
              <Field label="Dịch vụ (BIKE = Ahamove tự chọn theo thành phố, hoặc mã đầy đủ HAN-BIKE...)">
                <input className={fieldCls} list="aha-services" value={s.ahamoveService} onChange={(e) => upd('ahamoveService', e.target.value.toUpperCase())} disabled={!canEdit} />
                <datalist id="aha-services">
                  {ahaServices.map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.name}
                    </option>
                  ))}
                </datalist>
              </Field>
              <Field label="Ai trả phí ship">
                <select className={fieldCls} value={s.ahamovePayment} onChange={(e) => upd('ahamovePayment', e.target.value as Settings['ahamovePayment'])} disabled={!canEdit}>
                  <option value="CASH_BY_RECIPIENT">Người nhận trả tiền mặt cho tài xế</option>
                  <option value="CASH">Tiệm trả tiền mặt cho tài xế</option>
                  <option value="BALANCE">Trừ ví Ahamove của tiệm</option>
                </select>
              </Field>
            </div>
            <div className="flex items-center gap-2">
              <button className={btnSecondary} disabled={busy === 'test-ahamove'} onClick={() => runTest('ahamove')}>
                {busy === 'test-ahamove' ? <Spinner /> : <Icon name="refresh" />} Kiểm tra kết nối
              </button>
              {test.ahamove && <span className={test.ahamove.startsWith('Lỗi') ? 'text-rose-600' : 'text-emerald-700'}>{test.ahamove}</span>}
            </div>
            {hooks && (
              <HookRow label="Webhook (gửi cho Ahamove cấu hình, kiểu xác thực bất kỳ — khoá nằm sẵn trong URL)" url={hooks.ahamove} onCopy={copy} />
            )}
          </Card>

          <Card
            title="Lalamove"
            right={
              <label className="flex items-center gap-1.5">
                <input type="checkbox" checked={s.lalamoveEnabled} onChange={(e) => upd('lalamoveEnabled', e.target.checked)} disabled={!canEdit} /> Bật
              </label>
            }
          >
            <p className="text-slate-500">
              Lấy API key + secret ở Lalamove Partner Portal → Developers (sandbox: pk_test / sk_test). Phí ship trừ ví Lalamove của tiệm — API Lalamove chưa cho
              người nhận trả và không thu hộ tiền bánh.
            </p>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Môi trường">
                <select className={fieldCls} value={s.lalamoveEnv} onChange={(e) => upd('lalamoveEnv', e.target.value as Settings['lalamoveEnv'])} disabled={!canEdit}>
                  <option value="sandbox">Thử nghiệm (sandbox)</option>
                  <option value="production">Chạy thật (production)</option>
                </select>
              </Field>
              <Field label="Loại xe">
                <input className={fieldCls} list="lala-services" value={s.lalamoveService} onChange={(e) => upd('lalamoveService', e.target.value.toUpperCase())} disabled={!canEdit} />
                <datalist id="lala-services">
                  {lalaServices.map((x) => (
                    <option key={x.city + x.key} value={x.key}>
                      {x.description} · {x.city}
                    </option>
                  ))}
                </datalist>
              </Field>
              <Field label="API key *">
                <input className={fieldCls} value={s.lalamoveApiKey} onChange={(e) => upd('lalamoveApiKey', e.target.value)} disabled={!canEdit} />
              </Field>
              <Field label="Secret *">
                <input className={fieldCls} value={s.lalamoveSecret} onChange={(e) => upd('lalamoveSecret', e.target.value)} disabled={!canEdit} />
              </Field>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button className={btnSecondary} disabled={busy === 'test-lalamove'} onClick={() => runTest('lalamove')}>
                {busy === 'test-lalamove' ? <Spinner /> : <Icon name="refresh" />} Kiểm tra kết nối
              </button>
              {canEdit && (
                <button className={btnSecondary} disabled={busy === 'hook' || dirty} onClick={registerLala}>
                  {busy === 'hook' ? <Spinner /> : <Icon name="link" />} Đăng ký webhook với Lalamove
                </button>
              )}
              {test.lalamove && <span className={test.lalamove.startsWith('Lỗi') ? 'text-rose-600' : 'text-emerald-700'}>{test.lalamove}</span>}
            </div>
            {hooks && <HookRow label="Webhook Lalamove" url={hooks.lalamove} onCopy={copy} />}
          </Card>

          <Card title="Bảo mật webhook">
            <p className="text-slate-500">
              URL webhook chứa khoá bí mật — chỉ gửi cho Ahamove / Lalamove. Lộ khoá thì đổi khoá rồi khai lại URL mới. Không có webhook, hệ thống vẫn tự hỏi trạng thái
              chuyến mỗi 2 phút.
            </p>
            {canEdit && (
              <button className={btnSecondary} disabled={busy === 'rotate'} onClick={rotate}>
                Đổi khoá webhook
              </button>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}

function Card({ title, right, children }: { title: string; right?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="bg-white border border-slate-200 rounded-lg">
      <div className="px-4 py-2.5 border-b border-slate-200 flex items-center justify-between">
        <h2 className="text-sm font-semibold text-slate-800">{title}</h2>
        {right}
      </div>
      <div className="p-4 space-y-3">{children}</div>
    </section>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <label className={labelCls}>{label}</label>
      {children}
    </div>
  );
}

function HookRow({ label, url, onCopy }: { label: string; url: string; onCopy: (v: string) => void }) {
  return (
    <div>
      <label className={labelCls}>{label}</label>
      <div className="flex gap-2">
        <input className={`${fieldCls} font-mono`} value={url} readOnly />
        <button className={btnSecondary} onClick={() => onCopy(url)}>
          Chép
        </button>
      </div>
    </div>
  );
}
