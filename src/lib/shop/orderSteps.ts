/**
 * Tiến độ đơn cho khách xem (tra cứu đơn, lịch sử mua hàng), đọc từ bản chụp các bước của việc bếp.
 * Thuần, có kiểm thử.
 */
export interface CustomerStep {
  label: string;
  done: boolean;
}

/** Bỏ bước chỉ dành cho đơn ship khi khách tới lấy; dữ liệu hỏng thì không hiện tiến độ */
export function customerSteps(o: { stepsJson: string | null; stepIndex: number | null; status: string; deliveryMethod: string | null }): CustomerStep[] {
  if (o.status === 'cancelled') return [];
  try {
    const list = JSON.parse(o.stepsJson || '[]') as { label: string; onlyDelivery?: boolean }[];
    const idx = o.stepIndex != null ? Number(o.stepIndex) : -1;
    return list
      .map((s, i) => ({ label: s.label, done: o.status === 'done' || i <= idx, hide: !!s.onlyDelivery && o.deliveryMethod !== 'delivery' }))
      .filter((s) => !s.hide)
      .map(({ label, done }) => ({ label, done }));
  } catch {
    return [];
  }
}
