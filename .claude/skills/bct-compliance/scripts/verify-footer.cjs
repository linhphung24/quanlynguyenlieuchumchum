#!/usr/bin/env node
/**
 * Xác minh footer chuẩn BCT trên WEB THẬT bằng trình duyệt (không thêm tham số chống cache).
 *
 * Usage:
 *   node <skill>/scripts/verify-footer.cjs --base https://tenmien.vn [--sitemap] [--max 40] [--channel msedge]
 *   node <skill>/scripts/verify-footer.cjs --base https://tenmien.vn --pages "/,/san-pham/a/,/blog/bai-1/"
 * Kiểm tra mỗi trang (context mới = khách lần đầu):
 *   - số link chính sách trong <footer> >= --min (mặc định 8)
 *   - có MST và cụm "ngày cấp"/"Đăng ký lần đầu" trong footer
 *   - số JSON-LD chứa MST <= 1 (module không chạy 2 lần), không có lỗi JS
 * Đồng thời kiểm tra 8 route chính sách trả HTTP 200. Exit code 1 nếu có trang lỗi.
 */
const args = Object.fromEntries(
  process.argv.slice(2).reduce((acc, v, i, a) => (v.startsWith("--") ? [...acc, [v.slice(2), a[i + 1] && !a[i + 1].startsWith("--") ? a[i + 1] : true]] : acc), [])
);
let chromium;
try { ({ chromium } = require(require.resolve("playwright", { paths: [process.cwd()] }))); }
catch { console.error("Thiếu playwright: npm i -D playwright"); process.exit(1); }

const base = String(args.base || "").replace(/\/$/, "");
if (!base) { console.error("Cần --base https://tenmien.vn"); process.exit(1); }
const min = Number(args.min || 8);
const max = Number(args.max || 40);
const POLICY = ["/chinh-sach-bao-mat/", "/dieu-khoan-giao-dich/", "/chinh-sach-van-chuyen/", "/chinh-sach-doi-tra/",
  "/phuong-thuc-thanh-toan/", "/chinh-sach-gia/", "/dieu-kien-cung-cap-dich-vu/", "/giai-quyet-khieu-nai/"];
const RE = /chinh-sach|dieu-khoan|phuong-thuc-thanh-toan|giai-quyet|dieu-kien-cung-cap/;

async function listPages() {
  if (args.pages) return String(args.pages).split(",").map((s) => s.trim()).filter(Boolean);
  if (args.sitemap) {
    const xml = await (await fetch(base + "/sitemap.xml")).text();
    const urls = [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1].replace(base, "") || "/");
    return ["/", ...new Set(urls)].slice(0, max);
  }
  return ["/"];
}

(async () => {
  let bad = 0;
  let blocked = 0;
  for (const r of POLICY) {
    const res = await fetch(base + r, { redirect: "follow" }).catch(() => null);
    const ok = res && res.status === 200;
    if (!ok) bad++;
    console.log(`${ok ? "✅" : "❌"} ${res ? res.status : "ERR"} ${r}`);
  }
  const browser = await chromium.launch(args.channel ? { channel: args.channel } : {});
  for (const u of await listPages()) {
    const ctx = await browser.newContext();
    const p = await ctx.newPage();
    const errs = [];
    p.on("pageerror", (e) => errs.push(e.message.slice(0, 80)));
    try {
      const resp = await p.goto(base + u, { waitUntil: "load", timeout: 45000 });
      const st = resp && resp.status();
      if (st === 403 || st === 429) {
        blocked++;
        console.log(`⚠️  ${u}  HTTP ${st}: CDN/WAF chặn trình duyệt tự động — KHÔNG vượt chặn; nhờ người dùng mở trang này (tab ẩn danh) và xác nhận footer.`);
        await ctx.close();
        continue;
      }
      await p.waitForTimeout(3500);
      const r = await p.evaluate((src) => {
        const re = new RegExp(src);
        const f = [...document.querySelectorAll("footer")];
        const txt = f.map((x) => x.innerText).join(" ");
        const hrefs = new Set([...document.querySelectorAll("footer a")].map((a) => (a.getAttribute("href") || "").replace(/\/?$/, "/")).filter((h) => re.test(h)));
        const mst = (txt.match(/\b\d{10}(-\d{3})?\b/) || [])[0] || "";
        return {
          footers: f.length, links: hrefs.size, mst: !!mst,
          ngayCap: /ngày cấp|đăng ký lần đầu|cấp ngày/i.test(txt),
          ld: mst ? [...document.querySelectorAll('script[type="application/ld+json"]')].filter((s) => s.textContent.includes(mst)).length : 0,
        };
      }, RE.source);
      const ok = r.links >= min && r.mst && r.ngayCap && r.ld <= 1 && !errs.length;
      if (!ok) bad++;
      console.log(`${ok ? "✅" : "❌"} ${u}  links=${r.links} mst=${r.mst} ngayCap=${r.ngayCap} jsonld=${r.ld} footers=${r.footers}${errs.length ? " ERR:" + errs.join("|") : ""}`);
    } catch (e) { bad++; console.log(`❌ ${u} FAIL ${e.message.split("\n")[0]}`); }
    await ctx.close();
  }
  await browser.close();
  console.log(bad ? `\n${bad} mục chưa đạt — xem references/deploy-verify-pitfalls.md` : "\nTất cả trang kiểm tra được đều đạt.");
  if (blocked) console.log(`${blocked} trang bị chặn trình duyệt tự động → cần người dùng kiểm tra tay. Không được báo "đã xác minh" cho các trang này.`);
  process.exit(bad ? 1 : blocked ? 2 : 0);
})();
