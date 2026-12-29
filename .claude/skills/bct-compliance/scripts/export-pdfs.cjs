#!/usr/bin/env node
/**
 * Xuất bộ hồ sơ PDF khớp 8 mục tài liệu trên cổng online.gov.vn từ các trang chính sách ĐANG CHẠY.
 *
 * Usage (chạy trong thư mục dự án có cài playwright):
 *   node <skill>/scripts/export-pdfs.cjs --config bct-config.json --base https://tenmien.vn --out ho-so-bct
 * Tùy chọn:
 *   --selector ".policy-doc"   CSS chứa nội dung chính sách (mặc định thử .policy-doc, article, main)
 *   --channel msedge|chrome     dùng trình duyệt hệ thống khi chưa `npx playwright install chromium`
 *   --city "Hà Nội"             địa danh ở dòng ký tên (mặc định lấy từ địa chỉ)
 *   --local dist               đọc HTML từ thư mục build/dự án (route/index.html) thay vì mở web.
 *                              Dùng khi CDN/WAF chặn trình duyệt tự động (403). KHÔNG tìm cách vượt chặn.
 */
const fs = require("fs");
const path = require("path");

const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, v, i, a) => (v.startsWith("--") ? [...acc, [v.slice(2), a[i + 1] && !a[i + 1].startsWith("--") ? a[i + 1] : true]] : acc), [])
);
let chromium;
try { ({ chromium } = require(require.resolve("playwright", { paths: [process.cwd()] }))); }
catch { console.error("Thiếu playwright trong dự án: npm i -D playwright"); process.exit(1); }

const cfg = JSON.parse(fs.readFileSync(path.resolve(args.config || "bct-config.json"), "utf8"));
const base = String(args.base || cfg.baseUrl).replace(/\/$/, "");
const OUT = path.resolve(args.out || "ho-so-bct");
const R = Object.assign({
  privacy: "/chinh-sach-bao-mat/", complaint: "/giai-quyet-khieu-nai/", price: "/chinh-sach-gia/",
  payment: "/phuong-thuc-thanh-toan/", conditions: "/dieu-kien-cung-cap-dich-vu/",
  returnService: "/chinh-sach-doi-tra/", shipping: "/chinh-sach-van-chuyen/", terms: "/dieu-khoan-giao-dich/",
}, cfg.policyRoutes || {});
const city = args.city || (cfg.address || "").split(",").map((s) => s.trim()).filter(Boolean).slice(-2, -1)[0]?.replace(/^(Tỉnh|Thành phố|TP\.?)\s*/i, "") || "";

const support = {
  title: "Hình thức hỗ trợ trực tuyến", url: base + R.complaint,
  body: `<table><tr><th>Kênh hỗ trợ</th><th>Thông tin</th><th>Thời gian</th></tr>
    ${(cfg.supportChannels || [
      ["Hotline", cfg.contactPhone, cfg.workingHours || ""],
      ["Email", cfg.contactEmail, "Tiếp nhận 24/7"],
    ]).map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join("")}</tr>`).join("")}</table>
    <p>Phản ánh, khiếu nại xử lý theo quy trình công bố tại ${base + R.complaint}</p>`,
};
const slots = [
  ["01-Chinh-sach-bao-mat.pdf", "Chính sách bảo mật", [R.privacy]],
  ["02-Phuong-thuc-tiep-nhan-giai-quyet-khieu-nai.pdf", "Phương thức tiếp nhận và giải quyết phản ánh, yêu cầu, khiếu nại", [R.complaint]],
  ["03-Chinh-sach-gia.pdf", "Chính sách giá", [R.price]],
  ["04-Chinh-sach-thanh-toan.pdf", "Chính sách về thanh toán", [R.payment]],
  ["05-Dieu-kien-han-che-cung-cap-hang-hoa-dich-vu.pdf", "Các điều kiện hoặc hạn chế trong việc cung cấp hàng hóa hoặc dịch vụ", [R.conditions, R.terms]],
  ["06-Chinh-sach-giao-hang-cung-cap-dich-vu-cham-dut-hoan-tien.pdf", "Chính sách giao hàng, đổi trả, hoàn tiền / cung cấp dịch vụ, chấm dứt dịch vụ", [R.returnService, R.shipping]],
  ["07-Hinh-thuc-ho-tro-truc-tuyen.pdf", "Hình thức hỗ trợ trực tuyến", [support]],
  ["08-Tai-lieu-khac-Dieu-khoan-giao-dich-chung.pdf", "Tài liệu khác", [R.terms]],
];

const css = `*{box-sizing:border-box}body{font-family:"Times New Roman",Times,serif;font-size:12.5pt;line-height:1.5;color:#111;margin:0}
.head{display:flex;justify-content:space-between;gap:12mm;border-bottom:1.5px solid #111;padding-bottom:3mm;margin-bottom:6mm;font-size:11pt}
.head>div{text-align:center}.head>div:last-child{white-space:nowrap;font-size:10.5pt}.head b{display:block}h1{text-align:center;font-size:15.5pt;text-transform:uppercase;margin:4mm 0 2mm}
.sub{text-align:center;font-style:italic;margin-bottom:6mm}h2{font-size:13pt;margin:5mm 0 2mm}h3{font-size:12.5pt;margin:3mm 0 1.5mm;font-style:italic}
h2,h3{break-after:avoid}p{margin:1.5mm 0;text-align:justify}ul,ol{margin:1mm 0 2mm;padding-left:7mm}li{margin:.8mm 0;text-align:justify}a{color:#111;text-decoration:none}
table{width:100%;border-collapse:collapse;margin:2mm 0 4mm;font-size:12pt}td,th{border:1px solid #444;padding:2mm 2.5mm;vertical-align:top;text-align:left}
th{background:#eee}td.k{width:36%;font-weight:bold}.sign{margin-top:12mm;display:flex;justify-content:flex-end;page-break-inside:avoid}
.sign div{text-align:center;width:78mm}.note{border:1px dashed #777;padding:3mm;font-size:11pt;margin-top:5mm}.pb{page-break-before:always}`;
const header = `<div class="head"><div><b>${cfg.legalName}</b>MST: ${cfg.taxCode}<br/>Website: ${cfg.domainName}</div>
<div><b>CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM</b><b><u>Độc lập - Tự do - Hạnh phúc</u></b></div></div>`;
const sign = `<div class="sign"><div><i>${city}, ngày ..... tháng ..... năm 20.....</i><br/><b>NGƯỜI ĐẠI DIỆN THEO PHÁP LUẬT</b><br/>
<i>(Ký, ghi rõ họ tên và đóng dấu)</i><br/><br/><br/><br/><br/><b>${cfg.representativeName}</b></div></div>`;
const wrap = (x) => `<!doctype html><html lang="vi"><head><meta charset="utf-8"/><style>${css}</style></head><body>${header}${x}</body></html>`;
const pdfOpts = {
  format: "A4", printBackground: true, displayHeaderFooter: true, headerTemplate: "<div></div>",
  footerTemplate: `<div style="font-size:8pt;width:100%;text-align:center;color:#555;font-family:Times New Roman">${cfg.domainName} · Trang <span class="pageNumber"></span>/<span class="totalPages"></span></div>`,
  margin: { top: "18mm", bottom: "20mm", left: "16mm", right: "16mm" },
};

async function grab(page, route) {
  const url = base + route;
  if (args.local) {
    const file = path.join(path.resolve(args.local), route.replace(/^\/|\/$/g, ""), "index.html");
    if (!fs.existsSync(file)) throw new Error(`Không thấy ${file}`);
    await page.setContent(fs.readFileSync(file, "utf8").replace(/<script[\s\S]*?<\/script>/gi, ""), { waitUntil: "domcontentloaded" });
  } else {
    const res = await page.goto(url, { waitUntil: "load", timeout: 45000 }); // không dùng networkidle: Kaspersky giữ kết nối dài trong mọi trang
    const st = res && res.status();
    if (st === 403 || st === 429) throw new Error(`${url} trả về ${st}: CDN/WAF đang chặn trình duyệt tự động. Chạy lại với --local <thư mục build> (không vượt chặn).`);
    if (st !== 200) throw new Error(`${url} trả về ${st} — sửa trước khi xuất PDF`);
  }
  return page.evaluate(({ sel, url }) => {
    const pick = sel ? [sel] : [".policy-doc", "article", "main"];
    let el = null; for (const s of pick) { el = document.querySelector(s); if (el) break; }
    if (!el) el = document.body;
    const c = el.cloneNode(true);
    c.querySelectorAll("script,style,nav,header,footer,form,button,iframe,svg,.site-footer,.site-header").forEach((n) => n.remove());
    const h1 = document.querySelector("h1");
    c.querySelectorAll("h1").forEach((n) => n.remove());
    return { title: (h1 ? h1.textContent : document.title).trim(), body: c.innerHTML, url };
  }, { sel: args.selector || null, url });
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch(args.channel ? { channel: args.channel } : {});
  const page = await browser.newPage();
  const cache = {};
  for (const [, , parts] of slots) for (const p of parts) if (typeof p === "string" && !cache[p]) cache[p] = await grab(page, p);

  const rows = [["Tên tổ chức (theo ĐKKD)", cfg.legalName], ["Mã số doanh nghiệp / MST", cfg.taxCode], ["Ngày cấp lần đầu", cfg.licenseIssueDate],
    ["Đăng ký thay đổi gần nhất", cfg.licenseUpdatedDate || "—"], ["Nơi cấp", cfg.licenseIssuePlace], ["Địa chỉ trụ sở", cfg.address],
    ["Người đại diện theo pháp luật", `${cfg.representativeName} — ${cfg.representativeTitle || ""}`],
    ["Điện thoại / Email trên ĐKKD", `${cfg.registeredPhone || cfg.contactPhone} / ${cfg.registeredEmail || cfg.contactEmail}`],
    ["Hotline / Email hỗ trợ trên website", `${cfg.contactPhone} / ${cfg.contactEmail}`], ["Tên miền", cfg.domainName],
    ["Hàng hóa / dịch vụ", cfg.goodsDescription || ""]];
  const info = wrap(`<h1>Bảng thông tin kê khai hồ sơ thông báo</h1><div class="sub">${base}</div>
    <h2>I. Thông tin chủ sở hữu</h2><table>${rows.map(([k, v]) => `<tr><td class="k">${k}</td><td>${v}</td></tr>`).join("")}</table>
    <h2>II. Tệp tải lên theo 8 mục trên cổng</h2><table><tr><th>STT</th><th>Mục</th><th>File</th></tr>
    ${slots.map(([f, l], i) => `<tr><td>${i + 1}</td><td>${l}</td><td>${f}</td></tr>`).join("")}</table>
    <h2>III. Đường dẫn chính sách</h2><ul>${Object.values(cache).map((c) => `<li>${c.title}: ${c.url}</li>`).join("")}</ul>
    <div class="note"><b>Lưu ý:</b> Bảng tổng hợp để chép khi khai trên online.gov.vn, không thay thế biểu mẫu chính thức.</div>`);
  await page.setContent(info, { waitUntil: "load" });
  await page.pdf({ ...pdfOpts, path: path.join(OUT, "00-Bang-thong-tin-ke-khai.pdf") });
  console.log("OK 00-Bang-thong-tin-ke-khai.pdf");

  for (const [file, , parts] of slots) {
    const secs = parts.map((p) => (typeof p === "string" ? cache[p] : p));
    const html = wrap(secs.map((s, i) => `<h1${i ? ' class="pb"' : ""}>${s.title}</h1><div class="sub">Công bố tại: ${s.url}</div>${s.body}`).join("") + sign);
    // Ô ký tên không được đứng riêng 1 trang trắng: thu cỡ chữ dần tới khi vừa cùng trang với nội dung
    const pages = async (h) => {
      await page.setContent(h, { waitUntil: "load" });
      return ((await page.pdf(pdfOpts)).toString("latin1").match(/\/Type\s*\/Page\b/g) || []).length;
    };
    let out = html;
    let fits = false;
    for (const pt of [12.5, 12, 11.5, 11]) {
      out = html.replace("</style>", `body{font-size:${pt}pt}${pt < 12.5 ? "h2{margin:4mm 0 1.5mm}.sign{margin-top:8mm}" : ""}</style>`);
      if ((await pages(out)) === (await pages(out.replace(sign, "")))) { fits = true; break; }
    }
    // Vẫn không vừa → đẩy mục cuối cùng sang trang ký để trang đó có nội dung
    if (!fits) out = html;
    await page.setContent(out, { waitUntil: "load" });
    if (!fits) {
      await page.evaluate(() => {
        const hs = document.querySelectorAll("h2");
        if (hs.length) hs[hs.length - 1].style.breakBefore = "page";
      });
    }
    await page.pdf({ ...pdfOpts, path: path.join(OUT, file) });
    console.log("OK", file);
  }
  await browser.close();
  console.log("\nThư mục hồ sơ:", OUT, "\nNhắc người dùng: ký + đóng dấu (hoặc ký số) trước khi tải lên; thêm ĐKKD và giấy tờ tên miền.");
})().catch((e) => { console.error("LỖI:", e.message); process.exit(1); });
