#!/usr/bin/env node
/**
 * Nén lại ảnh CŨ trong thư mục tệp tải lên (chumchum-uploads/chat) để giải phóng ổ đĩa.
 * Ảnh mới tải lên đã được server tự nén (src/lib/imageCompress.ts) — script này chỉ cần chạy 1 lần.
 *
 * GIỮ NGUYÊN tên tệp + định dạng (đường dẫn ảnh đã lưu trong CSDL): JPG → JPG, PNG → PNG, WebP → WebP.
 * Chỉ ghi đè khi bản nén nhỏ hơn ≥ 10%. Ghi ra tệp tạm rồi đổi tên → không bao giờ để tệp dở dang.
 * Xoay ảnh theo EXIF rồi bỏ metadata (kể cả toạ độ GPS).
 *
 * Chạy TRÊN VPS (cần sharp bản Linux ở /opt/chumchum-tools — deploy script tự cài):
 *   NODE_PATH=/opt/chumchum-tools/node_modules node scripts/compress_uploads.js --dir /var/www/chumchum-test-uploads/chat
 *   ... thêm --apply để ghi thật
 *
 * Tuỳ chọn:
 *   --dir <thư mục>     mặc định env CHAT_UPLOAD_DIR hoặc ../chumchum-uploads/chat
 *   --apply             ghi đè (không có = chỉ xem trước, không sửa gì)
 *   --max-side <px>     cạnh dài tối đa, mặc định 1920
 *   --quality <1-100>   chất lượng JPEG/WebP, mặc định 80
 *   --min-kb <KB>       bỏ qua ảnh nhỏ hơn mức này (khi không cần thu nhỏ), mặc định 300
 *   --older-than <ngày> chỉ nén tệp cũ hơn N ngày (mặc định 0 = tất cả)
 */
const fs = require('fs/promises');
const path = require('path');

function arg(name, def) {
  const i = process.argv.indexOf(`--${name}`);
  if (i < 0) return def;
  const v = process.argv[i + 1];
  return v === undefined || v.startsWith('--') ? true : v;
}

const APPLY = process.argv.includes('--apply');
const DIR = path.resolve(String(arg('dir', process.env.CHAT_UPLOAD_DIR || path.resolve(process.cwd(), '..', 'chumchum-uploads', 'chat'))));
const MAX_SIDE = Math.max(200, Number(arg('max-side', 1920)) || 1920);
const QUALITY = Math.min(95, Math.max(40, Number(arg('quality', 80)) || 80));
const MIN_BYTES = Math.max(0, Number(arg('min-kb', 300)) || 0) * 1024;
const OLDER_DAYS = Math.max(0, Number(arg('older-than', 0)) || 0);

// Tên tệp do saveUpload sinh: <thời gian base36>-<32 hex>.<ext>
const ID_RE = /^[a-z0-9]{4,12}-[a-f0-9]{32}\.(jpe?g|png|webp)$/i;

function loadSharp() {
  for (const id of [process.env.SHARP_PATH, 'sharp', '/opt/chumchum-tools/node_modules/sharp'].filter(Boolean)) {
    try {
      const s = require(id);
      s.cache(false);
      s.concurrency(1);
      return s;
    } catch {}
  }
  console.error(
    '❌ Không nạp được sharp. Cài 1 lần:\n' +
      '  mkdir -p /opt/chumchum-tools && cd /opt/chumchum-tools && (test -f package.json || npm init -y >/dev/null) && npm i sharp@0.33.5\n' +
      'rồi chạy kèm NODE_PATH=/opt/chumchum-tools/node_modules'
  );
  process.exit(1);
}

const fmtMB = (b) => `${(b / 1024 / 1024).toFixed(1)} MB`;

async function main() {
  const sharp = loadSharp();
  let names;
  try {
    names = await fs.readdir(DIR);
  } catch (e) {
    console.error(`❌ Không đọc được thư mục ${DIR}: ${e.message}`);
    process.exit(1);
  }
  const files = names.filter((n) => ID_RE.test(n));
  console.log(`${APPLY ? '🔧 GHI THẬT' : '👀 XEM TRƯỚC (thêm --apply để ghi)'} — ${DIR}`);
  console.log(`   ${files.length} ảnh JPG/PNG/WebP · cạnh dài ≤ ${MAX_SIDE}px · chất lượng ${QUALITY}\n`);

  const cutoff = Date.now() - OLDER_DAYS * 86400000;
  let scanned = 0, changed = 0, skipped = 0, failed = 0, before = 0, after = 0;

  for (const name of files) {
    const full = path.join(DIR, name);
    scanned++;
    try {
      const st = await fs.stat(full);
      if (!st.isFile()) continue;
      if (OLDER_DAYS && st.mtimeMs > cutoff) { skipped++; continue; }
      const data = await fs.readFile(full);
      const meta = await sharp(data, { failOn: 'none' }).metadata();
      if (!meta.width || !meta.height || (meta.pages || 1) > 1) { skipped++; continue; }
      const needResize = Math.max(meta.width, meta.height) > MAX_SIDE;
      if (!needResize && data.length < MIN_BYTES) { skipped++; continue; }

      const ext = path.extname(name).slice(1).toLowerCase();
      let img = sharp(data, { failOn: 'none' }).rotate();
      if (needResize) img = img.resize({ width: MAX_SIDE, height: MAX_SIDE, fit: 'inside', withoutEnlargement: true });
      if (ext === 'png') img = img.png({ compressionLevel: 9, effort: 7 });
      else if (ext === 'webp') img = img.webp({ quality: QUALITY });
      else img = img.jpeg({ quality: QUALITY, mozjpeg: true });
      const out = await img.toBuffer();

      if (out.length > data.length * 0.9) { skipped++; continue; }
      before += data.length;
      after += out.length;
      changed++;
      if (APPLY) {
        const tmp = `${full}.tmp-${process.pid}`;
        await fs.writeFile(tmp, out);
        await fs.rename(tmp, full);
      }
    } catch (e) {
      failed++;
      console.warn(`  ⚠ ${name}: ${e.message}`);
    }
    if (scanned % 200 === 0) {
      console.log(`  … ${scanned}/${files.length} · nén được ${changed} ảnh · tiết kiệm ${fmtMB(before - after)}`);
    }
  }

  console.log('\n===== KẾT QUẢ =====');
  console.log(`Đã quét:        ${scanned}`);
  console.log(`${APPLY ? 'Đã nén' : 'Sẽ nén'}:         ${changed}  (${fmtMB(before)} → ${fmtMB(after)})`);
  console.log(`Tiết kiệm:      ${fmtMB(before - after)}${before ? ` (${Math.round((1 - after / before) * 100)}%)` : ''}`);
  console.log(`Giữ nguyên:     ${skipped}`);
  if (failed) console.log(`Lỗi (giữ gốc):  ${failed}`);
  if (!APPLY && changed) console.log('\n→ Chạy lại kèm --apply để ghi.');
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
