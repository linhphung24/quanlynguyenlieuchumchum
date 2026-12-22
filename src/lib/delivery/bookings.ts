/**
 * Gọi ship cho việc bếp (bánh đặt / đơn sỉ đi ship) qua Ahamove / Lalamove.
 *
 * - Báo giá: hỏi song song mọi hãng đang bật, hiện cạnh nhau cho nhân viên chọn.
 * - Đặt: giữ chỗ bằng 1 dòng 'booking' (unique index → 1 chuyến đang chạy / việc), gọi hãng, lỗi thì xoá dòng giữ chỗ.
 * - Trạng thái: webhook của hãng (xác thực bằng ?key=) + quét định kỳ (scheduler) → syncBooking đọc lại từ API hãng.
 *   Có tài xế → nhắn Zalo khách (tên, SĐT, biển số, link theo dõi; phí ship trả tài xế) · lấy hàng → đơn chat "Đang giao"
 *   · giao xong → việc tới bước cuối (finishTaskByCarrier) · huỷ / thất bại → báo người gọi ship.
 */
import { executeNonQuery, executeQuery, sql } from '@/lib/db';
import { logAudit } from '@/lib/audit';
import { ACTIVE_STATUSES, BookingStatus, PROVIDER_LABELS, ProviderId, ensureDeliverySchema } from './schema';
import { DeliverySettings, getDeliverySettings, isAhamoveReady, isLalamoveReady } from './settings';
import { GeoPoint, geocode, mapsLink, parseCoords } from './geo';
import { DeliveryRequest, OrderState, Quote, phoneLocal } from './types';
import { ahamoveCancel, ahamoveGet, ahamovePlace, ahamoveQuote, ahamoveState } from './ahamove';
import { lalamoveCancel, lalamoveGet, lalamovePlace, lalamoveQuote, lalamoveWebhookOrderId } from './lalamove';
import { ceilMoney } from '@/lib/utils';

export interface BookingRow {
  Id: number;
  TaskId: number;
  ChatOrderId: number | null;
  Provider: ProviderId;
  ExternalId: string | null;
  ServiceId: string | null;
  Status: BookingStatus;
  RawStatus: string | null;
  Fee: number | null;
  FeePayer: string | null;
  Cod: number;
  ShareLink: string | null;
  DriverId: string | null;
  DriverName: string | null;
  DriverPhone: string | null;
  DriverPlate: string | null;
  RecipientName: string | null;
  RecipientPhone: string | null;
  DropAddress: string | null;
  DropLat: number | null;
  DropLng: number | null;
  Note: string | null;
  Error: string | null;
  NotifiedDriver: string | null;
  NotifyError: string | null;
  CreatedBy: string;
  CreatedAt: Date;
  UpdatedAt: Date;
  CompletedAt: Date | null;
  CancelledBy: string | null;
  CancelledAt: Date | null;
}

export const STATUS_LABELS: Record<BookingStatus, string> = {
  booking: 'Đang gửi yêu cầu',
  assigning: 'Đang tìm tài xế',
  accepted: 'Tài xế đang tới lấy hàng',
  picked_up: 'Đang giao',
  completed: 'Đã giao xong',
  cancelled: 'Đã huỷ',
  failed: 'Không giao được',
};

const isActive = (s: string) => (ACTIVE_STATUSES as readonly string[]).includes(s);

// ───────────── Dữ liệu việc / đơn ─────────────

interface TaskCtx {
  Id: number;
  Code: string;
  Kind: string;
  Status: string;
  ChatOrderId: number | null;
  ThreadId: number | null;
  OrderCode: string | null;
  OrderStatus: string | null;
  CustomerName: string | null;
  Phone: string | null;
  Address: string | null;
  DeliveryMethod: string;
  Items: string | null;
  Title: string;
  OrderTotal: number | null;
  OrderDeposit: number | null;
  OrderShippingFee: number | null;
  OrderPaidAt: Date | null;
}

async function loadTask(taskId: number): Promise<TaskCtx> {
  const { ensureTaskSchema } = await import('@/lib/production/tasks');
  await ensureTaskSchema();
  const rows = await executeQuery<TaskCtx>(
    `SELECT t.Id, t.Code, t.Kind, t.Status, t.ChatOrderId, o.ThreadId, o.OrderCode, o.Status AS OrderStatus,
            COALESCE(NULLIF(o.GiftRecipient, ''), o.CustomerName, t.PartnerName) AS CustomerName,
            COALESCE(NULLIF(o.GiftPhone, ''), o.Phone, t.PartnerPhone) AS Phone,
            ISNULL(o.Address, t.PartnerAddress) AS Address,
            ISNULL(o.DeliveryMethod, ISNULL(t.Fulfillment, 'pickup')) AS DeliveryMethod,
            t.Items, t.Title, o.Total AS OrderTotal, o.Deposit AS OrderDeposit, o.ShippingFee AS OrderShippingFee, o.PaidAt AS OrderPaidAt
     FROM ProductionTasks t LEFT JOIN ChatOrders o ON o.Id = t.ChatOrderId WHERE t.Id = @Id`,
    { Id: { type: sql.Int, value: taskId } }
  );
  const t = rows[0];
  if (!t) throw new Error('Không tìm thấy công việc');
  return t;
}

/** Tiền bánh còn thiếu (tài xế thu hộ). Phí ship khách trả tài xế riêng nên không cộng vào. */
function defaultCod(t: TaskCtx) {
  if (!t.ChatOrderId || t.OrderPaidAt) return 0;
  const due = (Number(t.OrderTotal) || 0) - (Number(t.OrderShippingFee) || 0) - (Number(t.OrderDeposit) || 0);
  return Math.max(0, Math.round(due));
}

function itemName(t: TaskCtx) {
  try {
    const items = JSON.parse(t.Items || '[]') as { name: string; qty: number; unit?: string }[];
    const s = items.map((i) => `${i.qty}${i.unit ? ' ' + i.unit : ''} ${i.name}`).join(', ');
    return (s || t.Title).slice(0, 200);
  } catch {
    return t.Title.slice(0, 200);
  }
}

const tracking = (t: TaskCtx) => t.OrderCode || t.Code;

export async function listBookings(taskId: number): Promise<BookingRow[]> {
  await ensureDeliverySchema();
  return executeQuery<BookingRow>('SELECT * FROM DeliveryBookings WHERE TaskId = @T ORDER BY Id DESC', { T: { type: sql.Int, value: taskId } });
}

async function getBooking(id: number): Promise<BookingRow | null> {
  await ensureDeliverySchema();
  const r = await executeQuery<BookingRow>('SELECT * FROM DeliveryBookings WHERE Id = @Id', { Id: { type: sql.Int, value: id } });
  return r[0] || null;
}

function providersOf(s: DeliverySettings): ProviderId[] {
  const out: ProviderId[] = [];
  if (isAhamoveReady(s)) out.push('ahamove');
  if (isLalamoveReady(s)) out.push('lalamove');
  return out;
}

/** Dữ liệu mở hộp "Gọi ship": người nhận mặc định, tiền thu hộ, hãng đang bật, các chuyến đã gọi */
export async function getDeliveryContext(taskId: number) {
  const [t, s, bookings] = await Promise.all([loadTask(taskId), getDeliverySettings(), listBookings(taskId)]);
  return {
    task: { Id: t.Id, Code: t.Code, OrderCode: t.OrderCode, Kind: t.Kind, Status: t.Status, DeliveryMethod: t.DeliveryMethod },
    defaults: {
      name: t.CustomerName || '',
      phone: t.Phone || '',
      address: t.Address || '',
      cod: defaultCod(t),
      note: s.driverNote,
      itemName: itemName(t),
    },
    providers: providersOf(s).map((p) => ({
      id: p,
      label: PROVIDER_LABELS[p],
      feePayer: p === 'ahamove' ? (s.ahamovePayment === 'CASH_BY_RECIPIENT' ? 'recipient' : 'shop') : 'shop',
      cod: p === 'ahamove',
      test: p === 'ahamove' ? s.ahamoveEnv !== 'production' : s.lalamoveEnv !== 'production',
    })),
    pickupReady: !!s.pickupAddress && s.pickupLat != null && s.pickupLng != null && !!s.pickupPhone,
    bookings: bookings.map(publicBooking),
  };
}

export function publicBooking(b: BookingRow) {
  return {
    ...b,
    ProviderLabel: PROVIDER_LABELS[b.Provider] || b.Provider,
    StatusLabel: STATUS_LABELS[b.Status] || b.Status,
    Active: isActive(b.Status),
    MapLink: b.DropLat != null && b.DropLng != null ? mapsLink(b.DropLat, b.DropLng) : null,
  };
}

// ───────────── Báo giá / đặt ─────────────

export interface ShipInput {
  name?: string;
  phone?: string;
  address?: string;
  /** Toạ độ "lat,lng" hoặc link Google Maps (ưu tiên hơn tra địa chỉ) */
  coords?: string;
  cod?: number;
  note?: string;
}

async function buildRequest(t: TaskCtx, s: DeliverySettings, input: ShipInput): Promise<{ req: DeliveryRequest; geo: GeoPoint }> {
  if (!s.pickupAddress || s.pickupLat == null || s.pickupLng == null || !s.pickupPhone) {
    throw new Error('Chưa cấu hình điểm lấy hàng (địa chỉ, toạ độ, SĐT tiệm) ở Quản trị → Vận chuyển');
  }
  const name = String(input.name ?? t.CustomerName ?? '').trim().slice(0, 150);
  const phone = String(input.phone ?? t.Phone ?? '').trim();
  const address = String(input.address ?? t.Address ?? '').trim().slice(0, 500);
  if (!name) throw new Error('Chưa có tên người nhận');
  if (String(phone).replace(/[^\d]/g, '').length < 9) throw new Error('SĐT người nhận không hợp lệ');
  if (!address) throw new Error('Chưa có địa chỉ giao');
  const cod = Math.max(0, Math.round(Number(input.cod ?? defaultCod(t)) || 0));
  if (cod > 50_000_000) throw new Error('Tiền thu hộ quá lớn');
  const geo = await geocode(address, { coords: input.coords, goongKey: s.goongKey });
  const note = [String(input.note ?? s.driverNote ?? '').trim(), cod > 0 ? `Thu hộ tiền bánh ${ceilMoney(cod).toLocaleString('vi-VN')}đ` : '']
    .filter(Boolean)
    .join(' · ')
    .slice(0, 500);
  return {
    geo,
    req: {
      pickup: { name: s.pickupName || 'Cửa hàng', phone: s.pickupPhone, address: s.pickupAddress, lat: s.pickupLat, lng: s.pickupLng },
      drop: { name, phone, address, lat: geo.lat, lng: geo.lng },
      cod,
      note,
      trackingNumber: tracking(t),
      itemName: itemName(t),
    },
  };
}

function checkTask(t: TaskCtx) {
  if (t.Status === 'cancelled') throw new Error('Công việc đã huỷ');
  if (t.OrderStatus === 'cancelled') throw new Error('Đơn đã huỷ');
  if (t.Kind !== 'order' && t.Kind !== 'wholesale') throw new Error('Chỉ gọi ship cho bánh đặt / đơn sỉ');
}

export async function quoteDelivery(taskId: number, input: ShipInput) {
  const [t, s] = await Promise.all([loadTask(taskId), getDeliverySettings()]);
  checkTask(t);
  const providers = providersOf(s);
  if (!providers.length) throw new Error('Chưa bật hãng vận chuyển nào (Quản trị → Vận chuyển)');
  const { req, geo } = await buildRequest(t, s, input);
  const quotes = await Promise.all(
    providers.map(async (p) => {
      try {
        const q: Quote = p === 'ahamove' ? await ahamoveQuote(s, req) : await lalamoveQuote(s, req);
        return { provider: p, label: PROVIDER_LABELS[p], quote: q, error: null as string | null };
      } catch (e) {
        return { provider: p, label: PROVIDER_LABELS[p], quote: null, error: (e as Error).message };
      }
    })
  );
  return {
    drop: { lat: geo.lat, lng: geo.lng, label: geo.label || null, source: geo.source, mapLink: mapsLink(geo.lat, geo.lng) },
    cod: req.cod,
    quotes,
  };
}

export async function bookDelivery(taskId: number, provider: ProviderId, input: ShipInput, user: string) {
  const [t, s] = await Promise.all([loadTask(taskId), getDeliverySettings()]);
  checkTask(t);
  if (!providersOf(s).includes(provider)) throw new Error(`${PROVIDER_LABELS[provider] || provider} chưa được bật`);
  const { req, geo } = await buildRequest(t, s, input);
  const feePayer = provider === 'ahamove' && s.ahamovePayment === 'CASH_BY_RECIPIENT' ? 'recipient' : 'shop';
  const cod = provider === 'ahamove' ? req.cod : 0;

  // Giữ chỗ: unique index UX_DeliveryBookings_Active → 2 người bấm cùng lúc chỉ 1 người đặt được
  let bookingId: number;
  try {
    const ins = await executeQuery<{ Id: number }>(
      `INSERT INTO DeliveryBookings (TaskId, ChatOrderId, Provider, Status, FeePayer, Cod, RecipientName, RecipientPhone,
         DropAddress, DropLat, DropLng, Note, CreatedBy)
       OUTPUT INSERTED.Id
       VALUES (@T, @O, @P, 'booking', @FP, @Cod, @RN, @RP, @DA, @Lat, @Lng, @Note, @U)`,
      {
        T: { type: sql.Int, value: t.Id },
        O: { type: sql.Int, value: t.ChatOrderId },
        P: { type: sql.VarChar(20), value: provider },
        FP: { type: sql.VarChar(20), value: feePayer },
        Cod: { type: sql.Int, value: cod },
        RN: { type: sql.NVarChar(150), value: req.drop.name },
        RP: { type: sql.VarChar(30), value: req.drop.phone },
        DA: { type: sql.NVarChar(500), value: req.drop.address },
        Lat: { type: sql.Float, value: geo.lat },
        Lng: { type: sql.Float, value: geo.lng },
        Note: { type: sql.NVarChar(1000), value: req.note },
        U: { type: sql.NVarChar(100), value: user },
      }
    );
    bookingId = Number(ins[0].Id);
  } catch (e) {
    if (/UX_DeliveryBookings_Active|duplicate key/i.test((e as Error).message)) {
      throw new Error('Việc này đang có chuyến ship chạy — huỷ chuyến cũ trước khi gọi lại');
    }
    throw e;
  }

  let placed;
  try {
    placed = provider === 'ahamove' ? await ahamovePlace(s, { ...req, cod }) : await lalamovePlace(s, { ...req, cod: 0 });
  } catch (e) {
    await executeNonQuery('DELETE FROM DeliveryBookings WHERE Id = @Id', { Id: { type: sql.Int, value: bookingId } }).catch(() => {});
    throw e;
  }

  await executeNonQuery(
    `UPDATE DeliveryBookings SET ExternalId = @E, ServiceId = @Sv, Status = @S, RawStatus = @R, Fee = @F, ShareLink = @L,
       UpdatedAt = SYSUTCDATETIME(), SyncedAt = SYSUTCDATETIME() WHERE Id = @Id`,
    {
      Id: { type: sql.Int, value: bookingId },
      E: { type: sql.VarChar(100), value: placed.externalId },
      Sv: { type: sql.VarChar(60), value: placed.serviceId },
      S: { type: sql.VarChar(20), value: placed.status === 'completed' ? 'assigning' : placed.status },
      R: { type: sql.VarChar(60), value: placed.rawStatus },
      F: { type: sql.Int, value: placed.fee },
      L: { type: sql.NVarChar(500), value: placed.shareLink },
    }
  );
  const label = PROVIDER_LABELS[provider];
  const fee = placed.fee != null ? `${ceilMoney(placed.fee).toLocaleString('vi-VN')}đ` : '?';
  await taskEvent(
    t.Id,
    user,
    `gọi ship ${label} (mã ${placed.externalId}) · phí ${fee} ${feePayer === 'recipient' ? '(người nhận trả tài xế)' : '(tiệm trả)'}` +
      `${cod ? ` · thu hộ ${ceilMoney(cod).toLocaleString('vi-VN')}đ` : ''} · giao tới ${req.drop.address}`
  );
  await logAudit(user, user, 'CREATE', 'DeliveryBookings', String(bookingId), `${tracking(t)}: gọi ${label} ${placed.externalId}, phí ${fee}`);
  // Hãng trả luôn trạng thái có tài xế (hiếm) → xử lý như cập nhật bình thường
  const b = await getBooking(bookingId);
  if (b && placed.driver) await applyState(b, placed, 'đặt');
  return publicBooking((await getBooking(bookingId)) || b!);
}

export async function cancelDelivery(bookingId: number, user: string, reason: string) {
  const b = await getBooking(bookingId);
  if (!b) throw new Error('Không tìm thấy chuyến ship');
  if (!isActive(b.Status) || b.Status === 'booking') throw new Error('Chuyến ship không còn huỷ được');
  if (b.Status === 'picked_up') throw new Error('Tài xế đã lấy hàng — liên hệ tài xế / CSKH của hãng để huỷ');
  const s = await getDeliverySettings();
  if (b.ExternalId) {
    if (b.Provider === 'ahamove') await ahamoveCancel(s, b.ExternalId, reason || 'Khách hàng muốn hủy đơn');
    else await lalamoveCancel(s, b.ExternalId);
  }
  const r = await executeQuery<{ Id: number }>(
    `UPDATE DeliveryBookings SET Status = 'cancelled', CancelledBy = @U, CancelledAt = SYSUTCDATETIME(), UpdatedAt = SYSUTCDATETIME(),
       Error = @Rs OUTPUT INSERTED.Id WHERE Id = @Id AND Status = @Prev`,
    {
      Id: { type: sql.Int, value: b.Id },
      U: { type: sql.NVarChar(100), value: user },
      Rs: { type: sql.NVarChar(500), value: reason ? `Tiệm huỷ: ${reason}`.slice(0, 500) : 'Tiệm huỷ' },
      Prev: { type: sql.VarChar(20), value: b.Status },
    }
  );
  if (r.length) {
    await taskEvent(b.TaskId, user, `huỷ chuyến ship ${PROVIDER_LABELS[b.Provider]} ${b.ExternalId || ''}${reason ? ` — ${reason}` : ''}`);
    await logAudit(user, user, 'UPDATE', 'DeliveryBookings', String(b.Id), `huỷ chuyến ${b.Provider} ${b.ExternalId || ''}`);
  }
  return publicBooking((await getBooking(b.Id)) || b);
}

// ───────────── Đồng bộ trạng thái ─────────────

async function fetchState(b: BookingRow, s: DeliverySettings): Promise<OrderState> {
  if (!b.ExternalId) throw new Error('Chuyến chưa có mã đơn của hãng');
  return b.Provider === 'ahamove' ? ahamoveGet(s, b.ExternalId) : lalamoveGet(s, b.ExternalId);
}

export async function syncBooking(bookingId: number, source = 'cập nhật') {
  const b = await getBooking(bookingId);
  if (!b) throw new Error('Không tìm thấy chuyến ship');
  if (!isActive(b.Status) || b.Status === 'booking') return publicBooking(b);
  const s = await getDeliverySettings();
  const st = await fetchState(b, s);
  await applyState(b, st, source);
  return publicBooking((await getBooking(b.Id)) || b);
}

const sysUser = (p: ProviderId) => PROVIDER_LABELS[p] || p;

async function applyState(b: BookingRow, st: OrderState, source: string) {
  const driverKey = st.driver ? st.driver.id || st.driver.phone || st.driver.name || '' : '';
  const d = st.driver;
  const changed = st.status !== b.Status;
  // Ghi trạng thái + tài xế. "Giành" bằng trạng thái cũ → webhook + quét định kỳ cùng lúc chỉ 1 nơi xử lý chuyển trạng thái
  const r = await executeQuery<{ Id: number }>(
    `UPDATE DeliveryBookings SET Status = @S, RawStatus = @R, Fee = COALESCE(@F, Fee), ShareLink = COALESCE(@L, ShareLink),
       DriverId = COALESCE(@DI, DriverId), DriverName = COALESCE(@DN, DriverName), DriverPhone = COALESCE(@DP, DriverPhone),
       DriverPlate = COALESCE(@DPl, DriverPlate), SyncedAt = SYSUTCDATETIME(),
       ${changed ? 'UpdatedAt = SYSUTCDATETIME(),' : ''}
       CompletedAt = CASE WHEN @S = 'completed' THEN COALESCE(CompletedAt, SYSUTCDATETIME()) ELSE CompletedAt END,
       Error = CASE WHEN @Rs IS NOT NULL AND @S IN ('cancelled','failed') THEN @Rs ELSE Error END
     OUTPUT INSERTED.Id WHERE Id = @Id AND Status = @Prev`,
    {
      Id: { type: sql.Int, value: b.Id },
      Prev: { type: sql.VarChar(20), value: b.Status },
      S: { type: sql.VarChar(20), value: st.status },
      R: { type: sql.VarChar(60), value: st.rawStatus.slice(0, 60) },
      F: { type: sql.Int, value: st.fee },
      L: { type: sql.NVarChar(500), value: st.shareLink },
      DI: { type: sql.VarChar(100), value: d?.id || null },
      DN: { type: sql.NVarChar(150), value: d?.name || null },
      DP: { type: sql.VarChar(30), value: d?.phone ? phoneLocal(d.phone) : null },
      DPl: { type: sql.NVarChar(30), value: d?.plate || null },
      Rs: { type: sql.NVarChar(500), value: st.reason },
    }
  );
  if (!r.length) return; // nơi khác vừa xử lý
  const label = PROVIDER_LABELS[b.Provider];
  const who = sysUser(b.Provider);

  // Có tài xế (lần đầu hoặc đổi tài xế) → báo khách qua Zalo
  if ((st.status === 'accepted' || st.status === 'picked_up') && driverKey && driverKey !== (b.NotifiedDriver || '') && (d?.name || d?.phone)) {
    // "Giành" lượt báo theo tài xế → webhook + quét định kỳ cùng lúc chỉ nhắn khách 1 lần
    const claim = await executeQuery<{ Id: number }>(
      `UPDATE DeliveryBookings SET NotifiedDriver = @D OUTPUT INSERTED.Id WHERE Id = @Id AND ISNULL(NotifiedDriver, '') <> @D`,
      { Id: { type: sql.Int, value: b.Id }, D: { type: sql.VarChar(100), value: driverKey.slice(0, 100) } }
    );
    if (claim.length) {
      const fresh = (await getBooking(b.Id)) || b;
      await taskEvent(
        b.TaskId,
        who,
        `${b.NotifiedDriver ? 'đổi tài xế' : 'có tài xế nhận'}: ${[fresh.DriverName, fresh.DriverPhone, fresh.DriverPlate].filter(Boolean).join(' · ')}`
      );
      await notifyCustomerDriver(fresh);
    }
  }

  if (!changed) return;
  if (st.status === 'picked_up') {
    await taskEvent(b.TaskId, who, `tài xế ${label} đã lấy hàng, đang giao`);
    if (b.ChatOrderId) {
      try {
        const { getChatOrder, updateChatOrderStatus } = await import('@/lib/chat/orders');
        const o = await getChatOrder(b.ChatOrderId);
        if (o && ['new', 'confirmed', 'making'].includes(o.Status)) await updateChatOrderStatus(b.ChatOrderId, 'delivering', who);
      } catch (e) {
        console.error('[delivery] đổi đơn chat sang Đang giao lỗi', e);
      }
    }
  } else if (st.status === 'completed') {
    await taskEvent(b.TaskId, who, `${label} báo đã giao xong (${source})`);
    try {
      const { finishTaskByCarrier } = await import('@/lib/production/tasks');
      await finishTaskByCarrier(b.TaskId, who, `${label} báo giao thành công`);
    } catch (e) {
      console.error('[delivery] hoàn thành việc lỗi', e);
      await taskEvent(b.TaskId, who, `chưa tự hoàn thành được việc: ${(e as Error).message}`);
    }
  } else if (st.status === 'cancelled' || st.status === 'failed') {
    const why = st.reason || STATUS_LABELS[st.status];
    await taskEvent(b.TaskId, who, `chuyến ship ${label} ${st.status === 'failed' ? 'không giao được' : 'bị huỷ'}: ${why} — cần gọi ship lại`);
    try {
      const { notifyUsers } = await import('@/lib/production/push');
      await notifyUsers(b.TaskId, [b.CreatedBy], `Ship ${label} ${st.status === 'failed' ? 'thất bại' : 'bị huỷ'}`, `${why}. Mở việc để gọi ship lại`);
    } catch {
      /* không chặn */
    }
  } else if (st.status === 'assigning' && b.Status !== 'booking') {
    await taskEvent(b.TaskId, who, `tài xế huỷ nhận, ${label} đang tìm tài xế khác`);
  }
}

async function notifyCustomerDriver(b: BookingRow) {
  let error: string | null = null;
  try {
    const [o] = b.ChatOrderId
      ? await executeQuery<{ ThreadId: number | null; OrderCode: string; Phone: string | null }>('SELECT ThreadId, OrderCode, Phone FROM ChatOrders WHERE Id = @Id', {
          Id: { type: sql.Int, value: b.ChatOrderId },
        })
      : [];
    const [t] = await executeQuery<{ Code: string }>('SELECT Code FROM ProductionTasks WHERE Id = @Id', { Id: { type: sql.Int, value: b.TaskId } });
    const code = o?.OrderCode || t?.Code || '';
    const lines = [
      `Chum Chum: đơn ${code} đã có tài xế ${PROVIDER_LABELS[b.Provider]} nhận giao.`,
      `Tài xế: ${[b.DriverName, b.DriverPhone, b.DriverPlate].filter(Boolean).join(' - ')}`,
      b.ShareLink ? `Theo dõi đơn: ${b.ShareLink}` : '',
      b.FeePayer === 'recipient' ? `Phí ship${b.Fee ? ` ${ceilMoney(b.Fee).toLocaleString('vi-VN')}đ` : ''} bạn vui lòng thanh toán trực tiếp cho tài xế khi nhận hàng.` : '',
      b.Cod > 0 ? `Tài xế thu hộ tiền bánh: ${ceilMoney(b.Cod).toLocaleString('vi-VN')}đ.` : '',
    ].filter(Boolean);
    const { resolveCustomerThread } = await import('@/lib/chat/sendToCustomer');
    const { sendTextToThread } = await import('@/lib/chat/send');
    const target = await resolveCustomerThread({ threadId: o?.ThreadId ?? null, phone: o?.Phone || b.RecipientPhone });
    await sendTextToThread(target.threadId, lines.join('\n'), sysUser(b.Provider));
  } catch (e) {
    error = (e as Error).message.slice(0, 500);
  }
  await executeNonQuery('UPDATE DeliveryBookings SET NotifyError = @E WHERE Id = @Id', {
    Id: { type: sql.Int, value: b.Id },
    E: { type: sql.NVarChar(500), value: error },
  }).catch(() => {});
  await taskEvent(b.TaskId, sysUser(b.Provider), error ? `CHƯA báo được tài xế cho khách qua Zalo: ${error}` : 'đã nhắn Zalo cho khách thông tin tài xế + link theo dõi');
}

async function taskEvent(taskId: number, user: string, text: string) {
  try {
    const { logTaskEvent } = await import('@/lib/production/tasks');
    await logTaskEvent(taskId, user, text);
  } catch {
    /* nhật ký không chặn */
  }
}

// ───────────── Webhook + quét định kỳ ─────────────

export async function verifyWebhookKey(key: string | null) {
  const s = await getDeliverySettings();
  if (!key || !s.webhookKey) return false;
  const { timingSafeEqual } = await import('crypto');
  const a = Buffer.from(key);
  const b = Buffer.from(s.webhookKey);
  return a.length === b.length && timingSafeEqual(a, b);
}

async function findByExternal(provider: ProviderId, externalId: string) {
  await ensureDeliverySchema();
  const r = await executeQuery<BookingRow>('SELECT TOP 1 * FROM DeliveryBookings WHERE Provider = @P AND ExternalId = @E ORDER BY Id DESC', {
    P: { type: sql.VarChar(20), value: provider },
    E: { type: sql.VarChar(100), value: externalId },
  });
  return r[0] || null;
}

/** Ahamove gửi cả đơn trong payload; đơn nhiều điểm có _id dạng "{order}-{index}" */
export async function handleAhamoveWebhook(body: any) {
  const raw = String(body?._id || body?.order_id || '');
  if (!raw) return { ok: true, ignored: 'no id' };
  const b = (await findByExternal('ahamove', raw)) || (await findByExternal('ahamove', raw.replace(/-\d+$/, '')));
  if (!b) return { ok: true, ignored: 'unknown order' };
  if (!isActive(b.Status) || b.Status === 'booking') return { ok: true, ignored: 'inactive' };
  // Payload đã có đủ trạng thái; tài xế lấy thêm từ API khi có
  const st = ahamoveState({ ...body, _id: b.ExternalId });
  if (st.status !== 'assigning' && !st.driver?.phone) {
    try {
      const s = await getDeliverySettings();
      const full = await ahamoveGet(s, b.ExternalId!);
      await applyState(b, full, 'webhook');
      return { ok: true };
    } catch {
      /* dùng payload */
    }
  }
  await applyState(b, st, 'webhook');
  return { ok: true };
}

/** Lalamove: payload chỉ là tín hiệu — đọc lại trạng thái thật qua API (đã ký) */
export async function handleLalamoveWebhook(body: any) {
  const id = lalamoveWebhookOrderId(body);
  if (!id) return { ok: true, ignored: 'no order id' };
  const b = await findByExternal('lalamove', id);
  if (!b || !isActive(b.Status) || b.Status === 'booking') return { ok: true, ignored: 'unknown/inactive' };
  await syncBooking(b.Id, 'webhook');
  return { ok: true };
}

/** Scheduler mỗi phút: chuyến đang chạy chưa đồng bộ > 2 phút → đọc lại từ hãng (phòng webhook không tới) */
export async function pollActiveDeliveries() {
  await ensureDeliverySchema();
  const rows = await executeQuery<{ Id: number; CreatedAt: Date; Status: string }>(
    `SELECT TOP 20 Id, CreatedAt, Status FROM DeliveryBookings
     WHERE Status IN ('assigning','accepted','picked_up') AND ExternalId IS NOT NULL
       AND (SyncedAt IS NULL OR SyncedAt < DATEADD(MINUTE, -2, SYSUTCDATETIME()))
     ORDER BY SyncedAt`
  );
  let n = 0;
  for (const r of rows) {
    try {
      await syncBooking(r.Id, 'quét định kỳ');
      n++;
    } catch (e) {
      console.error('[delivery] đồng bộ chuyến', r.Id, (e as Error).message);
      await executeNonQuery('UPDATE DeliveryBookings SET SyncedAt = SYSUTCDATETIME() WHERE Id = @Id', { Id: { type: sql.Int, value: r.Id } }).catch(() => {});
    }
  }
  // Giữ chỗ 'booking' kẹt (process chết giữa chừng) quá 10 phút → bỏ
  await executeNonQuery(
    `DELETE FROM DeliveryBookings WHERE Status = 'booking' AND ExternalId IS NULL AND CreatedAt < DATEADD(MINUTE, -10, SYSUTCDATETIME())`
  ).catch(() => {});
  return n;
}

export { parseCoords };
