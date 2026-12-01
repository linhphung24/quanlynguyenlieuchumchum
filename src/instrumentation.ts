/**
 * Chạy 1 lần khi server Next.js khởi động (cần experimental.instrumentationHook).
 * Khôi phục các phiên Zalo cá nhân đã lưu để nhận tin realtime ngay, không cần ai mở trang.
 * Import nằm trong nhánh NEXT_RUNTIME === 'nodejs' để bundle Edge không kéo theo mssql/zca-js.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const { startChatBackground } = await import('./lib/chat/boot');
    startChatBackground();
    const { startZaloAlertScheduler } = await import('./lib/zaloAlertScheduler');
    startZaloAlertScheduler();
    // Hóa đơn điện tử: quét hóa đơn kẹt / lỗi tạm thời để phát hành lại (env EINVOICE_WORKER=0 để tắt)
    const { startEInvoiceWorker } = await import('./lib/einvoice/store');
    startEInvoiceWorker();
  }
}
