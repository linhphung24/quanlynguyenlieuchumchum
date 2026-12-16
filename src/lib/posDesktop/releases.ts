/**
 * Bản phát hành app máy POS Windows ("ChumChum POS", desktop/pos) cho tính năng tự cập nhật.
 * Lưu trên đĩa server (NGOÀI thư mục app vì deploy xoá sạch): env POS_UPDATE_DIR, mặc định thư mục
 * `pos-desktop` cạnh thư mục tệp chat (bản test có CHAT_UPLOAD_DIR riêng → bản phát hành riêng).
 *   latest.json  — { version, notes, pubDate, file, signature, size, sha256 }
 *   ChumChumPOS_<version>_x64-setup.exe — bộ cài NSIS (đã ký bằng khoá updater, chữ ký nằm trong latest.json)
 */
import crypto from 'crypto';
import fs from 'fs/promises';
import path from 'path';
import { uploadDir } from '@/lib/chat/files';

export type PosRelease = {
  version: string;
  notes: string;
  pubDate: string;
  file: string;
  signature: string;
  size: number;
  sha256: string;
};

const KEEP_FILES = 3;
export const MAX_INSTALLER_BYTES = 150 * 1024 * 1024;

export function releaseDir() {
  return process.env.POS_UPDATE_DIR || path.join(path.dirname(uploadDir()), 'pos-desktop');
}

const VERSION_RE = /^\d+\.\d+\.\d+$/;
export const FILE_RE = /^ChumChumPOS_\d+\.\d+\.\d+_x64-setup\.exe$/;

export function isValidVersion(v: string) {
  return VERSION_RE.test(v);
}

/** So 2 phiên bản x.y.z: >0 nếu a mới hơn b */
export function compareVersion(a: string, b: string): number {
  const pa = a.replace(/^v/, '').split(/[.+-]/).map((x) => parseInt(x, 10) || 0);
  const pb = b.replace(/^v/, '').split(/[.+-]/).map((x) => parseInt(x, 10) || 0);
  for (let i = 0; i < 3; i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d) return d;
  }
  return 0;
}

export async function getLatest(): Promise<PosRelease | null> {
  try {
    const r = JSON.parse(await fs.readFile(path.join(releaseDir(), 'latest.json'), 'utf8')) as PosRelease;
    if (!r?.version || !r.file || !r.signature || !FILE_RE.test(r.file)) return null;
    return r;
  } catch {
    return null;
  }
}

export async function saveRelease(input: { version: string; notes: string; signature: string; data: Buffer }): Promise<PosRelease> {
  const version = input.version.trim().replace(/^v/, '');
  if (!isValidVersion(version)) throw new Error('Phiên bản phải dạng x.y.z');
  const signature = input.signature.trim();
  if (!signature || signature.length > 4096) throw new Error('Thiếu chữ ký (.sig) của bộ cài');
  if (input.data.length < 1024 || input.data.length > MAX_INSTALLER_BYTES) throw new Error('Tệp bộ cài không hợp lệ');
  // Bộ cài Windows phải là tệp PE ("MZ")
  if (input.data[0] !== 0x4d || input.data[1] !== 0x5a) throw new Error('Tệp bộ cài không phải .exe');

  const dir = releaseDir();
  await fs.mkdir(dir, { recursive: true });
  const file = `ChumChumPOS_${version}_x64-setup.exe`;
  const tmp = path.join(dir, `${file}.${crypto.randomBytes(6).toString('hex')}.tmp`);
  await fs.writeFile(tmp, input.data);
  await fs.rename(tmp, path.join(dir, file));

  const rel: PosRelease = {
    version,
    notes: input.notes.trim().slice(0, 2000),
    pubDate: new Date().toISOString(),
    file,
    signature,
    size: input.data.length,
    sha256: crypto.createHash('sha256').update(input.data).digest('hex'),
  };
  const tmpJson = path.join(dir, `latest.json.${crypto.randomBytes(6).toString('hex')}.tmp`);
  await fs.writeFile(tmpJson, JSON.stringify(rel, null, 2));
  await fs.rename(tmpJson, path.join(dir, 'latest.json'));

  // Giữ vài bộ cài gần nhất (máy đang tải dở bản trước vẫn tải xong được)
  try {
    const files = (await fs.readdir(dir)).filter((f) => FILE_RE.test(f) && f !== file);
    files.sort((a, b) => compareVersion(b.split('_')[1], a.split('_')[1]));
    for (const f of files.slice(KEEP_FILES - 1)) await fs.unlink(path.join(dir, f)).catch(() => undefined);
  } catch {
    /* bỏ qua */
  }
  return rel;
}
