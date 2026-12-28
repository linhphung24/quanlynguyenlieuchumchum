import { executeNonQuery } from '@/lib/db';

/**
 * Ô trên Dashboard app theo TỪNG người dùng — cột `Users.MobileModules` (tự thêm):
 *  - NULL          → theo quyền vai trò (mặc định)
 *  - '["chat",…]'  → chỉ hiện các ô này (vẫn phải có quyền vai trò; KHÔNG cấp thêm quyền)
 * Ô: chat · tasks · sales (sales ẩn → ẩn cả xem ca lẫn duyệt HĐĐT).
 */
export const MOBILE_TILES = ['chat', 'tasks', 'sales'] as const;
export type MobileTile = (typeof MOBILE_TILES)[number];

let tilesColumnReady = false;
export async function ensureMobileTilesColumn(): Promise<void> {
  if (tilesColumnReady) return;
  await executeNonQuery(`IF COL_LENGTH('Users', 'MobileModules') IS NULL ALTER TABLE Users ADD MobileModules NVARCHAR(200) NULL`);
  tilesColumnReady = true;
}

export function parseMobileTiles(raw: unknown): MobileTile[] | null {
  if (raw === null || raw === undefined || raw === '') return null;
  try {
    const v = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (!Array.isArray(v)) return null;
    return MOBILE_TILES.filter((t) => v.includes(t));
  } catch {
    return null;
  }
}

export function serializeMobileTiles(tiles: MobileTile[] | null): string | null {
  return tiles === null ? null : JSON.stringify(parseMobileTiles(tiles) || []);
}
