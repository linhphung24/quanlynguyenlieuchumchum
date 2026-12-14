'use strict';
/**
 * ChumChum In Tem — app Windows chạy nền trên máy quầy, nhận lệnh in tem mã vạch từ trang web
 * (POS → In tem mã vạch) và in thẳng ra máy in tem, KHÔNG qua hộp thoại in của trình duyệt
 * (không lề, không đầu/chân trang, không phụ thuộc khổ giấy Chrome chọn).
 *
 *  - Nghe http://127.0.0.1:8821 (chỉ máy này). Trang web gọi POST /api/print với ảnh tem 1-bit đã vẽ sẵn.
 *  - Chỉ nhận lệnh từ trang của tiệm (*.chumchumbakery.com, localhost:3000 khi phát triển) — kiểm tra Origin + CORS.
 *  - Trang quản lý: http://localhost:8821 (chọn máy in, chế độ in, in tem thử căn chỉnh).
 *  - Cấu hình + nhật ký nằm cạnh file exe (hoặc thư mục data/ khi chạy bằng node).
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const printer = require('./printer');
const label = require('./label');

const VERSION = '1.0.0';
const APP_ID = 'chumchum-in-tem';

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
const LOG_FILE = path.join(DATA_DIR, 'in-tem.log');

// ───────────────────────── Nhật ký ─────────────────────────

function writeLog(level, args) {
  const line = `[${new Date().toISOString()}] ${level} ${args
    .map((a) => (a instanceof Error ? a.stack || a.message : typeof a === 'object' ? safeJson(a) : String(a)))
    .join(' ')}\n`;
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
process.on('uncaughtException', (e) => logErr('uncaughtException', e));
process.on('unhandledRejection', (e) => logErr('unhandledRejection', e));

// ───────────────────────── Cấu hình ─────────────────────────

const DEFAULT_CONFIG = {
  printer: '',
  /** tspl = gửi lệnh thẳng (khuyên dùng cho máy in tem) · driver = vẽ qua driver Windows */
  mode: 'tspl',
  gapMm: 2,
  density: 8,
  speed: 4,
  direction: 1,
  invert: false,
  refX: 0,
  refY: 0,
  /** Khổ tem cho tem thử (lệnh in từ web luôn mang khổ tem của mẫu) */
  testWidthMm: 37.5,
  testHeightMm: 30,
  testDpi: 203,
  extraOrigins: [],
  uiPort: 8821,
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

// ───────────────────────── Hàng đợi in ─────────────────────────

let queue = Promise.resolve();
let busy = 0;
const history = []; // 50 lệnh gần nhất

function enqueue(fn) {
  busy++;
  const p = queue.then(fn, fn);
  queue = p.catch(() => undefined).finally(() => busy--);
  return p;
}

async function doPrint(job, source) {
  const started = Date.now();
  const entry = { at: new Date().toISOString(), source, labels: 0, copies: 0, ok: false, message: '', ms: 0 };
  try {
    if (!config.printer) throw new Error('Chưa chọn máy in tem — mở app "ChumChum In Tem" để chọn');
    const widthMm = Number(job.widthMm);
    const heightMm = Number(job.heightMm);
    const dpi = Number(job.dpi) || 203;
    if (!(widthMm >= 10 && widthMm <= 200 && heightMm >= 10 && heightMm <= 400)) throw new Error('Khổ tem không hợp lệ');
    if (!Array.isArray(job.labels) || !job.labels.length) throw new Error('Không có tem nào để in');
    if (job.labels.length > 1000) throw new Error('Quá nhiều tem trong 1 lệnh');
    const labels = job.labels.map(label.validateLabel);
    entry.labels = labels.length;
    entry.copies = labels.reduce((s, l) => s + l.copies, 0);
    if (entry.copies > 2000) throw new Error('Tối đa 2000 tem mỗi lần in');

    if (config.mode === 'driver') {
      const bmps = labels.map((l) => ({ data: label.buildBmp(l, dpi), copies: l.copies }));
      await printer.printDriver(config.printer, widthMm, heightMm, bmps);
    } else {
      const bytes = label.buildTspl(labels, { widthMm, heightMm }, config);
      await printer.printRaw(config.printer, bytes);
    }
    entry.ok = true;
    entry.message = `Đã gửi ${entry.copies} tem tới ${config.printer}`;
    log('In xong', entry);
  } catch (e) {
    entry.message = e.message || String(e);
    logErr('In lỗi', entry.message);
  } finally {
    entry.ms = Date.now() - started;
    history.unshift(entry);
    history.length = Math.min(history.length, 50);
  }
  return entry;
}

// ───────────────────────── HTTP ─────────────────────────

const SHOP_ORIGIN = /^https:\/\/([a-z0-9-]+\.)*chumchumbakery\.com$/i;
const DEV_ORIGIN = /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/i;
function originAllowed(origin) {
  if (!origin) return false;
  if (SHOP_ORIGIN.test(origin) || DEV_ORIGIN.test(origin)) return true;
  return (config.extraOrigins || []).some((o) => String(o).trim().replace(/\/+$/, '').toLowerCase() === origin.toLowerCase());
}

function corsHeaders(req) {
  const origin = String(req.headers.origin || '');
  if (!originAllowed(origin)) return {};
  return {
    'access-control-allow-origin': origin,
    'access-control-allow-methods': 'GET, POST, OPTIONS',
    'access-control-allow-headers': 'content-type',
    'access-control-allow-private-network': 'true',
    'access-control-max-age': '600',
    vary: 'Origin',
  };
}

function send(req, res, status, data, type = 'application/json; charset=utf-8') {
  res.writeHead(status, {
    'content-type': type,
    'cache-control': 'no-store',
    'x-content-type-options': 'nosniff',
    ...corsHeaders(req),
  });
  res.end(type.startsWith('application/json') ? JSON.stringify(data) : data);
}

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > limit) {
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

function publicStatus() {
  return {
    app: APP_ID,
    version: VERSION,
    host: os.hostname(),
    dataDir: DATA_DIR,
    printer: config.printer,
    mode: config.mode,
    ready: !!config.printer,
    busy,
    config,
    history,
  };
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://localhost');
  try {
    // Chặn DNS rebinding: chỉ nhận khi trình duyệt gọi đúng localhost / 127.0.0.1
    const host = String(req.headers.host || '').replace(/:\d+$/, '');
    if (!['localhost', '127.0.0.1'].includes(host)) return send(req, res, 403, { error: 'forbidden' });

    const origin = req.headers.origin ? String(req.headers.origin) : '';
    const selfOrigin = /^http:\/\/(localhost|127\.0\.0\.1):\d+$/i.test(origin) && origin.endsWith(`:${config.uiPort}`);

    if (req.method === 'OPTIONS') {
      if (!originAllowed(origin)) return send(req, res, 403, { error: 'origin not allowed' });
      res.writeHead(204, corsHeaders(req));
      return res.end();
    }

    // ── API cho trang web của tiệm (CORS) ──
    if (url.pathname === '/api/ping' && req.method === 'GET') {
      if (origin && !originAllowed(origin)) return send(req, res, 403, { error: 'origin not allowed' });
      return send(req, res, 200, { app: APP_ID, version: VERSION, printer: config.printer, mode: config.mode, ready: !!config.printer, busy });
    }
    if (url.pathname === '/api/print' && req.method === 'POST') {
      if (!originAllowed(origin)) return send(req, res, 403, { error: 'Trang này không được phép gửi lệnh in' });
      if (!String(req.headers['content-type'] || '').includes('application/json')) return send(req, res, 415, { error: 'content-type' });
      const body = await readBody(req, 32 * 1024 * 1024);
      const r = await enqueue(() => doPrint(body, origin));
      return send(req, res, r.ok ? 200 : 400, r.ok ? { ok: true, printed: r.copies, message: r.message } : { error: r.message });
    }

    // ── Trang quản lý (chỉ chính app, không qua CORS) ──
    if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/index.html')) {
      return send(req, res, 200, uiHtml(), 'text/html; charset=utf-8');
    }
    if (req.method === 'GET' && url.pathname === '/api/status') return send(req, res, 200, publicStatus());
    if (req.method === 'GET' && url.pathname === '/api/printers') {
      return send(req, res, 200, { printers: await printer.listPrinters() });
    }
    if (req.method === 'POST') {
      // Header tự đặt + không trả CORS cho trang lạ → trang web khác không gọi được các lệnh quản lý
      if (req.headers['x-cc-agent'] !== '1' || (origin && !selfOrigin)) return send(req, res, 403, { error: 'forbidden' });
      const body = await readBody(req, 1e6);
      switch (url.pathname) {
        case '/api/config': {
          const n = { ...config };
          if (typeof body.printer === 'string') n.printer = body.printer;
          if (body.mode === 'tspl' || body.mode === 'driver') n.mode = body.mode;
          const num = (k, min, max) => {
            if (body[k] === undefined || body[k] === '') return;
            const v = Number(body[k]);
            if (Number.isFinite(v)) n[k] = Math.max(min, Math.min(max, v));
          };
          num('gapMm', 0, 20);
          num('density', 0, 15);
          num('speed', 1, 6);
          num('refX', 0, 400);
          num('refY', 0, 400);
          num('testWidthMm', 10, 200);
          num('testHeightMm', 10, 400);
          num('testDpi', 150, 600);
          if (body.direction !== undefined) n.direction = Number(body.direction) ? 1 : 0;
          if (body.invert !== undefined) n.invert = !!body.invert;
          if (Array.isArray(body.extraOrigins)) n.extraOrigins = body.extraOrigins.map((s) => String(s).trim()).filter(Boolean).slice(0, 10);
          config = n;
          writeJson(CONFIG_FILE, config);
          log('Đã lưu cấu hình', config);
          return send(req, res, 200, publicStatus());
        }
        case '/api/test': {
          const t = label.testLabel(Number(config.testWidthMm) || 37.5, Number(config.testHeightMm) || 30, Number(config.testDpi) || 203);
          const job = {
            widthMm: config.testWidthMm,
            heightMm: config.testHeightMm,
            dpi: config.testDpi,
            labels: [{ w: t.w, h: t.h, data: t.data.toString('base64'), copies: Math.max(1, Math.min(5, Number(body.copies) || 1)) }],
          };
          const r = await enqueue(() => doPrint(job, 'Tem thử'));
          return send(req, res, r.ok ? 200 : 400, r.ok ? r : { error: r.message });
        }
        default:
          return send(req, res, 404, { error: 'not found' });
      }
    }
    return send(req, res, 404, { error: 'not found' });
  } catch (e) {
    logErr('HTTP', url.pathname, e);
    return send(req, res, 400, { error: e.message || String(e) });
  }
});

// ───────────────────────── Cửa sổ giao diện ─────────────────────────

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
    if (browser) spawn(browser, [`--app=${url}`, '--window-size=1000,780'], { detached: true, stdio: 'ignore' }).unref();
    else spawn('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
  } catch (e) {
    logErr('Mở cửa sổ lỗi', e);
  }
}

server.on('error', (e) => {
  if (e.code === 'EADDRINUSE') {
    // App đã chạy nền → lần bấm mở này chỉ hiện cửa sổ quản lý rồi thoát
    if (!process.argv.includes('--background')) {
      openWindow();
      setTimeout(() => process.exit(0), 1500);
      return;
    }
    logErr(`Cổng ${config.uiPort} đang bận — app đã chạy? Thoát.`);
    process.exit(1);
  }
  logErr('HTTP server', e);
});

server.listen(Number(config.uiPort) || 8821, '127.0.0.1', () => {
  log(`ChumChum In Tem v${VERSION} đang chạy — http://localhost:${config.uiPort} · máy in: ${config.printer || '(chưa chọn)'} · ${config.mode}`);
  if (process.argv.includes('--open') || (IS_SEA && !process.argv.includes('--background'))) openWindow();
});
