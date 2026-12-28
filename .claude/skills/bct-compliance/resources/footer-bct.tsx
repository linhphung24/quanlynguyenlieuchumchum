import React from "react";

export interface BctFooterConfig {
  legalName: string;
  brandName?: string;
  taxCode: string;
  businessLicenseNo: string;
  licenseIssueDate: string;
  /** Ngày đăng ký thay đổi gần nhất (nếu có), VD "14/11/2025" */
  licenseUpdatedDate?: string;
  licenseIssuePlace: string;
  address: string;
  representativeName: string;
  representativeTitle?: string;
  contactPhone: string;
  contactEmail: string;
  workingHours?: string;
  /**
   * CHỈ điền URL xác thực thật do Bộ Công Thương cấp sau khi hồ sơ được duyệt
   * (VD: "http://online.gov.vn/Home/WebDetails/123456").
   * TUYỆT ĐỐI KHÔNG gắn logo giả khi chưa có URL thật.
   */
  bctApprovalUrl?: string;
  bctApprovalType?: "notified" | "registered";
}

// 8 mục tài liệu trên cổng online.gov.vn ⇒ 8 trang chính sách (xem references/portal-online-gov-vn.md)
const MANDATORY_POLICY_LINKS = [
  { href: "/chinh-sach-bao-mat", label: "Chính sách bảo mật thông tin cá nhân" },
  { href: "/dieu-khoan-giao-dich", label: "Điều khoản giao dịch chung" },
  { href: "/chinh-sach-van-chuyen", label: "Chính sách vận chuyển và giao nhận" },
  { href: "/chinh-sach-doi-tra", label: "Cung cấp dịch vụ, đổi trả & hoàn tiền" },
  { href: "/phuong-thuc-thanh-toan", label: "Phương thức thanh toán" },
  { href: "/chinh-sach-gia", label: "Chính sách giá" },
  { href: "/dieu-kien-cung-cap-dich-vu", label: "Điều kiện cung cấp hàng hóa, dịch vụ" },
  { href: "/giai-quyet-khieu-nai", label: "Giải quyết phản ánh, khiếu nại" },
] as const;

function isValidOfficialBctUrl(url?: string): boolean {
  if (!url) return false;
  try {
    const parsed = new URL(url);
    return (
      (parsed.protocol === "http:" || parsed.protocol === "https:") &&
      (parsed.hostname === "online.gov.vn" ||
        parsed.hostname.endsWith(".online.gov.vn"))
    );
  } catch {
    return false;
  }
}

export function BctCompliantFooter({ config }: { config: BctFooterConfig }) {
  const showVerifiedBadge = isValidOfficialBctUrl(config.bctApprovalUrl);

  return (
    <footer
      aria-label="Thông tin pháp lý và chính sách thương mại điện tử"
      className="border-t border-slate-200 bg-slate-950 text-slate-200"
    >
      <div className="mx-auto max-w-7xl px-4 py-12 sm:px-6 lg:px-8">
        <div className="grid grid-cols-1 gap-10 md:grid-cols-12">
          {/* Cột 1: Thông tin định danh chủ sở hữu bắt buộc theo NĐ 248/2026/NĐ-CP */}
          <div className="space-y-3 md:col-span-7">
            <h2 className="text-base font-bold uppercase tracking-wide text-white">
              {config.legalName}
            </h2>
            <ul className="space-y-1.5 text-sm leading-relaxed text-slate-300">
              <li>
                <span className="font-medium text-slate-100">
                  Mã số thuế / Số ĐKKD:{" "}
                </span>
                {config.businessLicenseNo || config.taxCode} — Cấp ngày{" "}
                {config.licenseIssueDate}
                {config.licenseUpdatedDate ? ` (thay đổi gần nhất ngày ${config.licenseUpdatedDate})` : ""}{" "}
                tại {config.licenseIssuePlace}
              </li>
              <li>
                <span className="font-medium text-slate-100">
                  Địa chỉ trụ sở:{" "}
                </span>
                {config.address}
              </li>
              <li>
                <span className="font-medium text-slate-100">
                  Người đại diện theo pháp luật:{" "}
                </span>
                {config.representativeName}
                {config.representativeTitle
                  ? ` (${config.representativeTitle})`
                  : ""}
              </li>
              <li>
                <span className="font-medium text-slate-100">Điện thoại: </span>
                <a
                  href={`tel:${config.contactPhone.replace(/\s+/g, "")}`}
                  className="hover:text-white hover:underline"
                >
                  {config.contactPhone}
                </a>
                {" | "}
                <span className="font-medium text-slate-100">Email: </span>
                <a
                  href={`mailto:${config.contactEmail}`}
                  className="hover:text-white hover:underline"
                >
                  {config.contactEmail}
                </a>
              </li>
              {config.workingHours && (
                <li>
                  <span className="font-medium text-slate-100">
                    Giờ làm việc:{" "}
                  </span>
                  {config.workingHours}
                </li>
              )}
            </ul>
          </div>

          {/* Cột 2: 8 liên kết chính sách bắt buộc */}
          <div className="space-y-3 md:col-span-5">
            <h3 className="text-sm font-semibold uppercase tracking-wide text-white">
              Chính sách &amp; Quy định chung
            </h3>
            <nav aria-label="Chính sách bắt buộc Bộ Công Thương">
              <ul className="space-y-2 text-sm text-slate-300">
                {MANDATORY_POLICY_LINKS.map((link) => (
                  <li key={link.href}>
                    <a
                      href={link.href}
                      className="transition-colors hover:text-white hover:underline"
                    >
                      {link.label}
                    </a>
                  </li>
                ))}
              </ul>
            </nav>

            {/* Chỉ hiển thị xác nhận BCT khi đã có link online.gov.vn hợp lệ */}
            {showVerifiedBadge && config.bctApprovalUrl && (
              <div className="pt-4">
                <a
                  href={config.bctApprovalUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-2 rounded-md border border-emerald-500/40 bg-emerald-950/60 px-3 py-2 text-xs font-medium text-emerald-200 hover:bg-emerald-900/60"
                >
                  <span>
                    {config.bctApprovalType === "registered"
                      ? "Đã đăng ký với Bộ Công Thương (Xác thực tại online.gov.vn)"
                      : "Đã thông báo Bộ Công Thương (Xác thực tại online.gov.vn)"}
                  </span>
                </a>
              </div>
            )}
          </div>
        </div>

        <div className="mt-10 border-t border-slate-800 pt-6 text-xs text-slate-400">
          © {new Date().getFullYear()} {config.brandName || config.legalName}. Bảo
          lưu mọi quyền.
        </div>
      </div>
    </footer>
  );
}
