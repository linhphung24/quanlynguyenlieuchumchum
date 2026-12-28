/**
 * Bộ hẹn giờ gửi cảnh báo tồn kho Zalo + báo hạn dùng bánh thành phẩm mỗi sáng + tạo việc hủy hàng buổi tối, chạy trong tiến trình Next.js (khởi động từ instrumentation.ts).
 * Mỗi phút gọi runScheduledZaloAlert — service tự kiểm tra giờ gửi + chống gửi trùng qua DB,
 * nên chạy song song với crontab cũ cũng không gửi 2 lần.
 * Mặc định chỉ bật ở production; đặt ZALO_ALERT_SCHEDULER=0 để tắt, =1 để bật cả khi dev.
 */
const TICK_MS = 60_000;

const g = globalThis as typeof globalThis & { __zaloAlertTimer?: ReturnType<typeof setInterval> };

export function startZaloAlertScheduler() {
  const flag = process.env.ZALO_ALERT_SCHEDULER;
  if (flag === '0') return;
  if (process.env.NODE_ENV !== 'production' && flag !== '1') return;
  if (g.__zaloAlertTimer) return;

  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      const { runScheduledZaloAlert } = await import('@/lib/services/zaloAlertService');
      const res = await runScheduledZaloAlert('lich_hen_gio');
      if (!res.skipped) console.log(`[zalo-alert] ${res.slot}: ${res.message}`);
    } catch (err) {
      console.error('[zalo-alert] scheduler error', err);
    }
    // Báo hạn dùng bánh thành phẩm mỗi sáng (lịch + chống trùng riêng)
    try {
      const { runScheduledFgExpiryAlert } = await import('@/lib/production/fgExpiryAlert');
      const r = await runScheduledFgExpiryAlert('lich_hen_gio');
      if (!r.skipped) console.log(`[fg-expiry-alert] ${r.message}`);
    } catch (err) {
      console.error('[fg-expiry-alert] scheduler error', err);
    }
    // Tối (mặc định 21:00): tạo việc Hủy hàng cho bánh tới hạn
    try {
      const { runScheduledWasteScan } = await import('@/lib/production/wasteTasks');
      const r = await runScheduledWasteScan('lich_hen_gio');
      if (!r.skipped) console.log(`[fg-waste-auto] ${r.message}`);
    } catch (err) {
      console.error('[fg-waste-auto] scheduler error', err);
    }
    // Đơn web chọn chuyển khoản quá hạn chưa trả → tự huỷ, trả hàng đang giữ
    try {
      const { cancelExpiredUnpaidWebOrders } = await import('@/lib/shop/payment');
      const n = await cancelExpiredUnpaidWebOrders();
      if (n) console.log(`[shop-pay] tự huỷ ${n} đơn web quá hạn chuyển khoản`);
    } catch (err) {
      console.error('[shop-pay] scheduler error', err);
    }
    // Chuyến ship Ahamove / Lalamove đang chạy: đọc lại trạng thái (phòng webhook không tới)
    try {
      const { pollActiveDeliveries } = await import('@/lib/delivery/bookings');
      await pollActiveDeliveries();
    } catch (err) {
      console.error('[delivery] scheduler error', err);
    }
    // Nhắc giờ giao đơn ship + báo việc trễ hạn vào nhóm Zalo chung (App Bếp: tab & nhóm)
    try {
      const { runGroupAlerts } = await import('@/lib/production/groupAlerts');
      const r = await runGroupAlerts();
      if (r.sent) console.log(`[group-alerts] ${r.message}`);
    } catch (err) {
      console.error('[group-alerts] scheduler error', err);
    }
    // Bản tin sáng AI gửi nhóm Zalo (Cài đặt kênh chat → Trợ lý AI)
    try {
      const { runScheduledMorningBrief } = await import('@/lib/ai/morningBrief');
      const r = await runScheduledMorningBrief();
      if (!r.skipped) console.log(`[morning-brief] ${r.message}`);
    } catch (err) {
      console.error('[morning-brief] scheduler error', err);
    }
    // Tự chấm ra khi hết ca mà quên chấm (chỉ lượt vào từ điện thoại đã xác minh) — chạy trước nhắc chấm ra
    try {
      const { runAutoPunchOut } = await import('@/lib/hr/autoPunchOut');
      const r = await runAutoPunchOut();
      if (r.punched) console.log(`[hr-auto-out] punched ${r.punched}`);
    } catch (err) {
      console.error('[hr-auto-out] scheduler error', err);
    }
    // Nhắc hợp đồng nhân sự sắp hết hạn (30 / 15 / 7 ngày, quá hạn), 1 lần / ngày từ 08:00
    try {
      const { runContractReminders } = await import('@/lib/hr/contracts');
      const r = await runContractReminders();
      if (r.contracts) console.log(`[hr-contract] ${r.contracts} hợp đồng, gửi ${r.sent} thiết bị`);
    } catch (err) {
      console.error('[hr-contract] scheduler error', err);
    }
    // Nhắc chấm công vào / ra ca (thông báo đẩy app)
    try {
      const { runAttendanceReminders } = await import('@/lib/hr/reminders');
      const r = await runAttendanceReminders();
      if (r.sent) console.log(`[hr-remind] sent ${r.sent}`);
    } catch (err) {
      console.error('[hr-remind] scheduler error', err);
    } finally {
      running = false;
    }
  };

  g.__zaloAlertTimer = setInterval(tick, TICK_MS);
  setTimeout(tick, 15_000);
}
