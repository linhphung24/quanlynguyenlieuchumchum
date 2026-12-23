import { defineConfig, devices } from '@playwright/test';

/**
 * Test giao diện (e2e). Chạy: npm run test:e2e
 *
 * AN TOÀN: .env.local trỏ vào CSDL THẬT, nên server test luôn bị ép sang CSDL thử nghiệm
 * và tắt mọi tác vụ nền (phiên Zalo cá nhân, lịch gửi Zalo, phát hành hóa đơn điện tử).
 * Biến đặt ở webServer.env được Next.js ưu tiên hơn .env.local.
 */
const PORT = 3100;
const TEST_DB = process.env.E2E_DATABASE || 'ChumChumDB_Test';
if (!/test/i.test(TEST_DB)) {
  throw new Error(`E2E_DATABASE="${TEST_DB}" không phải CSDL thử nghiệm (tên phải có chữ "test").`);
}

export default defineConfig({
  testDir: './e2e',
  // Next dev biên dịch từng trang ở lần mở đầu tiên → cần chờ lâu hơn mặc định
  timeout: 60_000,
  expect: { timeout: 15_000 },
  workers: 2,
  forbidOnly: !!process.env.CI,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: `http://localhost:${PORT}`,
    locale: 'vi-VN',
    timezoneId: 'Asia/Ho_Chi_Minh',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: `npx next dev -p ${PORT}`,
    url: `http://localhost:${PORT}`,
    timeout: 120_000,
    // Không dùng lại server đang chạy sẵn: server đó có thể đang nối CSDL thật
    reuseExistingServer: false,
    env: {
      MSSQL_DATABASE: TEST_DB,
      CHAT_DISABLE_ZALO_PERSONAL: '1',
      ZALO_ALERT_SCHEDULER: '0',
      EINVOICE_WORKER: '0',
      MEINVOICE_CLIENT_ID: '',
      MEINVOICE_CLIENT_SECRET: '',
      MEINVOICE_TAXCODE: '',
      MEINVOICE_USERNAME: '',
      MEINVOICE_PASSWORD: '',
      FCM_SERVICE_ACCOUNT_FILE: '',
    },
  },
});
