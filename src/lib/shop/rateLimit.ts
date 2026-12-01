/** Giới hạn tần suất cho API công khai của cửa hàng online (đếm trong bộ nhớ, PM2 1 instance). */
import { NextRequest } from 'next/server';
import { clientIp } from '@/lib/loginRateLimit';

const g = globalThis as unknown as { __shopHits?: Map<string, number[]> };
const hits: Map<string, number[]> = (g.__shopHits ??= new Map<string, number[]>());

/** true = cho qua (và đếm lần này); false = vượt giới hạn `max` lần / `windowMs` */
export function shopRateOk(req: NextRequest, bucket: string, max: number, windowMs: number): boolean {
  const now = Date.now();
  const key = `${bucket}:${clientIp(req)}`;
  const list = (hits.get(key) || []).filter((t) => now - t < windowMs);
  if (list.length >= max) {
    hits.set(key, list);
    return false;
  }
  list.push(now);
  hits.set(key, list);
  if (hits.size > 5000) {
    for (const [k, v] of Array.from(hits)) if (!v.some((t) => now - t < 3600_000)) hits.delete(k);
  }
  return true;
}
