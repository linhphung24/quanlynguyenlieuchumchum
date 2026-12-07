'use strict';
/**
 * ChumChum Chấm Công — app Windows chạy nền, đọc máy chấm công vân tay ZKTeco trong mạng LAN của tiệm
 * và gửi lượt chấm lên hệ thống (POST /api/hr/device-sync, xác thực bằng khoá máy lấy trên web).
 *
 *  - Tự đồng bộ theo chu kỳ (mặc định 5 phút). Lần đầu gửi toàn bộ lượt trên máy, sau đó chỉ gửi lượt mới
 *    (kèm 2 ngày gối đầu, server tự chống trùng).
 *  - Trang quản lý: http://localhost:8820 (chỉ nghe trên 127.0.0.1).
 *  - Cấu hình + nhật ký nằm cạnh file exe (hoặc thư mục data/ khi chạy bằng node).
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const zk = require('./zk');

const VERSION = '1.0.0';
/** Bản exe: esbuild nhúng ui.html thành chuỗi. Chạy bằng node: đọc file (sửa giao diện không cần build). */
function uiHtml() {
  try {
    return require('./ui.html');
  } catch {
    return fs.readFileSync(path.join(__dirname, 'ui.html'), 'utf8');
  }
}
const IS_SEA = (() => {
  try {
    return require('node:sea').isSea();
  } catch {
    return false;
  }
})();
const DATA_DIR = IS_SEA ? path.dirname(process.execPath) : path.join(__dirname, '..', 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });
const CONFIG_FILE = path.join(DATA_DIR, 'config.json');
const STATE_FILE = path.join(DATA_DIR, 'state.json');
const LOG_FILE = path.join(DATA_DIR, 'cham-cong.log');

// ───────────────────────── Nhật ký ─────────────────────────

function writeLog(level, args) {
  const line = `[${new Date().toISOString()}] ${level} ${args.map((a) => (a instanceof Error ? a.stack || a.message : typeof a === 'object' ? safeJson(a) : String(a))).join(' ')}\n`;
  try {
    if (fs.existsSync(LOG_FILE) && fs.statSync(LOG_FILE).size > 2 * 1024 * 1024) fs.renameSync(LOG_FILE, LOG_FILE + '.1');
    fs.appendFileSync(LOG_FILE, line);
  } catch {
    /* bỏ qua */
  }
  if (!IS_SEA) process.stdout.write(line);
}
function safeJson(o) {
  try {
    return JSON.stringify(o);
  } catch {
    return String(o);
  }
}
const log = (...a) => writeLog('INFO', a);
const logErr = (...a) => writeLog('ERROR', a);
// Thư viện zkteco-js in nhiều dòng ra console → gom vào file nhật ký
console.log = (...a) => writeLog('LIB', a);
console.error = (...a) => writeLog('LIB-ERR', a);
console.warn = (...a) => writeLog('LIB-WARN', a);
process.on('uncaughtException', (e) => logErr('uncaughtException', e));
process.on('unhandledRejection', (e) => logErr('unhandledRejection', e));

// ───────────────────────── Cấu hình + trạng thái ─────────────────────────

const DEFAULT_CONFIG = {
  serverUrl: 'https://kho.chumchumbakery.com',
  deviceKey: '',
  deviceIp: '192.168.88.119',
  devicePort: 8818,
  intervalMinutes: 5,
  timeoutMs: 10000,
  autoSync: true,
  uiPort: 8820,
};

function readJson(file, fallback) {
  try {
    return { ...fallback, ...JSON.parse(fs.readFileSync(file, 'utf8')) };
  } catch {
    return { ...fallback };
  }
}
function writeJson(file, data) {
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
  fs.renameSync(tmp, file);
}

let config = readJson(CONFIG_FILE, DEFAULT_CONFIG);
if (!fs.existsSync(CONFIG_FILE)) writeJson(CONFIG_FILE, config);

/**
 * state.lastLogTime : giờ (trên máy) của lượt mới nhất đã gửi thành công
 * state.history     : 30 lần đồng bộ gần nhất
 * state.device / users / recentLogs : dữ liệu lần đọc máy gần nhất (để xem trên trang quản lý)
 */
let state = readJson(STATE_FILE, { lastLogTime: null, history: [], device: null, users: [], recentLogs: [], server: null });
const saveState = () => {
  try {
    writeJson(STATE_FILE, state);
  } catch (e) {
    logErr('Lưu state lỗi', e);
  }
};

// ───────────────────────── Gọi máy chủ ─────────────────────────

const serverBase = () => String(config.serverUrl || '').trim().replace(/\/+$/, '');

async function callServer(method, body) {
  if (!serverBase()) throw new Error('Chưa nhập địa chỉ máy chủ');
  if (!config.deviceKey) throw new Error('Chưa nhập khoá kết nối (lấy trên web: Nhân sự → Ca làm & Quy định → Máy chấm công)');
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 60_000);
  try {
    const res = await fetch(`${serverBase()}/api/hr/device-sync`, {
      method,
      headers: { 'content-type': 'application/json', 'x-device-key': String(config.deviceKey).trim(), 'user-agent': `ChumChumChamCong/${VERSION}` },
      body: body ? JSON.stringify(body) : undefined,
      signal: ctrl.signal,
    });
    const text = await res.text();
    let data = null;
    try {
      data = JSON.parse(text);
    } catch {
      /* không phải JSON */
    }
    if (!res.ok) throw new Error(data?.error || `Máy chủ trả lỗi HTTP ${res.status}`);
    return data || {};
  } catch (e) {
    if (e.name === 'AbortError') throw new Error('Máy chủ không phản hồi (quá 60 giây)');
    if (e.cause?.code) throw new Error(`Không kết nối được máy chủ (${e.cause.code})`);
    throw e;
  } finally {
    clearTimeout(timer);
  }
}

// ───────────────────────── Đồng bộ ─────────────────────────

const CHUNK = 2000;
const OVERLAP_DAYS = 2;
let running = null;
let progress = '';
let nextRunAt = null;

const shiftDays = (wall, days) => {
  const d = new Date(wall.replace(' ', 'T') + 'Z');
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().replace('T', ' ').slice(0, 19);
};

/**
 * opts.from / opts.to = 'YYYY-MM-DD' → gửi lại các lượt trong khoảng (đồng bộ tay).
 * Không có → gửi lượt mới từ lần trước (lần đầu: toàn bộ).
 */
function runSync(opts = {}) {
  if (running) return running;
  running = doSync(opts).finally(() => {
    running = null;
    progress = '';
  });
  return running;
}

async function doSync(opts) {
  const started = Date.now();
  const entry = {
    at: new Date().toISOString(),
    manual: !!opts.manual,
    ok: false,
    content: opts.from || opts.to ? `Đồng bộ từ ngày ${fmtD(opts.from)} - ${fmtD(opts.to)}` : 'Đọc máy chấm công',
    sent: 0, inRange: 0, total: 0, inserted: 0, durationMs: 0, message: '' };
  try {
    progress = 'Đang kết nối máy chấm công…';
    const { info, users, logs, incomplete, rawCount } = await zk.readAll(config, (p) => (progress = p));
    entry.total = logs.length;
    state.device = { ...info, ip: `${config.deviceIp}:${config.devicePort}`, readAt: new Date().toISOString() };
    state.users = users;
    state.recentLogs = logs.slice(-300).reverse();

    let picked;
    if (opts.from || opts.to) {
      const from = opts.from ? `${opts.from} 00:00:00` : '0000';
      const to = opts.to ? `${opts.to} 23:59:59` : '9999';
      picked = logs.filter((l) => l.time >= from && l.time <= to);
      entry.content = `Đồng bộ từ ngày ${fmtD(opts.from || logs[0]?.time)} - ${fmtD(opts.to || logs[logs.length - 1]?.time)}`;
    } else if (state.lastLogTime) {
      const since = shiftDays(state.lastLogTime, -OVERLAP_DAYS);
      picked = logs.filter((l) => l.time >= since);
      entry.content = `Đồng bộ lượt mới từ ${fmtD(since)}`;
    } else {
      picked = logs;
      entry.content = 'Đồng bộ lần đầu (toàn bộ dữ liệu trên máy)';
    }
    entry.inRange = picked.length;

    progress = 'Đang gửi lên máy chủ…';
    const baseInfo = { ...info, ip: `${config.deviceIp}:${config.devicePort}`, agentVersion: VERSION, host: os.hostname() };
    const status = `Đọc máy OK lúc ${new Date().toLocaleString('vi-VN')}`;
    let inserted = 0;
    let lastResult = null;
    const p = {};
    const addProcessed = (r) => {
      for (const [k, v] of Object.entries(r?.processed || {})) p[k] = (p[k] || 0) + (Number(v) || 0);
    };
    if (!picked.length) {
      lastResult = await callServer('POST', { info: baseInfo, users, logs: [], status });
      addProcessed(lastResult);
    }
    for (let i = 0; i < picked.length; i += CHUNK) {
      const part = picked.slice(i, i + CHUNK);
      progress = `Đang gửi lên máy chủ… ${Math.min(i + CHUNK, picked.length)}/${picked.length}`;
      lastResult = await callServer('POST', { info: baseInfo, users: i === 0 ? users : undefined, logs: part, status });
      inserted += Number(lastResult.inserted) || 0;
      addProcessed(lastResult);
      entry.sent += part.length;
      // Ghi mốc sau từng phần → mất mạng giữa chừng lần sau gửi tiếp. Tải thiếu → không dời mốc (lần sau tải lại)
      const lastTime = part[part.length - 1].time;
      if (!incomplete && !opts.from && !opts.to && (!state.lastLogTime || lastTime > state.lastLogTime)) state.lastLogTime = lastTime;
    }
    if (!incomplete && (opts.from || opts.to) && picked.length) {
      const lastTime = picked[picked.length - 1].time;
      if (!state.lastLogTime || lastTime > state.lastLogTime) state.lastLogTime = lastTime;
    }
    entry.inserted = inserted;
    entry.ok = !incomplete;
    entry.message =
      (incomplete ? `Tải thiếu dữ liệu từ máy (${rawCount}/${info.logCount ?? '?'} lượt) — đã gửi phần tải được, lần sau tải lại · ` : '') +
      `Mới ${inserted} lượt` +
      (p.imported ? ` · ghi công ${p.imported}` : '') +
      (p.unmapped ? ` · ${p.unmapped} lượt chưa gắn nhân viên` : '') +
      (p.skipped ? ` · bỏ qua ${p.skipped}` : '') +
      (p.error ? ` · lỗi ${p.error}` : '');
    state.server = { ok: true, at: new Date().toISOString(), deviceName: lastResult?.deviceName || null, importFrom: lastResult?.importFrom || null };
    log('Đồng bộ xong', entry);
  } catch (e) {
    entry.message = e.message || String(e);
    logErr('Đồng bộ lỗi', e);
    if (/máy chủ|khoá|HTTP/i.test(entry.message)) state.server = { ok: false, at: new Date().toISOString(), error: entry.message };
    // Báo lỗi đọc máy lên web (nếu máy chủ vẫn gọi được)
    if (!/máy chủ|khoá|HTTP/i.test(entry.message)) {
      callServer('POST', { status: `Lỗi lúc ${new Date().toLocaleString('vi-VN')}: ${entry.message}`.slice(0, 480) }).catch(() => undefined);
    }
  } finally {
    entry.durationMs = Date.now() - started;
    state.history = [entry, ...(state.history || [])].slice(0, 30);
    saveState();
  }
  return entry;
}

const fmtD = (s) => (s ? `${s.slice(8, 10)}/${s.slice(5, 7)}/${s.slice(0, 4)}` : '?');

// ───────────────────────── Lịch tự đồng bộ ─────────────────────────

let timer = null;
function schedule(delayMs) {
  if (timer) clearTimeout(timer);
  if (!config.autoSync) {
    nextRunAt = null;
    return;
  }
  const ms = delayMs ?? Math.max(1, Number(config.intervalMinutes) || 5) * 60_000;
  nextRunAt = new Date(Date.now() + ms).toISOString();
  timer = setTimeout(async () => {
    if (config.deviceKey && config.deviceIp) await runSync().catch(() => undefined);
    schedule();
  }, ms);
}

// ───────────────────────── Trang quản lý (localhost) ─────────────────────────

const maskKey = (k) => (k ? `${String(k).slice(0, 6)}…${String(k).slice(-4)}` : '');

function publicStatus() {
  return {
    version: VERSION,
    host: os.hostname(),
    dataDir: DATA_DIR,
    config: { ...config, deviceKey: maskKey(config.deviceKey), hasKey: !!config.deviceKey },
    running: !!running,
    progress,
    nextRunAt,
    lastLogTime: state.lastLogTime,
    device: state.device,
    server: state.server,
    history: state.history || [],
    userCount: (state.users || []).length,
  };
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > 1e6) {
        reject(new Error('Dữ liệu quá lớn'));
        req.destroy();
      } else chunks.push(c);
    });
    req.on('end', () => {
      try {
        resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {});
      } catch {
        reject(new Error('Dữ liệu không hợp lệ'));
      }
    });
    req.on('error', reject);
  });
}

function send(res, status, data, type = 'application/json; charset=utf-8') {
  res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'x-frame-options': 'DENY' });
  res.end(type.startsWith('application/json') ? JSON.stringify(data) : data);
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  try {
    // Chỉ nhận trình duyệt mở đúng localhost (chặn trang web lạ gọi vào qua DNS rebinding)
    const host = String(req.headers.host || '').replace(/:\d+$/, '');
    if (!['localhost', '127.0.0.1'].includes(host)) return send(res, 403, { error: 'forbidden' });

    if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/index.html')) {
      return send(res, 200, uiHtml(), 'text/html; charset=utf-8');
    }
    if (req.method === 'GET' && url.pathname === '/api/status') return send(res, 200, publicStatus());
    if (req.method === 'GET' && url.pathname === '/api/users') return send(res, 200, { users: state.users || [] });
    if (req.method === 'GET' && url.pathname === '/api/logs') return send(res, 200, { logs: state.recentLogs || [] });

    if (req.method === 'POST') {
      // Header tự đặt → trình duyệt bắt buộc hỏi CORS trước (không cho) → trang web lạ không POST vào được
      if (req.headers['x-cc-agent'] !== '1') return send(res, 403, { error: 'forbidden' });
      const body = await readBody(req);
      switch (url.pathname) {
        case '/api/config': {
          const next = { ...config };
          if (typeof body.serverUrl === 'string') next.serverUrl = body.serverUrl.trim().replace(/\/+$/, '');
          if (typeof body.deviceKey === 'string' && body.deviceKey.trim() && !body.deviceKey.includes('…')) next.deviceKey = body.deviceKey.trim();
          if (typeof body.deviceIp === 'string') next.deviceIp = body.deviceIp.trim();
          if (body.devicePort !== undefined) next.devicePort = Math.max(1, Math.min(65535, Number(body.devicePort) || 4370));
          if (body.intervalMinutes !== undefined) next.intervalMinutes = Math.max(1, Math.min(1440, Number(body.intervalMinutes) || 5));
          if (body.timeoutMs !== undefined) next.timeoutMs = Math.max(3000, Math.min(60000, Number(body.timeoutMs) || 10000));
          if (body.autoSync !== undefined) next.autoSync = !!body.autoSync;
          const keyChanged = next.deviceKey !== config.deviceKey || next.serverUrl !== config.serverUrl;
          const deviceChanged = next.deviceIp !== config.deviceIp || Number(next.devicePort) !== Number(config.devicePort);
          config = next;
          writeJson(CONFIG_FILE, config);
          // Đổi máy chủ / máy chấm công → lần sau gửi lại toàn bộ (server tự chống trùng)
          if (keyChanged || deviceChanged) {
            state.lastLogTime = null;
            saveState();
          }
          schedule(10_000);
          log('Đã lưu cấu hình', { ...config, deviceKey: maskKey(config.deviceKey) });
          return send(res, 200, publicStatus());
        }
        case '/api/test-device': {
          const cfg = { ...config, ...pickDevice(body) };
          const info = await zk.testDevice(cfg);
          return send(res, 200, { info });
        }
        case '/api/test-server': {
          const r = await callServer('GET');
          state.server = { ok: true, at: new Date().toISOString(), deviceName: r.deviceName, importFrom: r.importFrom };
          saveState();
          return send(res, 200, r);
        }
        case '/api/sync': {
          if (running) return send(res, 409, { error: 'Đang đồng bộ, đợi chút…' });
          const from = /^\d{4}-\d{2}-\d{2}$/.test(body.from || '') ? body.from : null;
          const to = /^\d{4}-\d{2}-\d{2}$/.test(body.to || '') ? body.to : null;
          runSync({ from, to, manual: true }).catch(() => undefined);
          return send(res, 200, { started: true });
        }
        case '/api/resend-all': {
          if (running) return send(res, 409, { error: 'Đang đồng bộ, đợi chút…' });
          state.lastLogTime = null;
          saveState();
          runSync({ manual: true }).catch(() => undefined);
          return send(res, 200, { started: true });
        }
        case '/api/voice': {
          await zk.voiceTest(config);
          return send(res, 200, { ok: true });
        }
        case '/api/set-clock': {
          const t = await zk.syncClock(config);
          if (state.device) state.device.deviceTime = t;
          saveState();
          return send(res, 200, { deviceTime: t });
        }
        default:
          return send(res, 404, { error: 'not found' });
      }
    }
    return send(res, 404, { error: 'not found' });
  } catch (e) {
    logErr('UI', url.pathname, e);
    return send(res, 400, { error: e.message || String(e) });
  }
});

function pickDevice(body) {
  const o = {};
  if (typeof body.deviceIp === 'string' && body.deviceIp.trim()) o.deviceIp = body.deviceIp.trim();
  if (body.devicePort) o.devicePort = Number(body.devicePort);
  return o;
}

// ───────────────────────── Cửa sổ giao diện ─────────────────────────

/** Có người dùng ngồi trước máy (không phải chạy nền dưới tài khoản SYSTEM của Task Scheduler). */
const isInteractive = () => !!process.env.SESSIONNAME && !/\$$/.test(process.env.USERNAME || '');

/** Mở trang quản lý thành cửa sổ riêng (Edge / Chrome chế độ app, không thanh địa chỉ); không có thì trình duyệt mặc định. */
function openWindow() {
  const url = `http://localhost:${config.uiPort}/`;
  const { spawn } = require('child_process');
  const pf = [process.env['ProgramFiles(x86)'], process.env.ProgramFiles, process.env.LOCALAPPDATA].filter(Boolean);
  const candidates = [];
  for (const base of pf) {
    candidates.push(path.join(base, 'Microsoft', 'Edge', 'Application', 'msedge.exe'));
    candidates.push(path.join(base, 'Google', 'Chrome', 'Application', 'chrome.exe'));
  }
  const browser = candidates.find((f) => fs.existsSync(f));
  try {
    if (browser) {
      spawn(browser, [`--app=${url}`, '--window-size=1200,820'], { detached: true, stdio: 'ignore' }).unref();
    } else {
      spawn('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
    }
  } catch (e) {
    logErr('Mở cửa sổ lỗi', e);
  }
}

server.on('error', (e) => {
  if (e.code === 'EADDRINUSE') {
    // App đã chạy nền (Task Scheduler) → lần bấm mở này chỉ hiện cửa sổ giao diện rồi thoát
    if (isInteractive()) {
      openWindow();
      setTimeout(() => process.exit(0), 1500);
      return;
    }
    logErr(`Cổng ${config.uiPort} đang bận — app đã chạy ở nơi khác? Thoát.`);
    process.exit(1);
  }
  logErr('HTTP server', e);
});

server.listen(Number(config.uiPort) || 8820, '127.0.0.1', () => {
  log(`ChumChum Chấm Công v${VERSION} đang chạy — trang quản lý http://localhost:${config.uiPort} · dữ liệu ${DATA_DIR}`);
  schedule(15_000);
  if (process.argv.includes('--open') || (IS_SEA && isInteractive() && !process.argv.includes('--background'))) openWindow();
});
