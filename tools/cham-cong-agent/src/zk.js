'use strict';
/**
 * Đọc máy chấm công ZKTeco (giao thức TCP/UDP của ZK, không cần SDK zkemkeeper) qua thư viện zkteco-js.
 * Thư viện đổi giờ trên máy thành Date theo múi giờ của MÁY TÍNH → lấy lại bằng getFullYear/getHours...
 * (giờ treo tường) nên kết quả đúng giờ trên máy chấm công dù máy tính đặt múi giờ nào.
 */
const Zkteco = require('zkteco-js');

const pad = (n) => String(n).padStart(2, '0');

/** Date (do thư viện tạo theo giờ máy tính) → 'YYYY-MM-DD HH:mm:ss' đúng như hiện trên máy chấm công. */
function wallStr(d) {
  if (!(d instanceof Date) || Number.isNaN(d.getTime())) return null;
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

/** Giờ Việt Nam hiện tại dạng Date có giờ máy tính = giờ VN (để ghi vào máy chấm công). */
function vnNowAsLocal() {
  const v = new Date(Date.now() + 7 * 3600_000);
  return new Date(v.getUTCFullYear(), v.getUTCMonth(), v.getUTCDate(), v.getUTCHours(), v.getUTCMinutes(), v.getUTCSeconds());
}

const clean = (s) => String(s ?? '').replace(/\u0000/g, '').trim();

/** Mở kết nối, chạy `fn(dev)`, luôn ngắt kết nối (máy ZK thường chỉ cho 1 kết nối cùng lúc). */
async function withDevice(cfg, fn) {
  const dev = new Zkteco(cfg.deviceIp, Number(cfg.devicePort) || 4370, Number(cfg.timeoutMs) || 10000, 5200);
  try {
    await dev.createSocket();
  } catch (e) {
    throw new Error(`Không kết nối được máy chấm công ${cfg.deviceIp}:${cfg.devicePort} — ${errText(e)}`);
  }
  try {
    return await fn(dev);
  } catch (e) {
    throw new Error(`Lỗi đọc máy chấm công — ${errText(e)}`);
  } finally {
    try {
      await dev.disconnect();
    } catch {
      /* bỏ qua */
    }
  }
}

function errText(e) {
  if (!e) return 'lỗi không rõ';
  // Lỗi của zkteco-js bọc nhiều lớp { err, ip, command }
  let inner = e;
  for (let i = 0; i < 6 && inner && typeof inner === 'object' && inner.err; i++) inner = inner.err;
  const msg = typeof inner?.message === 'string' && inner.message ? inner.message : typeof inner === 'string' ? inner : 'lỗi không rõ';
  const code = inner?.code;
  if (code === 'ECONNREFUSED') return 'máy từ chối kết nối (sai cổng?)';
  if (code === 'ECONNRESET') return 'kết nối bị ngắt — phần mềm khác (vd HappyTime) đang kết nối máy, thử lại sau';
  if (code === 'EHOSTUNREACH' || code === 'ENETUNREACH') return 'không tới được địa chỉ IP (kiểm tra mạng / IP máy)';
  if (/TIMEOUT/i.test(msg) || code === 'ETIMEDOUT') return 'hết thời gian chờ (máy tắt, sai IP hoặc đang bận với phần mềm khác)';
  return msg;
}

async function safe(p, fallback = null) {
  try {
    return await p;
  } catch {
    return fallback;
  }
}

/** Thông tin máy (không tải danh sách). */
async function readInfo(dev) {
  const counts = await safe(dev.getInfo(), {});
  const time = await safe(dev.getTime());
  return {
    model: clean(await safe(dev.getPlatform(), '')) || clean(await safe(dev.getDeviceName(), '')),
    serial: clean(await safe(dev.getSerialNumber(), '')),
    firmware: clean(await safe(dev.getFirmware(), '')),
    userCount: Number.isFinite(counts?.userCounts) ? counts.userCounts : null,
    logCount: Number.isFinite(counts?.logCounts) ? counts.logCounts : null,
    logCapacity: Number.isFinite(counts?.logCapacity) ? counts.logCapacity : null,
    deviceTime: time ? wallStr(time) : null,
  };
}

/** Đọc toàn bộ: thông tin máy + mã chấm công + lượt chấm. */
async function readAll(cfg, onProgress) {
  return withDevice(cfg, async (dev) => {
    const info = await readInfo(dev);
    onProgress?.('Đang tải danh sách mã chấm công…');
    const usersRes = await dev.getUsers();
    const users = (usersRes?.data || [])
      .map((u) => ({
        uid: u.uid,
        userId: clean(u.userId),
        name: clean(u.name),
        role: Number(u.role) || 0,
        cardno: Number(u.cardno) || 0,
        hasPassword: !!clean(u.password),
      }))
      .filter((u) => u.userId);
    onProgress?.('Đang tải lượt chấm công…');
    const attRes = await dev.getAttendances((cur, total) => {
      if (total) onProgress?.(`Đang tải lượt chấm công… ${Math.round((cur / total) * 100)}%`);
    });
    const raw = attRes?.data || [];
    // Thư viện hết giờ giữa chừng vẫn trả phần đã tải (không báo lỗi) → so với số lượt máy báo
    const incomplete = !!attRes?.err || (Number.isFinite(info.logCount) && raw.length < info.logCount);
    const logs = [];
    for (const r of raw) {
      const t = wallStr(new Date(r.record_time));
      const userId = clean(r.user_id);
      if (!t || !userId) continue;
      logs.push({ userId, time: t, type: Number(r.type) || 0, state: Number(r.state) || 0 });
    }
    logs.sort((a, b) => (a.time < b.time ? -1 : a.time > b.time ? 1 : 0));
    return { info, users, logs, incomplete, rawCount: raw.length };
  });
}

async function testDevice(cfg) {
  return withDevice(cfg, (dev) => readInfo(dev));
}

async function voiceTest(cfg) {
  return withDevice(cfg, (dev) => dev.voiceTest());
}

/** Chỉnh giờ máy chấm công theo giờ Việt Nam của máy tính. */
async function syncClock(cfg) {
  return withDevice(cfg, async (dev) => {
    await dev.setTime(vnNowAsLocal());
    const t = await safe(dev.getTime());
    return t ? wallStr(t) : null;
  });
}

module.exports = { readAll, testDevice, voiceTest, syncClock, errText, wallStr, vnNowAsLocal };
