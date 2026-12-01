/**
 * Dự phòng cho bộ hẹn giờ trong server (src/lib/zaloAlertScheduler.ts): gọi API gửi theo lịch.
 * Server tự kiểm tra các giờ gửi cấu hình trên trang "Thông báo Zalo tồn kho" và chống gửi trùng,
 * nên cron chạy dày (5 phút/lần) chỉ gửi đúng giờ, mỗi mốc 1 lần.
 *
 * Lệnh Crontab (mỗi 5 phút — xem deploy_vps.sh bước 6):
 *   "*\/5 * * * *" /usr/bin/node /var/www/chumchum-web/scripts/cron_zalo_low_stock.js >> /var/log/chumchum_zalo_cron.log 2>&1
 */

const http = require('http');

const PORT = process.env.PORT || 3005;
const HOST = '127.0.0.1';

async function sendDailyAlert() {
  const timestamp = new Date().toISOString();
  console.log(`[${timestamp}] [CRON] Kiểm tra lịch gửi thông báo Zalo tồn kho tối thiểu...`);

  // GET ?cron=1 là đường công khai duy nhất của API này (middleware): chỉ gửi khi tới giờ + chưa gửi mốc đó
  const options = {
    hostname: HOST,
    port: PORT,
    path: '/api/alerts/zalo/send?cron=1',
    method: 'GET',
    timeout: 60000, // 60s timeout
  };

  return new Promise((resolve, reject) => {
    const req = http.request(options, (res) => {
      let data = '';
      res.on('data', (chunk) => {
        data += chunk;
      });
      res.on('end', () => {
        try {
          const json = JSON.parse(data);
          console.log(`[${new Date().toISOString()}] Kết quả phản hồi:`, json);
          resolve(json);
        } catch (e) {
          console.log(`[${new Date().toISOString()}] Phản hồi text (Status ${res.statusCode}):`, data);
          resolve(data);
        }
      });
    });

    req.on('error', (err) => {
      console.error(`[${new Date().toISOString()}] Lỗi kết nối đến server cổng ${PORT}:`, err.message);
      reject(err);
    });

    req.on('timeout', () => {
      req.destroy();
      console.error(`[${new Date().toISOString()}] Request timeout sau 60 giây.`);
      reject(new Error('Request timeout'));
    });

    req.end();
  });
}

sendDailyAlert()
  .then(() => {
    console.log(`[${new Date().toISOString()}] Hoàn thành tác vụ cron gửi thông báo Zalo.`);
    process.exit(0);
  })
  .catch((err) => {
    console.error(`[${new Date().toISOString()}] Tác vụ cron thất bại:`, err.message);
    process.exit(1);
  });
