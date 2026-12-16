import { desktopPrintReceipt, isDesktopApp } from '@/lib/desktop';

/**
 * In 1 phần tử (bill K80/K57) qua iframe ẩn thay vì window.print() cả trang.
 * - Chỉ in nội dung bill (không in sidebar / ngăn kéo bàn → không ra nhiều tờ)
 * - KHÔNG ép khổ giấy (@page size): máy in nhiệt có khổ cố định trong driver, ép size khác
 *   thì Chrome đặt trang bill vào GIỮA tờ giấy driver → thừa trắng trên dưới. Để khổ của driver,
 *   bill nằm sát mép trên; driver cuộn giấy (vd 80 x 3276 mm) chỉ đẩy giấy tới dòng cuối
 * - margin 0 → Chrome không in ngày giờ / URL / số trang ở đầu-cuối trang
 * - Bề rộng nội dung = vùng in được của đầu in (80mm → 72mm, 58mm → 48mm)
 */
export function printReceiptElement(el: HTMLElement, paperWidthMm: number) {
  // App máy POS: in thẳng ra máy in bill đã chọn trong app, không hộp thoại. Lỗi → báo + dùng hộp thoại in như cũ
  if (isDesktopApp()) {
    desktopPrintReceipt(el, paperWidthMm).catch((e) => {
      alert(`Không in được qua app máy POS: ${(e as Error).message}\nChuyển sang hộp thoại in của trình duyệt.`);
      printReceiptInBrowser(el, paperWidthMm);
    });
    return;
  }
  printReceiptInBrowser(el, paperWidthMm);
}

function printReceiptInBrowser(el: HTMLElement, paperWidthMm: number) {
  const printableMm = paperWidthMm >= 80 ? 72 : 48;
  const iframe = document.createElement('iframe');
  iframe.setAttribute('aria-hidden', 'true');
  iframe.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;';
  document.body.appendChild(iframe);

  const doc = iframe.contentDocument;
  const win = iframe.contentWindow;
  if (!doc || !win) {
    iframe.remove();
    return;
  }

  // Chép CSS của app (Tailwind) để bill giữ nguyên định dạng
  const styles = Array.from(document.querySelectorAll('link[rel="stylesheet"], style'))
    .map((n) => n.outerHTML)
    .join('');

  doc.open();
  doc.write(`<!DOCTYPE html><html><head><meta charset="utf-8"><title>Hóa đơn</title>${styles}
<style>
  html, body { margin: 0 !important; padding: 0 !important; background: #fff !important; }
  .receipt-root {
    width: ${printableMm}mm !important; max-width: none !important; margin: 0 !important;
    padding: 1mm 0 !important; box-sizing: border-box !important;
    box-shadow: none !important; border: 0 !important; border-radius: 0 !important;
  }
  .receipt-root, .receipt-root * { color: #000 !important; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
</style>
<style>@page { size: auto; margin: 0 !important; }</style>
</head><body></body></html>`);
  doc.close();

  const clone = el.cloneNode(true) as HTMLElement;
  clone.removeAttribute('id');
  clone.classList.add('receipt-root');
  doc.body.appendChild(clone);

  let done = false;
  const cleanup = () => {
    if (done) return;
    done = true;
    setTimeout(() => iframe.remove(), 500);
  };

  const waitFor = (node: HTMLLinkElement | HTMLImageElement) =>
    new Promise<void>((resolve) => {
      if (node instanceof HTMLImageElement && node.complete) return resolve();
      if (node instanceof HTMLLinkElement && node.sheet) return resolve();
      node.addEventListener('load', () => resolve(), { once: true });
      node.addEventListener('error', () => resolve(), { once: true });
    });

  const loads = [
    ...Array.from(doc.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')),
    ...Array.from(doc.querySelectorAll<HTMLImageElement>('img')),
  ].map(waitFor);
  const timeout = new Promise<void>((r) => setTimeout(r, 2500));

  Promise.race([Promise.all(loads), timeout]).then(() => {
    win.addEventListener('afterprint', cleanup, { once: true });
    win.focus();
    win.print();
    // Một số trình duyệt không bắn afterprint
    setTimeout(cleanup, 60_000);
  });
}
