// Sinh ảnh minh hoạ SVG cho các mẫu bánh (800x800) → out/<CODE>.html
const fs = require('fs');
const path = require('path');
// Chạy: node gen_cake_images.js → out/<MÃ>.html, rồi chụp 800x800 bằng Chrome headless:
//   chrome --headless=new --hide-scrollbars --window-size=800,800 --screenshot=<MÃ>.png file:///.../out/<MÃ>.html
const OUT = path.join(__dirname, 'out');
fs.mkdirSync(OUT, { recursive: true });

let gid = 0;
let defs = [];
const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const toHex = (a) => '#' + a.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('');
const shade = (h, t) => { const c = hex(h); return toHex(c.map((v) => (t > 0 ? v + (255 - v) * t : v * (1 + t)))); };
let seed = 7;
const rnd = () => ((seed = (seed * 9301 + 49297) % 233280) / 233280);

function hGrad(color) {
  const id = 'g' + gid++;
  defs.push(`<linearGradient id="${id}" x1="0" x2="1" y1="0" y2="0">
    <stop offset="0" stop-color="${shade(color, -0.22)}"/><stop offset="0.35" stop-color="${shade(color, 0.08)}"/>
    <stop offset="0.6" stop-color="${color}"/><stop offset="1" stop-color="${shade(color, -0.28)}"/></linearGradient>`);
  return `url(#${id})`;
}

// ── khối cơ bản ──
function tier({ cx = 400, bottom, w, h, color, topColor }) {
  const rx = w / 2, ry = w * 0.13, x0 = cx - rx, x1 = cx + rx, t = bottom - h;
  const s = `<path d="M${x0},${t} L${x0},${bottom} A${rx},${ry} 0 0 0 ${x1},${bottom} L${x1},${t} Z" fill="${hGrad(color)}"/>
    <ellipse cx="${cx}" cy="${t}" rx="${rx}" ry="${ry}" fill="${topColor || shade(color, 0.12)}"/>`;
  return { s, t, rx, ry, cx, bottom, x0, x1 };
}
const arcPts = (T, y, n, a0 = Math.PI, a1 = 0) =>
  Array.from({ length: n }, (_, i) => { const a = a0 + ((a1 - a0) * i) / (n - 1); return [T.cx + T.rx * Math.cos(a), y + T.ry * Math.sin(a)]; });

function pearls(T, y, color = '#fffaf0', r = 6) {
  return arcPts(T, y, Math.round(T.rx / 7), Math.PI * 0.98, 0.02 * Math.PI)
    .map(([x, yy]) => `<circle cx="${x}" cy="${yy}" r="${r}" fill="${color}"/><circle cx="${x - r * 0.35}" cy="${yy - r * 0.35}" r="${r * 0.3}" fill="#fff" opacity=".9"/>`).join('');
}
function shells(T, y, color, r = 10) {
  return arcPts(T, y, Math.round(T.rx / (r * 0.9)), Math.PI * 0.98, 0.02 * Math.PI)
    .map(([x, yy]) => `<ellipse cx="${x}" cy="${yy}" rx="${r}" ry="${r * 0.75}" fill="${color}"/><path d="M${x - r * 0.6},${yy} q${r * 0.6},-${r * 0.6} ${r * 1.2},0" stroke="${shade(color, -0.15)}" stroke-width="1.5" fill="none"/>`).join('');
}
function rosette(x, y, r, color) {
  let d = `M${x},${y}`;
  for (let a = 0; a < Math.PI * 6; a += 0.3) { const rr = (r * a) / (Math.PI * 6); d += ` L${x + rr * Math.cos(a)},${y + rr * Math.sin(a) * 0.75}`; }
  return `<ellipse cx="${x}" cy="${y}" rx="${r}" ry="${r * 0.78}" fill="${color}"/><path d="${d}" stroke="${shade(color, -0.2)}" stroke-width="2.2" fill="none" stroke-linecap="round"/>`;
}
function swirl(x, y, w, color) {
  let s = '';
  for (let i = 0; i < 4; i++) { const ww = w * (1 - i * 0.22), yy = y - i * w * 0.2; s += `<ellipse cx="${x}" cy="${yy}" rx="${ww / 2}" ry="${w * 0.16}" fill="${shade(color, i * 0.05)}" stroke="${shade(color, -0.15)}" stroke-width="1.5"/>`; }
  return s + `<path d="M${x - 4},${y - w * 0.75} q4,-${w * 0.18} 8,0" fill="${shade(color, 0.2)}"/>`;
}
function strawberry(x, y, s = 1, rot = 0) {
  return `<g transform="translate(${x},${y}) rotate(${rot}) scale(${s})">
    <path d="M0,22 C-18,8 -20,-10 -8,-14 C-3,-16 3,-16 8,-14 C20,-10 18,8 0,22 Z" fill="#d7263d"/>
    <path d="M-6,-12 C-2,-6 6,-8 8,-12" fill="none" stroke="#ff8a9a" stroke-width="2" opacity=".6"/>
    ${[[-6, -2], [4, -4], [-2, 8], [6, 6], [-8, 6], [0, -6]].map(([a, b]) => `<ellipse cx="${a}" cy="${b}" rx="1.3" ry="2" fill="#ffe08a"/>`).join('')}
    <path d="M-10,-14 L-4,-20 L0,-15 L4,-21 L10,-14 L0,-12 Z" fill="#3c9a3c"/></g>`;
}
function kiwi(x, y, r) {
  let seeds = '';
  for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2; seeds += `<ellipse cx="${x + Math.cos(a) * r * 0.45}" cy="${y + Math.sin(a) * r * 0.32}" rx="1.6" ry="1.1" fill="#222"/>`; }
  return `<ellipse cx="${x}" cy="${y}" rx="${r}" ry="${r * 0.7}" fill="#6b4a2a"/><ellipse cx="${x}" cy="${y}" rx="${r * 0.9}" ry="${r * 0.62}" fill="#8cc63f"/><ellipse cx="${x}" cy="${y}" rx="${r * 0.25}" ry="${r * 0.17}" fill="#f4f1c9"/>${seeds}`;
}
const berry = (x, y, r = 7, c = '#3b4a9c') => `<circle cx="${x}" cy="${y}" r="${r}" fill="${c}"/><circle cx="${x - r * 0.35}" cy="${y - r * 0.35}" r="${r * 0.28}" fill="#fff" opacity=".5"/>`;
function flower(x, y, r, color, center = '#f4c542') {
  let p = '';
  for (let i = 0; i < 5; i++) { const a = (i / 5) * Math.PI * 2 - Math.PI / 2; p += `<ellipse cx="${x + Math.cos(a) * r * 0.55}" cy="${y + Math.sin(a) * r * 0.5}" rx="${r * 0.5}" ry="${r * 0.38}" transform="rotate(${(a * 180) / Math.PI} ${x + Math.cos(a) * r * 0.55} ${y + Math.sin(a) * r * 0.5})" fill="${color}" stroke="${shade(color, -0.12)}" stroke-width="1"/>`; }
  return p + `<circle cx="${x}" cy="${y}" r="${r * 0.22}" fill="${center}"/>`;
}
function rose(x, y, r, color) {
  let s = `<circle cx="${x}" cy="${y}" r="${r}" fill="${color}"/>`;
  for (let i = 0; i < 3; i++) { const rr = r * (0.85 - i * 0.25); s += `<path d="M${x - rr},${y + rr * 0.2} A${rr},${rr} 0 1 1 ${x + rr * 0.6},${y + rr * 0.7}" fill="none" stroke="${shade(color, -0.2)}" stroke-width="2"/>`; }
  return s;
}
const leaf = (x, y, s, rot, c = '#5f8f4e') => `<path transform="translate(${x},${y}) rotate(${rot}) scale(${s})" d="M0,0 C10,-12 30,-12 40,0 C30,12 10,12 0,0 Z" fill="${c}"/><path transform="translate(${x},${y}) rotate(${rot}) scale(${s})" d="M2,0 L36,0" stroke="${shade(c, -0.2)}" stroke-width="1.5"/>`;
function candle(x, y, h = 70, c = '#7fb5e8') {
  let stripes = '';
  for (let i = 0; i < h; i += 14) stripes += `<path d="M${x - 5},${y - i} L${x + 5},${y - i - 8}" stroke="#fff" stroke-width="3"/>`;
  return `<rect x="${x - 5}" y="${y - h}" width="10" height="${h}" rx="2" fill="${c}"/>${stripes}
    <path d="M${x},${y - h - 30} C${x + 10},${y - h - 14} ${x + 8},${y - h - 2} ${x},${y - h - 2} C${x - 8},${y - h - 2} ${x - 10},${y - h - 14} ${x},${y - h - 30} Z" fill="#ffb627"/>
    <path d="M${x},${y - h - 20} C${x + 5},${y - h - 10} ${x + 4},${y - h - 5} ${x},${y - h - 5} C${x - 4},${y - h - 5} ${x - 5},${y - h - 10} ${x},${y - h - 20} Z" fill="#fff3b0"/>`;
}
function drip(T, color, seedOff = 0) {
  const n = 90, top = [], low = [];
  for (let i = 0; i < n; i++) {
    const a = Math.PI - (Math.PI * i) / (n - 1), x = T.cx + T.rx * Math.cos(a), y = T.t + T.ry * Math.sin(a);
    top.push([x, y]);
    const k = Math.pow(Math.max(0, Math.sin(i * 0.62 + seedOff) * Math.sin(i * 0.23 + 1)), 4);
    low.push([x, y + 10 + k * 70 * Math.sin(a)]);
  }
  const d = 'M' + top.map((p) => p.join(',')).join(' L') + ' L' + low.reverse().map((p) => p.join(',')).join(' L') + ' Z';
  return `<path d="${d}" fill="${color}"/><ellipse cx="${T.cx}" cy="${T.t}" rx="${T.rx}" ry="${T.ry}" fill="${color}"/>
    <ellipse cx="${T.cx - T.rx * 0.3}" cy="${T.t - T.ry * 0.3}" rx="${T.rx * 0.35}" ry="${T.ry * 0.25}" fill="#fff" opacity=".12"/>`;
}
const frontText = (T, text, color, size = 40, dy = 0, font = "'Segoe Script','Brush Script MT',cursive") =>
  `<text x="${T.cx}" y="${(T.t + T.bottom) / 2 + T.ry * 0.55 + dy}" text-anchor="middle" font-family="${font}" font-size="${size}" fill="${color}" font-weight="700">${text}</text>`;

// ── khung cảnh ──
function scene(bg, body, { plateW = 520, plateY = 640, stand = false, k = 1.2 } = {}) {
  const plate = stand
    ? `<ellipse cx="400" cy="740" rx="120" ry="18" fill="#000" opacity=".12"/>
       <path d="M370,640 L355,735 L445,735 L430,640 Z" fill="#e9e4dc"/><ellipse cx="400" cy="735" rx="100" ry="14" fill="#dcd6cc"/>
       <ellipse cx="400" cy="${plateY}" rx="${plateW / 2}" ry="${plateW * 0.1}" fill="#d8d2c8"/><ellipse cx="400" cy="${plateY - 6}" rx="${plateW / 2}" ry="${plateW * 0.1}" fill="#f4f1ec"/>`
    : `<ellipse cx="400" cy="${plateY + 22}" rx="${plateW / 2 + 20}" ry="${plateW * 0.11}" fill="#000" opacity=".1"/>
       <ellipse cx="400" cy="${plateY + 6}" rx="${plateW / 2}" ry="${plateW * 0.11}" fill="#dcd6cc"/>
       <ellipse cx="400" cy="${plateY}" rx="${plateW / 2}" ry="${plateW * 0.11}" fill="#fbfaf7"/>
       <ellipse cx="400" cy="${plateY}" rx="${plateW / 2 - 28}" ry="${plateW * 0.11 - 6}" fill="none" stroke="#ece7df" stroke-width="2"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="800" viewBox="0 0 800 800">
  <defs>${defs.join('')}
    <radialGradient id="light" cx=".5" cy=".3" r=".7"><stop offset="0" stop-color="#fff" stop-opacity=".55"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>
  </defs>
  <rect width="800" height="800" fill="${bg}"/>
  <rect width="800" height="800" fill="url(#light)"/>
  <rect y="560" width="800" height="240" fill="${shade(bg, -0.1)}"/>
  <rect y="560" width="800" height="3" fill="${shade(bg, -0.16)}"/>
  <g transform="translate(400,672) scale(${k}) translate(-400,-640)">
  ${plate}
  ${body}
  </g>
  <text x="780" y="782" text-anchor="end" font-family="Segoe UI, Arial" font-size="15" fill="#1a0f07" opacity=".45">Ảnh minh hoạ · Chum Chum Bakery</text>
</svg>`;
}

// ── các mẫu ──
const D = {};
D.SN01 = () => {
  const T = tier({ bottom: 600, w: 400, h: 200, color: '#f4c9cf' });
  let tops = '';
  const cols = ['#fbe3e6', '#f19bab', '#ffd7b5', '#ffffff', '#e8798f'];
  arcPts({ ...T, rx: T.rx * 0.8, ry: T.ry * 0.8 }, T.t, 9, 0, Math.PI * 2).forEach(([x, y], i) => { if (i < 8) tops += rosette(x, y - 14, 30, cols[i % 5]); });
  tops += rosette(T.cx, T.t - 22, 34, '#e8798f') + candle(T.cx - 60, T.t - 30, 60, '#f19bab') + candle(T.cx + 60, T.t - 30, 60, '#fff1a8');
  const back = tops; // vẽ cả vòng — đơn giản
  return scene('#f6ece6', T.s + back + shells(T, T.bottom, '#fbe3e6', 13) + frontText(T, 'Happy Birthday', '#c45570', 46));
};
D.SN02 = () => {
  const T = tier({ bottom: 600, w: 420, h: 190, color: '#fbf7f0', topColor: '#fffdf9' });
  let f = '';
  f += strawberry(T.cx - 110, T.t - 20, 1.6, -15) + strawberry(T.cx + 110, T.t - 18, 1.6, 15) + strawberry(T.cx, T.t - 30, 1.9, 0);
  f += kiwi(T.cx - 50, T.t + 18, 30) + kiwi(T.cx + 60, T.t + 22, 28) + kiwi(T.cx - 150, T.t + 10, 22);
  for (let i = 0; i < 14; i++) f += berry(T.cx - 160 + i * 24 + rnd() * 10, T.t + (i % 2 ? 30 : 0) - 6 + rnd() * 8, 9);
  f += `<g>${[[-30, -6], [20, -10], [140, 4], [-170, 26]].map(([a, b]) => `<circle cx="${T.cx + a}" cy="${T.t + b}" r="11" fill="#8db255"/><circle cx="${T.cx + a + 12}" cy="${T.t + b + 4}" r="11" fill="#9cc163"/>`).join('')}</g>`;
  let side = '';
  arcPts(T, T.bottom - 40, 9, Math.PI * 0.92, Math.PI * 0.08).forEach(([x, y], i) => { side += strawberry(x, y, 1.15, i % 2 ? 180 : 0); });
  return scene('#eef3ea', T.s + f + shells(T, T.t + 6, '#ffffff', 11) + side + shells(T, T.bottom, '#ffffff', 12));
};
D.SN03 = () => {
  const T = tier({ bottom: 600, w: 380, h: 230, color: '#7a4a32' });
  let s = T.s + drip(T, '#3d2216', 1.3);
  const mac = (x, y, c) => `<ellipse cx="${x}" cy="${y}" rx="26" ry="11" fill="${c}"/><rect x="${x - 23}" y="${y - 20}" width="46" height="10" rx="5" fill="#fff5e6"/><ellipse cx="${x}" cy="${y - 22}" rx="26" ry="11" fill="${shade(c, 0.1)}"/>`;
  s += mac(T.cx - 90, T.t - 8, '#f3b8c4') + mac(T.cx + 85, T.t - 2, '#b9dfc4');
  [[-30, -14], [20, 0], [50, -18], [-60, 14], [110, 18], [-120, 20]].forEach(([a, b]) => { s += `<circle cx="${T.cx + a}" cy="${T.t + b - 12}" r="14" fill="#d9a441"/><circle cx="${T.cx + a - 4}" cy="${T.t + b - 16}" r="4" fill="#fff" opacity=".6"/>`; });
  s += candle(T.cx - 20, T.t - 28, 75, '#f3b8c4') + candle(T.cx + 25, T.t - 34, 75, '#ffe08a');
  s += shells(T, T.bottom, '#5a3522', 12);
  return scene('#f1e6dc', s);
};
D.SN04 = () => {
  const T = tier({ bottom: 595, w: 380, h: 170, color: '#5a4fb0' });
  const id = 'gl' + gid++;
  defs.push(`<linearGradient id="${id}" x1="0" x2="1"><stop offset="0" stop-color="#2d2a6e"/><stop offset=".3" stop-color="#7a5fc9"/><stop offset=".55" stop-color="#e48ac2"/><stop offset=".8" stop-color="#6a4fb5"/><stop offset="1" stop-color="#26235e"/></linearGradient>`);
  let s = `<path d="M${T.x0},${T.t} L${T.x0},${T.bottom} A${T.rx},${T.ry} 0 0 0 ${T.x1},${T.bottom} L${T.x1},${T.t} Z" fill="url(#${id})"/>
    <ellipse cx="${T.cx}" cy="${T.t}" rx="${T.rx}" ry="${T.ry}" fill="#8f6fd3"/>
    <ellipse cx="${T.cx - 40}" cy="${T.t - 8}" rx="${T.rx * 0.55}" ry="${T.ry * 0.4}" fill="#fff" opacity=".22"/>
    <path d="M${T.x0 + 40},${T.t + 30} C${T.x0 + 45},${T.t + 90} ${T.x0 + 40},${T.bottom - 20} ${T.x0 + 50},${T.bottom}" stroke="#fff" stroke-width="10" opacity=".22" fill="none" stroke-linecap="round"/>
    <path d="M${T.cx + 30},${T.t + 40} C${T.cx + 34},${T.t + 90} ${T.cx + 30},${T.bottom - 30} ${T.cx + 36},${T.bottom + 10}" stroke="#fff" stroke-width="5" opacity=".18" fill="none" stroke-linecap="round"/>`;
  [[-60, -6], [40, 10], [100, -10], [-10, 16]].forEach(([a, b]) => { s += `<path d="M${T.cx + a},${T.t + b} l14,-6 l8,10 l-12,8 Z" fill="#e2b84a"/>`; });
  s += berry(T.cx + 10, T.t - 6, 12, '#2f3a8f') + berry(T.cx + 30, T.t, 10, '#2f3a8f') + berry(T.cx - 20, T.t + 2, 11, '#2f3a8f');
  s += pearls(T, T.bottom - 2, '#e2b84a', 5);
  return scene('#ece8f2', s);
};
D.SN05 = () => {
  const T = tier({ bottom: 600, w: 400, h: 210, color: '#fbf6ee', topColor: '#fffdf8' });
  const cy = (T.t + T.bottom) / 2 + T.ry * 0.5;
  const s = T.s + `<ellipse cx="${T.cx}" cy="${cy}" rx="105" ry="80" fill="#cfe7f2" stroke="#c8a265" stroke-width="7"/>
    <circle cx="${T.cx + 45}" cy="${cy - 30}" r="18" fill="#ffd166"/>
    <path d="M${T.cx - 100},${cy + 30} Q${T.cx - 40},${cy - 20} ${T.cx + 10},${cy + 20} T${T.cx + 102},${cy + 15} L${T.cx + 90},${cy + 50} Q${T.cx},${cy + 85} ${T.cx - 90},${cy + 50} Z" fill="#8cc084"/>
    <circle cx="${T.cx - 30}" cy="${cy + 10}" r="16" fill="#f6d1b5"/><path d="M${T.cx - 46},${cy + 6} q16,-22 32,0" fill="#5b3a29"/>
    <rect x="${T.cx - 42}" y="${cy + 24}" width="24" height="30" rx="8" fill="#e76f51"/>
    ${flower(T.cx - 60, cy + 50, 12, '#fff')}${flower(T.cx + 50, cy + 48, 10, '#ffb4c2')}` +
    shells(T, T.t + 6, '#f3e3cc', 10) + shells(T, T.bottom, '#f3e3cc', 12) +
    `<text x="${T.cx}" y="${T.t + 8}" text-anchor="middle" font-family="'Segoe Script',cursive" font-size="30" fill="#8a5a3a" font-weight="700">For you</text>`;
  return scene('#f3efe8', s);
};
D.SN06 = () => {
  const T = tier({ bottom: 600, w: 360, h: 160, color: '#e3d5ef', topColor: '#ece2f5' });
  let wave = '';
  arcPts(T, T.t + 4, 26, Math.PI, 0).forEach(([x, y]) => { wave += `<circle cx="${x}" cy="${y}" r="9" fill="#f7f1fb"/>`; });
  const s = T.s + wave + shells(T, T.bottom, '#f7f1fb', 9) +
    `<text x="${T.cx}" y="${T.t + 6}" text-anchor="middle" font-family="'Segoe Script',cursive" font-size="34" fill="#7a5a9a" font-weight="700">happy day</text>` +
    `<path d="M${T.cx + 105},${T.t - 40} c-12,-16 -34,-4 -22,14 l22,22 l22,-22 c12,-18 -10,-30 -22,-14 Z" fill="#f2a7b8"/><rect x="${T.cx + 103}" y="${T.t - 20}" width="4" height="26" fill="#f2a7b8"/>` +
    frontText(T, '♡', '#b98fd6', 40);
  return scene('#f4f0ec', s, { plateW: 460 });
};
D.TE01 = () => {
  const T = tier({ bottom: 600, w: 400, h: 190, color: '#7cc3e8' });
  const y = T.t - 20;
  let s = T.s + `<path d="M${T.x0},${T.bottom - 60} A${T.rx},${T.ry} 0 0 0 ${T.x1},${T.bottom - 60} L${T.x1},${T.bottom - 20} A${T.rx},${T.ry} 0 0 1 ${T.x0},${T.bottom - 20} Z" fill="#4a4f57"/>`;
  arcPts(T, T.bottom - 40, 9, Math.PI * 0.9, Math.PI * 0.1).forEach(([x, yy]) => { s += `<rect x="${x - 10}" y="${yy - 3}" width="20" height="6" fill="#fff"/>`; });
  s += shells(T, T.bottom, '#ffffff', 11);
  s += `<g><path d="M${T.cx - 130},${y + 10} L${T.cx - 130},${y - 40} Q${T.cx - 125},${y - 55} ${T.cx - 100},${y - 58} L${T.cx - 60},${y - 60} L${T.cx - 30},${y - 110} L${T.cx + 70},${y - 110} L${T.cx + 105},${y - 60} Q${T.cx + 135},${y - 55} ${T.cx + 135},${y - 30} L${T.cx + 135},${y + 10} Z" fill="#e63946"/>
    <path d="M${T.cx - 20},${y - 100} L${T.cx + 15},${y - 100} L${T.cx + 15},${y - 64} L${T.cx - 45},${y - 64} Z" fill="#cdeaf7"/>
    <path d="M${T.cx + 25},${y - 100} L${T.cx + 62},${y - 100} L${T.cx + 88},${y - 64} L${T.cx + 25},${y - 64} Z" fill="#cdeaf7"/>
    <rect x="${T.cx + 118}" y="${y - 44}" width="16" height="10" rx="3" fill="#ffd166"/>
    ${[T.cx - 75, T.cx + 75].map((x) => `<circle cx="${x}" cy="${y + 10}" r="30" fill="#222"/><circle cx="${x}" cy="${y + 10}" r="13" fill="#c9c9c9"/>`).join('')}</g>`;
  s += frontText(T, 'Bảo Nam 5', '#ffffff', 40, -40, "'Segoe UI Black','Arial Black',sans-serif");
  return scene('#eaf2f6', s);
};
D.TE02 = () => {
  let s = '';
  const id = 'sk' + gid++;
  defs.push(`<linearGradient id="${id}" x1="0" x2="1"><stop offset="0" stop-color="#e68fb0"/><stop offset=".45" stop-color="#ffd3e2"/><stop offset="1" stop-color="#d97aa0"/></linearGradient>`);
  s += `<path d="M180,600 Q180,420 330,330 L470,330 Q620,420 620,600 Q400,650 180,600 Z" fill="url(#${id})"/>`;
  for (let r = 0; r < 4; r++) for (let i = 0; i < 7 + r; i++) {
    const yy = 400 + r * 55, w = 70 + r * 48, x = 400 - w + (2 * w * i) / (6 + r);
    s += rosette(x, yy + Math.sin(i) * 4, 16, r % 2 ? '#fff0f5' : '#f7b6cc');
  }
  s += `<path d="M360,340 Q400,300 440,340 L430,250 Q400,235 370,250 Z" fill="#f2a6c3"/>
    <circle cx="400" cy="215" r="34" fill="#f6d1b5"/><path d="M362,215 Q360,160 400,165 Q442,160 438,215 Q440,250 432,280 L420,230 Q400,190 380,230 L368,280 Q360,250 362,215Z" fill="#f0c14b"/>
    <path d="M378,170 l8,-22 l14,16 l14,-16 l8,22 Z" fill="#ffd700" stroke="#d4a017" stroke-width="2"/>
    <circle cx="388" cy="214" r="3.5" fill="#333"/><circle cx="412" cy="214" r="3.5" fill="#333"/><path d="M392,228 q8,6 16,0" stroke="#d1495b" stroke-width="3" fill="none"/>
    <path d="M372,250 Q340,290 352,330" stroke="#f6d1b5" stroke-width="12" fill="none" stroke-linecap="round"/><path d="M428,250 Q460,290 448,330" stroke="#f6d1b5" stroke-width="12" fill="none" stroke-linecap="round"/>`;
  return scene('#f8eef2', s);
};
D.TE03 = () => {
  const T = tier({ bottom: 600, w: 400, h: 180, color: '#a8d8b9' });
  const cx = T.cx, cy = T.t - 70;
  let s = T.s + shells(T, T.bottom, '#e9f6ee', 11) + shells(T, T.t + 4, '#e9f6ee', 9);
  for (let i = 0; i < 6; i++) s += flower(cx - 150 + i * 60, T.bottom - 60 + (i % 2) * 18, 14, i % 2 ? '#ffd166' : '#fff');
  s += `<ellipse cx="${cx}" cy="${T.t + 4}" rx="90" ry="22" fill="#000" opacity=".08"/>
    <ellipse cx="${cx}" cy="${cy + 30}" rx="62" ry="56" fill="#c98b5a"/>
    <path d="M${cx - 50},${cy - 30} l-6,-50 l34,30 Z" fill="#c98b5a"/><path d="M${cx + 50},${cy - 30} l6,-50 l-34,30 Z" fill="#c98b5a"/>
    <path d="M${cx - 46},${cy - 34} l-3,-30 l20,20 Z" fill="#f2c9a8"/><path d="M${cx + 46},${cy - 34} l3,-30 l-20,20 Z" fill="#f2c9a8"/>
    <path d="M${cx - 30},${cy - 30} q15,-30 30,-6 q15,-26 32,4 q-30,-10 -62,2 Z" fill="#5b3a29"/>
    <ellipse cx="${cx}" cy="${cy + 52}" rx="40" ry="28" fill="#f2c9a8"/>
    <circle cx="${cx - 14}" cy="${cy + 50}" r="4" fill="#5b3a29"/><circle cx="${cx + 14}" cy="${cy + 50}" r="4" fill="#5b3a29"/>
    <circle cx="${cx - 26}" cy="${cy + 14}" r="8" fill="#222"/><circle cx="${cx + 26}" cy="${cy + 14}" r="8" fill="#222"/>
    <circle cx="${cx - 23}" cy="${cy + 11}" r="3" fill="#fff"/><circle cx="${cx + 29}" cy="${cy + 11}" r="3" fill="#fff"/>
    <ellipse cx="${cx - 44}" cy="${cy + 34}" rx="10" ry="6" fill="#f4978e" opacity=".7"/><ellipse cx="${cx + 44}" cy="${cy + 34}" rx="10" ry="6" fill="#f4978e" opacity=".7"/>`;
  s += frontText(T, 'Bé Na', '#3f7d58', 42, 0);
  return scene('#eef5ef', s);
};
D.TE04 = () => {
  const A = tier({ bottom: 610, w: 400, h: 150, color: '#bfe0f5' });
  const B = tier({ bottom: A.t + 4, w: 270, h: 140, color: '#f8d3df' });
  let s = A.s + shells(A, A.bottom, '#ffffff', 11) + B.s + shells(B, B.bottom, '#ffffff', 9) + shells(B, B.t + 4, '#ffffff', 8);
  arcPts(A, A.bottom - 75, 7, Math.PI * 0.85, Math.PI * 0.15).forEach(([x, y], i) => { s += `<path transform="translate(${x},${y})" d="M0,-12 L3.5,-4 L12,-4 L5,1.5 L7.5,10 L0,5 L-7.5,10 L-5,1.5 L-12,-4 L-3.5,-4 Z" fill="${i % 2 ? '#ffd166' : '#ffffff'}"/>`; });
  s += `<text x="${B.cx}" y="${B.t - 10}" text-anchor="middle" font-family="'Arial Black',sans-serif" font-size="140" fill="#ffd166" stroke="#e0a800" stroke-width="4">1</text>`;
  s += frontText(B, 'Minh Anh', '#c4587a', 34);
  return scene('#f1f3f7', s);
};
D.CU01 = () => {
  const A = tier({ bottom: 610, w: 400, h: 170, color: '#fbf6ee', topColor: '#fffdf9' });
  const B = tier({ bottom: A.t + 4, w: 280, h: 160, color: '#fbf6ee', topColor: '#fffdf9' });
  let s = A.s + pearls(A, A.bottom - 2, '#f3ead8', 6) + B.s + pearls(B, B.bottom - 2, '#f3ead8', 5);
  const pts = [[B.cx - 40, B.t - 6], [B.cx + 30, B.t - 14], [B.cx + 100, B.t + 40], [B.cx + 120, B.t + 110], [A.cx + 150, A.t + 20], [A.cx + 170, A.t + 90], [A.cx + 140, A.t + 150]];
  pts.forEach(([x, y], i) => {
    s += leaf(x - 10, y + 6, 0.9, 150 + i * 20) + leaf(x + 6, y + 8, 0.8, 30 - i * 10);
    s += rose(x, y, 22 - (i % 3) * 3, ['#f6c6a8', '#ffffff', '#efa7a2'][i % 3]);
    if (i % 2) s += flower(x + 22, y + 18, 10, '#fff');
  });
  s += `<text x="${A.cx - 60}" y="${(A.t + A.bottom) / 2 + 40}" text-anchor="middle" font-family="'Segoe Script',cursive" font-size="34" fill="#b08a5a" font-weight="700">Mr &amp; Mrs</text>`;
  return scene('#f2eee9', s, { plateW: 500, plateY: 640 });
};
D.CU02 = () => {
  const A = tier({ bottom: 620, w: 360, h: 140, color: '#fdfcf9', topColor: '#ffffff' });
  const B = tier({ bottom: A.t + 4, w: 260, h: 125, color: '#fdfcf9', topColor: '#ffffff' });
  const C = tier({ bottom: B.t + 4, w: 170, h: 110, color: '#fdfcf9', topColor: '#ffffff' });
  let s = '';
  for (const T of [A, B, C]) {
    s += T.s + pearls(T, T.bottom - 2, '#efe6d2', 5);
    arcPts(T, T.bottom - T.ry * 0 - 70, 7, Math.PI * 0.85, Math.PI * 0.15).forEach(([x, y]) => { s += `<path d="M${x - 14},${y} q14,18 28,0" stroke="#e3d6b8" stroke-width="2.5" fill="none"/><circle cx="${x + 14}" cy="${y}" r="3" fill="#e3d6b8"/>`; });
  }
  s += rose(C.cx - 22, C.t - 18, 24, '#ffffff') + rose(C.cx + 20, C.t - 22, 26, '#f7e7e1') + rose(C.cx, C.t - 46, 22, '#ffffff') + leaf(C.cx + 38, C.t - 14, 0.8, 10, '#a3b899') + leaf(C.cx - 40, C.t - 10, 0.8, 170, '#a3b899');
  s += rose(B.cx + 105, B.bottom - 40, 18, '#ffffff') + leaf(B.cx + 112, B.bottom - 30, 0.6, 40, '#a3b899');
  return scene('#ece9e4', s, { plateW: 420, plateY: 628, stand: true, k: 0.98 });
};
D.CU03 = () => {
  const T = tier({ bottom: 600, w: 400, h: 190, color: '#c8243a' });
  let s = T.s + shells(T, T.bottom, '#ffffff', 11) + shells(T, T.t + 4, '#ffffff', 9);
  arcPts(T, T.bottom - 70, 7, Math.PI * 0.85, Math.PI * 0.15).forEach(([x, y]) => { s += `<path d="M${x},${y + 10} c-14,-10 -14,-24 -4,-24 c4,0 4,4 4,4 c0,0 0,-4 4,-4 c10,0 10,14 -4,24 Z" fill="#fff"/>`; });
  s += `<text x="${T.cx}" y="${T.t - 40}" text-anchor="middle" font-family="'Segoe Script',cursive" font-size="64" fill="#d4af37" font-weight="700">Love</text>
    <rect x="${T.cx - 60}" y="${T.t - 40}" width="3" height="40" fill="#d4af37"/><rect x="${T.cx + 58}" y="${T.t - 40}" width="3" height="40" fill="#d4af37"/>`;
  s += strawberry(T.cx - 120, T.t - 6, 1.3, -10) + strawberry(T.cx + 120, T.t - 4, 1.3, 10) + rose(T.cx, T.t + 10, 20, '#ffffff');
  s += frontText(T, '10 năm', '#ffffff', 44, -10);
  return scene('#f5ece8', s);
};
D.SK01 = () => {
  // bánh chữ nhật nhìn chéo
  const x0 = 125, x1 = 595, y0 = 430, dx = 70, dy = 120, h = 110;
  let s = `<path d="M${x0},${y0 + dy} L${x1},${y0 + dy} L${x1},${y0 + dy + h} L${x0},${y0 + dy + h} Z" fill="${hGrad('#f6efe2')}"/>
    <path d="M${x1},${y0 + dy} L${x1 + dx},${y0} L${x1 + dx},${y0 + h} L${x1},${y0 + dy + h} Z" fill="#e5dccb"/>
    <path d="M${x0},${y0 + dy} L${x0 + dx},${y0} L${x1 + dx},${y0} L${x1},${y0 + dy} Z" fill="#fffdf8"/>
    <path d="M${x0 + 40},${y0 + dy - 12} L${x0 + dx + 28},${y0 + 12} L${x1 + dx - 40},${y0 + 12} L${x1 - 28},${y0 + dy - 12} Z" fill="#fff" stroke="#c8773a" stroke-width="3" stroke-dasharray="2 6"/>
    <ellipse cx="${(x0 + x1 + dx) / 2}" cy="${y0 + dy / 2}" rx="70" ry="32" fill="#c8773a"/>
    <text x="${(x0 + x1 + dx) / 2}" y="${y0 + dy / 2 + 10}" text-anchor="middle" font-family="'Arial Black',sans-serif" font-size="28" fill="#fff">LOGO</text>
    <text x="${(x0 + x1) / 2}" y="${y0 + dy + 72}" text-anchor="middle" font-family="'Segoe Script',cursive" font-size="40" fill="#8a5a3a" font-weight="700">Grand Opening</text>`;
  for (let i = 0; i < 16; i++) { const x = x0 + 10 + i * 30; s += `<circle cx="${x}" cy="${y0 + dy + h}" r="9" fill="#fffaf0"/>`; }
  for (let i = 0; i < 16; i++) { const x = x0 + dx * 0.05 + i * 30 + 10; s += `<circle cx="${x + 14}" cy="${y0 + dy - 2}" r="7" fill="#f4e4c8"/>`; }
  return scene('#efe8de', `<ellipse cx="420" cy="${y0 + dy + h + 18}" rx="330" ry="40" fill="#000" opacity=".1"/>` + s, { plateW: 0, plateY: -100, k: 1.05 });
};
D.SK02 = () => {
  const cup = (x, y, c, top) => `<path d="M${x - 40},${y - 50} L${x + 40},${y - 50} L${x + 30},${y} L${x - 30},${y} Z" fill="#c8773a"/>
    ${[-24, -8, 8, 24].map((a) => `<path d="M${x + a},${y - 50} L${x + a * 0.8},${y}" stroke="#a65e2a" stroke-width="2"/>`).join('')}
    ${swirl(x, y - 58, 92, c)}${top}`;
  let s = `<rect x="130" y="420" width="540" height="220" rx="10" fill="#fffaf2" stroke="#e8dccb" stroke-width="3"/>`;
  const cols = ['#f6c1cf', '#fff3e0', '#7a4a32', '#cde8d4'];
  [0, 1].forEach((r) => [0, 1, 2, 3].forEach((i) => {
    const x = 205 + i * 130 + (r ? 0 : 0), y = r ? 630 : 520;
    const top = r ? strawberry(x, y - 122, 0.75) : `<circle cx="${x}" cy="${y - 138}" r="20" fill="#fff" stroke="#c8773a" stroke-width="3"/><text x="${x}" y="${y - 132}" text-anchor="middle" font-family="Arial Black" font-size="13" fill="#c8773a">CC</text>`;
    s += cup(x, y, cols[(i + r) % 4], top);
  }));
  return scene('#efeae4', s, { plateW: 0, plateY: -100 });
};
function box(inner) {
  return `<path d="M200,600 L240,410 L560,410 L600,600 Z" fill="#c69c6d"/>
    <path d="M240,410 L270,250 L530,250 L560,410 Z" fill="#b48a5b"/>
    <path d="M240,410 L560,410" stroke="#9c7447" stroke-width="3"/>
    ${inner}
    <path d="M180,600 L620,600 L640,680 L160,680 Z" fill="#d4ab7a"/>
    <path d="M160,680 L640,680 L640,690 L160,690 Z" fill="#b48a5b"/>
    <text x="400" y="655" text-anchor="middle" font-family="'Segoe Script',cursive" font-size="28" fill="#6b4a2a" font-weight="700">Chum Chum</text>`;
}
D.BT01 = () => {
  const T = tier({ bottom: 590, w: 260, h: 130, color: '#f7d6c4', topColor: '#fbe5d8' });
  const inner = T.s + shells(T, T.bottom, '#fff', 8) + shells(T, T.t + 3, '#fff', 7) +
    `<text x="${T.cx}" y="${T.t + 6}" text-anchor="middle" font-family="'Segoe Script',cursive" font-size="28" fill="#c45570" font-weight="700">love u</text>` +
    frontText(T, '♡ ♡ ♡', '#e8798f', 26) + candle(T.cx + 80, T.t - 12, 50, '#f19bab');
  return scene('#f3ece4', box(inner), { plateW: 0, plateY: -100 });
};
D.BT02 = () => {
  const T = tier({ cx: 340, bottom: 590, w: 220, h: 120, color: '#cfe6d8', topColor: '#dff0e5' });
  const cup = (x, y, c) => `<path d="M${x - 32},${y - 40} L${x + 32},${y - 40} L${x + 24},${y} L${x - 24},${y} Z" fill="#c8773a"/>${swirl(x, y - 46, 72, c)}`;
  const inner = T.s + shells(T, T.bottom, '#fff', 8) + shells(T, T.t + 3, '#fff', 7) +
    `<text x="${T.cx}" y="${T.t + 6}" text-anchor="middle" font-family="'Segoe Script',cursive" font-size="24" fill="#3f7d58" font-weight="700">cheer up</text>` +
    cup(500, 560, '#f6c1cf') + cup(500, 470, '#cfe6d8') + strawberry(500, 410, 0.7);
  return scene('#f0ece6', box(inner), { plateW: 0, plateY: -100 });
};

for (const [code, fn] of Object.entries(D)) {
  defs = [];
  const svg = fn();
  fs.writeFileSync(path.join(OUT, code + '.html'), `<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0;padding:0;overflow:hidden}</style></head><body>${svg}</body></html>`);
}
console.log(Object.keys(D).join(' '));
