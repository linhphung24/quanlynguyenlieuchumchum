'use client';

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useApp } from '@/contexts/AppContext';
import { useChatApi } from '@/components/chat/chatClient';
import { Badge, BadgeTone, Icon, Modal, SearchInput, Spinner, btnPrimary, btnSecondary, fieldCls, labelCls, tdCls, thCls, theadCls } from '@/components/shared/ui';
import { Segmented } from '@/components/shared/controls';
import HrCreateRequestModal, { RequestPreset } from './HrCreateRequestModal';

interface Config {
  enabled: boolean;
  threadId: number | null;
  reply: boolean;
}
interface Group {
  threadId: number;
  name: string;
  accountName: string;
  accountStatus: string;
}
interface Member {
  ZaloUid: string;
  ZaloName: string;
  UserId: number | null;
  Ignored: boolean;
}
interface Staff {
  UserId: number;
  Name: string;
  EmployeeCode: string;
}
interface TestResult {
  keyword: boolean;
  review: string | null;
  parsed: {
    isRequest: boolean;
    confidence: number;
    note: string;
    items: { kind: string; from: string; to: string; halfDay: boolean; time: string | null; otFrom: string | null; otTo: string | null; minutes: number | null; reason: string }[];
  };
}
interface Item {
  Id: number;
  SenderName: string;
  UserId: number | null;
  UserName: string | null;
  Content: string;
  SentAt: string;
  Status: 'processing' | 'created' | 'review' | 'ignored' | 'dismissed';
  Note: string;
  RequestIds: number[];
  Preset: RequestPreset | null;
  HandledBy: string | null;
}

const URL = '/api/hr/zalo-intake';
const stripVn = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd').toLowerCase();
const KIND_LABELS: Record<string, string> = {
  day_off: 'Xin nghỉ',
  business: 'Công tác',
  late: 'Đi muộn',
  early: 'Về sớm',
  missing_in: 'Quên chấm giờ vào',
  missing_out: 'Quên chấm giờ ra',
  overtime: 'Làm thêm giờ',
  shift_change: 'Đổi ca',
  cancel: 'Báo huỷ đơn',
};
const dmy = (d: string) => (d ? d.split('-').reverse().join('/') : 'chưa rõ ngày');

/** Quy định → AI đọc tin nhóm Zalo và tạo đơn chờ duyệt. Lưu riêng. */
export function HrZaloIntakeSection({ canEdit }: { canEdit: boolean }) {
  const { toast } = useApp();
  const api = useChatApi();
  const [f, setF] = useState<Config | null>(null);
  const [orig, setOrig] = useState('');
  const [groups, setGroups] = useState<Group[]>([]);
  const [members, setMembers] = useState<Member[]>([]);
  const [staff, setStaff] = useState<Staff[]>([]);
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [text, setText] = useState('');
  const [showItems, setShowItems] = useState(false);
  const [result, setResult] = useState<TestResult | null>(null);

  const load = useCallback(async () => {
    try {
      const r = await api<{ config: Config; groups: Group[]; members: Member[]; staff: Staff[] }>(URL);
      setF(r.config);
      setOrig(JSON.stringify(r.config));
      setGroups(r.groups);
      setMembers(r.members);
      setStaff(r.staff);
    } catch (e) {
      toast((e as Error).message, 'error');
    }
  }, [api, toast]);

  useEffect(() => {
    load();
  }, [load]);

  const shown = useMemo(() => {
    const s = stripVn(q.trim());
    return members
      .filter((m) => !s || stripVn(m.ZaloName).includes(s))
      .sort((a, b) => Number(!!a.UserId || a.Ignored) - Number(!!b.UserId || b.Ignored) || a.ZaloName.localeCompare(b.ZaloName, 'vi'));
  }, [members, q]);

  if (!f) return null;
  const dirty = JSON.stringify(f) !== orig;
  const unmapped = members.filter((m) => !m.UserId && !m.Ignored).length;

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    try {
      await fn();
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  };
  const post = <T,>(body: Record<string, unknown>) => api<T>(URL, { method: 'POST', body });

  const pickGroup = (threadId: number | null) => {
    setF({ ...f, threadId });
    setMembers([]);
    if (threadId)
      run(async () => {
        setMembers((await api<{ members: Member[] }>(`${URL}?threadId=${threadId}`)).members);
      });
  };
  const save = () =>
    run(async () => {
      await post({ action: 'config', config: f });
      toast('Đã lưu', 'success');
      setOrig(JSON.stringify(f));
    });
  const sync = () =>
    run(async () => {
      const r = await post<{ count: number }>({ action: 'sync_members', threadId: f.threadId });
      setMembers((await api<{ members: Member[] }>(`${URL}?threadId=${f.threadId}`)).members);
      toast(`Đã lấy ${r.count} thành viên`, 'success');
    });
  const map = (m: Member, value: string) =>
    run(async () => {
      const ignored = value === 'ignore';
      const userId = ignored ? null : Number(value) || null;
      await post({ action: 'map', threadId: f.threadId, uid: m.ZaloUid, userId, ignored });
      setMembers((list) => list.map((x) => (x.ZaloUid === m.ZaloUid ? { ...x, UserId: userId, Ignored: ignored } : x)));
    });
  const test = () =>
    run(async () => {
      setResult(null);
      setResult(await post<TestResult>({ action: 'test', text }));
    });

  return (
    <section className="border-b border-slate-100 px-4 py-4 space-y-3">
      <h3 className="text-xs font-semibold text-slate-900 uppercase tracking-wide">AI đọc tin nhóm Zalo và tạo đơn</h3>
      <label className="flex items-center gap-2 text-xs">
        <input type="checkbox" disabled={!canEdit} checked={f.enabled} onChange={(e) => setF({ ...f, enabled: e.target.checked })} />
        Đọc tin xin nghỉ, đi muộn, quên chấm công... trong nhóm và tạo đơn chờ duyệt
      </label>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <div>
          <label className={labelCls}>Nhóm Zalo cần đọc</label>
          <select className={fieldCls} disabled={!canEdit || busy} value={f.threadId ?? ''} onChange={(e) => pickGroup(Number(e.target.value) || null)}>
            <option value="">Chọn nhóm</option>
            {groups.map((g) => (
              <option key={g.threadId} value={g.threadId}>
                {g.name} · đọc bằng {g.accountName}
                {g.accountStatus !== 'connected' ? ' (tài khoản mất kết nối)' : ''}
              </option>
            ))}
          </select>
          <p className="text-xs text-slate-500 mt-0.5">
            Không thấy nhóm: thêm số Zalo đang kết nối ở Chat vào nhóm, nhắn 1 tin trong nhóm rồi tải lại trang.
          </p>
        </div>
        <label className="flex items-start gap-2 text-xs md:pt-6">
          <input type="checkbox" className="mt-0.5" disabled={!canEdit} checked={f.reply} onChange={(e) => setF({ ...f, reply: e.target.checked })} />
          Trả lời vào nhóm sau khi tạo đơn (&quot;Đã ghi nhận đơn của...&quot;)
        </label>
      </div>
      <p className="text-xs text-slate-500">
        Tin có từ khoá xin phép và vài tin ngay trước đó được gửi tới nhà cung cấp AI đang dùng. Tin AI không chắc sẽ nằm ở trang Đơn từ để bạn xem.
      </p>
      {canEdit && (
        <div className="flex flex-wrap items-center gap-2">
          <button className={btnPrimary} onClick={save} disabled={!dirty || busy}>
            <Icon name="save" /> Lưu
          </button>
          <button className={btnSecondary} onClick={() => setShowItems(true)}>
            Xem tin đã đọc
          </button>
          {dirty && <span className="text-xs text-[#a35f2c]">Có thay đổi chưa lưu</span>}
        </div>
      )}
      {showItems && <HrZaloIntakeModal canEdit={canEdit} onClose={() => setShowItems(false)} onChanged={() => {}} />}

      {f.threadId && (
        <div className="space-y-2 pt-2">
          <div className="flex flex-wrap items-center gap-2">
            <h4 className="text-[13px] font-semibold text-slate-900">Ai là ai trong nhóm</h4>
            {unmapped > 0 && <Badge tone="amber">{unmapped} người chưa gắn</Badge>}
            {canEdit && (
              <button className={btnSecondary} onClick={sync} disabled={busy}>
                <Icon name="refresh" /> Lấy danh sách từ Zalo
              </button>
            )}
            {members.length > 10 && <SearchInput value={q} onChange={setQ} placeholder="Tìm tên Zalo" />}
          </div>
          {members.length === 0 ? (
            <p className="text-xs text-slate-500">Bấm &quot;Lấy danh sách từ Zalo&quot; rồi chọn nhân viên cho từng người. Chỉ cần làm 1 lần.</p>
          ) : (
            <div className="max-h-96 overflow-auto rounded-xl border border-slate-200">
              <table className="w-full text-[13px]">
                <thead className={theadCls}>
                  <tr className="text-left">
                    <th className={thCls}>Tên trên Zalo</th>
                    <th className={thCls}>Nhân viên</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {shown.map((m) => (
                    <tr key={m.ZaloUid}>
                      <td className={tdCls}>{m.ZaloName}</td>
                      <td className={tdCls}>
                        <select
                          className={fieldCls}
                          aria-label={`Nhân viên của ${m.ZaloName}`}
                          disabled={!canEdit || busy}
                          value={m.Ignored ? 'ignore' : m.UserId ?? ''}
                          onChange={(e) => map(m, e.target.value)}
                        >
                          <option value="">Chưa gắn</option>
                          <option value="ignore">Bỏ qua, không đọc tin người này</option>
                          {m.UserId && !staff.some((s) => s.UserId === m.UserId) && <option value={m.UserId}>Nhân viên đã nghỉ hoặc tắt chấm công</option>}
                          {staff.map((s) => (
                            <option key={s.UserId} value={s.UserId}>
                              {s.Name}
                              {s.EmployeeCode ? ` (${s.EmployeeCode})` : ''}
                            </option>
                          ))}
                        </select>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {canEdit && (
        <div className="space-y-2 pt-2">
          <label className={labelCls} htmlFor="intake-test">
            Thử 1 câu (không tạo đơn, không gửi vào nhóm)
          </label>
          <div className="flex gap-2">
            <input
              id="intake-test"
              className={fieldCls}
              value={text}
              placeholder="VD: hôm nay bác xin nghỉ ốm con nhé"
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && text.trim() && !busy && test()}
            />
            <button className={btnSecondary} onClick={test} disabled={busy || !text.trim()}>
              Thử đọc
            </button>
          </div>
          {result && (
            <div className="text-xs text-slate-700 space-y-1">
              {!result.parsed.isRequest && <p>AI hiểu: không phải tin xin phép. {result.parsed.note}</p>}
              {result.parsed.isRequest &&
                result.parsed.items.map((i, n) => (
                  <p key={n}>
                    AI hiểu: {KIND_LABELS[i.kind] || i.kind} · {dmy(i.from)}
                    {i.to !== i.from ? ` đến ${dmy(i.to)}` : ''}
                    {i.halfDay ? ' · nửa ngày' : ''}
                    {i.time ? ` · ${i.time}` : ''}
                    {i.otFrom && i.otTo ? ` · ${i.otFrom}-${i.otTo}` : ''}
                    {i.minutes ? ` · ${i.minutes} phút` : ''}
                    {i.reason ? ` · ${i.reason}` : ''}
                  </p>
                ))}
              {result.parsed.isRequest && <p>{result.review ? `Sẽ đưa vào Tin cần xem: ${result.review}` : 'Sẽ tự tạo đơn chờ duyệt.'}</p>}
              {result.parsed.isRequest && !result.keyword && <p>Tin này không có từ khoá xin phép nên thực tế sẽ bị bỏ qua.</p>}
            </div>
          )}
        </div>
      )}
    </section>
  );
}

const STATUS: Record<Item['Status'], { label: string; tone: BadgeTone }> = {
  processing: { label: 'Đang đọc', tone: 'neutral' },
  created: { label: 'Đã tạo đơn', tone: 'green' },
  review: { label: 'Cần xem', tone: 'amber' },
  ignored: { label: 'Không phải đơn', tone: 'neutral' },
  dismissed: { label: 'Đã bỏ qua', tone: 'neutral' },
};

/** Tin nhóm Zalo AI không tự tạo đơn được + lịch sử các tin đã đọc. */
export function HrZaloIntakeModal({ canEdit, onClose, onChanged }: { canEdit: boolean; onClose: () => void; onChanged: () => void }) {
  const { toast } = useApp();
  const api = useChatApi();
  const [tab, setTab] = useState<'review' | 'all'>('review');
  const [items, setItems] = useState<Item[] | null>(null);
  const [creating, setCreating] = useState<Item | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      setItems((await api<{ items: Item[] }>(`${URL}?items=${tab}`)).items);
    } catch (e) {
      toast((e as Error).message, 'error');
      setItems([]);
    }
  }, [api, toast, tab]);
  useEffect(() => {
    setItems(null);
    load();
  }, [load]);

  const act = async (body: Record<string, unknown>) => {
    setBusy(true);
    try {
      await api(URL, { method: 'POST', body });
    } catch (e) {
      toast((e as Error).message, 'error');
    } finally {
      setBusy(false);
      load();
      onChanged();
    }
  };

  if (creating)
    return (
      <HrCreateRequestModal
        preset={{ ...creating.Preset, UserId: creating.UserId || 0 }}
        onClose={() => setCreating(null)}
        onSaved={(requestId) => {
          const id = creating.Id;
          setCreating(null);
          act({ action: 'resolve', id, requestId });
        }}
      />
    );

  return (
    <Modal title="Tin xin phép từ nhóm Zalo" width="max-w-3xl" onClose={onClose}>
      <div className="p-5 space-y-3">
        <Segmented
          label="Lọc tin"
          value={tab}
          onChange={setTab}
          options={[
            ['review', 'Cần xem'],
            ['all', 'Mọi tin đã đọc'],
          ]}
        />
        {!items ? (
          <Spinner />
        ) : items.length === 0 ? (
          <p className="py-8 text-center text-[13px] text-slate-500">{tab === 'review' ? 'Không còn tin nào cần xem.' : 'Chưa đọc tin xin phép nào.'}</p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {items.map((i) => (
              <li key={i.Id} className="py-3 flex flex-col sm:flex-row sm:items-start gap-3 text-[13px]">
                <div className="flex-1 min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-slate-900">{i.SenderName}</span>
                    <span className="text-xs text-slate-500">
                      {i.UserName ? `${i.UserName} · ` : ''}
                      {new Date(i.SentAt).toLocaleString('vi-VN', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}
                    </span>
                    {tab === 'all' && <Badge tone={STATUS[i.Status].tone}>{STATUS[i.Status].label}</Badge>}
                  </div>
                  <p className="mt-1 whitespace-pre-wrap break-words">{i.Content}</p>
                  {i.Note && <p className="mt-1 text-xs text-[#a35f2c]">{i.Note}</p>}
                  {!!i.RequestIds.length && <p className="mt-1 text-xs text-slate-500">Đơn đã tạo: {i.RequestIds.map((x) => `#${x}`).join(', ')}</p>}
                </div>
                {canEdit && i.Status === 'review' && (
                  <div className="flex gap-2 shrink-0">
                    <button className={btnPrimary} disabled={busy} onClick={() => setCreating(i)}>
                      Tạo đơn
                    </button>
                    <button className={btnSecondary} disabled={busy} onClick={() => act({ action: 'dismiss', id: i.Id })}>
                      Bỏ qua
                    </button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </Modal>
  );
}
