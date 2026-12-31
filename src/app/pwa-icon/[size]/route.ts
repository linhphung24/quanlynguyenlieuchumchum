import { IconVariant, renderIconPng } from '@/lib/pngIcon';

/**
 * Biểu tượng app cho manifest / thông báo:
 * /pwa-icon/192, /pwa-icon/512 (bo góc), /pwa-icon/maskable (Android tự cắt), /pwa-icon/apple (iPhone, 180px),
 * /pwa-icon/badge (huy hiệu đơn sắc trên thanh trạng thái Android — nền trong suốt).
 */
export const runtime = 'nodejs';

const SIZES: Record<string, [number, IconVariant]> = {
  '192': [192, 'any'],
  '512': [512, 'any'],
  maskable: [512, 'full'],
  apple: [180, 'full'],
  badge: [96, 'badge'],
};

export function GET(_req: Request, { params }: { params: { size: string } }) {
  const spec = SIZES[params.size];
  if (!spec) return new Response('Not found', { status: 404 });
  return new Response(new Uint8Array(renderIconPng(spec[0], spec[1])), {
    headers: { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=604800' },
  });
}
