/**
 * Toạ độ cho điểm giao: Lalamove bắt buộc lat/lng, Ahamove khuyến nghị.
 * Thứ tự: toạ độ / link Google Maps nhân viên dán → Goong.io (nếu có khoá) → OpenStreetMap Nominatim.
 */

export interface GeoPoint {
  lat: number;
  lng: number;
  /** Địa chỉ dịch vụ tra được (để nhân viên đối chiếu) */
  label?: string;
  source: 'manual' | 'goong' | 'osm';
}

const valid = (lat: number, lng: number) => Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && !(lat === 0 && lng === 0);

/** "21.02, 105.85" · link Google Maps có "@21.02,105.85" / "q=21.02,105.85" / "!3d21.02!4d105.85" */
export function parseCoords(input: string | null | undefined): { lat: number; lng: number } | null {
  const s = decodeURIComponent(String(input || '').trim());
  if (!s) return null;
  const pats = [
    /!3d(-?\d{1,2}\.\d+)!4d(-?\d{1,3}\.\d+)/,
    /@(-?\d{1,2}\.\d+),\s*(-?\d{1,3}\.\d+)/,
    /[?&](?:q|query|ll|destination)=(-?\d{1,2}\.\d+),\s*(-?\d{1,3}\.\d+)/,
    /^(-?\d{1,2}\.\d+)\s*[,;\s]\s*(-?\d{1,3}\.\d+)$/,
  ];
  for (const p of pats) {
    const m = s.match(p);
    if (m) {
      const lat = Number(m[1]);
      const lng = Number(m[2]);
      if (valid(lat, lng)) return { lat, lng };
    }
  }
  return null;
}

async function fetchJson(url: string, headers?: Record<string, string>) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 8000);
  try {
    const r = await fetch(url, { headers, signal: ctl.signal, cache: 'no-store' });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return await r.json();
  } finally {
    clearTimeout(timer);
  }
}

async function goong(address: string, key: string): Promise<GeoPoint | null> {
  const d = await fetchJson(`https://rsapi.goong.io/geocode?address=${encodeURIComponent(address)}&api_key=${encodeURIComponent(key)}`);
  const r = d?.results?.[0];
  const lat = Number(r?.geometry?.location?.lat);
  const lng = Number(r?.geometry?.location?.lng);
  return valid(lat, lng) ? { lat, lng, label: r?.formatted_address || undefined, source: 'goong' } : null;
}

async function osm(address: string): Promise<GeoPoint | null> {
  const d = await fetchJson(
    `https://nominatim.openstreetmap.org/search?format=json&countrycodes=vn&limit=1&accept-language=vi&q=${encodeURIComponent(address)}`,
    { 'User-Agent': 'bakery-delivery-integration/1.0' }
  );
  const r = Array.isArray(d) ? d[0] : null;
  const lat = Number(r?.lat);
  const lng = Number(r?.lon);
  return valid(lat, lng) ? { lat, lng, label: r?.display_name || undefined, source: 'osm' } : null;
}

/** Tra toạ độ. Ném lỗi tiếng Việt nếu không tra được. */
export async function geocode(address: string, opts: { coords?: string | null; goongKey?: string }): Promise<GeoPoint> {
  const manual = parseCoords(opts.coords);
  if (manual) return { ...manual, source: 'manual' };
  const a = String(address || '').trim();
  if (!a) throw new Error('Chưa có địa chỉ giao hàng');
  const errors: string[] = [];
  if (opts.goongKey) {
    try {
      const g = await goong(a, opts.goongKey);
      if (g) return g;
    } catch (e) {
      errors.push('Goong: ' + (e as Error).message);
    }
  }
  try {
    const o = await osm(a);
    if (o) return o;
  } catch (e) {
    errors.push('OSM: ' + (e as Error).message);
  }
  throw new Error(
    `Không tìm được vị trí của địa chỉ này${errors.length ? ` (${errors.join('; ')})` : ''} — dán toạ độ hoặc link Google Maps của điểm giao`
  );
}

export const mapsLink = (lat: number, lng: number) => `https://www.google.com/maps?q=${lat},${lng}`;
