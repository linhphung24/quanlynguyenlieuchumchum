/// Server bản thật (Công ty TNHH Chum Chum).
const String kProdServerUrl = 'https://kho.chumchumbakery.com';

/// Server thử nghiệm (CSDL demo riêng — tài khoản test1…, Apple review).
const String kTestServerUrl = 'https://test.chumchumbakery.com';

/// Các server (= công ty) app thử đăng nhập. Tài khoản có ở server nào thì thuộc công ty đó; có ở nhiều server
/// → chọn công ty sau khi đăng nhập. Không còn ô "Đổi địa chỉ server": người dùng (kể cả Apple review) chỉ cần
/// tên đăng nhập + mật khẩu. Ghi đè khi build: `--dart-define=COMPANY_SERVERS=https://a,https://b`.
const String _kServersDefine = String.fromEnvironment('COMPANY_SERVERS');

List<String> get kCompanyServers {
  final custom = [
    for (final s in _kServersDefine.split(','))
      if (s.trim().isNotEmpty) s.trim().replaceAll(RegExp(r'/+$'), ''),
  ];
  return custom.isNotEmpty ? custom : const [kProdServerUrl, kTestServerUrl];
}

/// Bảng màu tiệm bánh — giống bản web.
class Brand {
  static const orange = 0xFFC8773A;
  static const cream = 0xFFFDF6EC;
  static const brown = 0xFF1A0F07;

  // Phong cách C "Đậm & rõ" (16/12/2026) — khớp bảng màu Tailwind của web (tailwind.config.ts)
  static const bg = 0xFFF4EFE8; // nền trang be
  static const muted = 0xFF7A6656; // chữ phụ
  static const faint = 0xFFA8968A; // chữ mờ / gợi ý
  static const line = 0xFFE6DCCF; // đường kẻ, viền
  static const lineStrong = 0xFFD6C7B6;
  static const sub = 0xFF5B4A3B; // chữ phụ đậm
  static const surface50 = 0xFFF8F4EF;
  static const surface100 = 0xFFF1EAE1;
  static const danger = 0xFF8C1D16; // chữ đỏ (hết / lỗi / quá hạn)
  static const dangerMid = 0xFFB3261E;
  static const dangerSoft = 0xFFF6B6B0;
  static const dangerBg = 0xFFFBD9D6;
  static const dangerBgLight = 0xFFFDEEEC;
  static const good = 0xFF1F5E3A; // chữ xanh (tốt / đã duyệt)
  static const goodMid = 0xFF2E7D4F;
  static const goodSoft = 0xFFB9DFC6;
  static const goodBg = 0xFFEEF7F1;
  static const warn = 0xFF6B3A10; // chữ vàng cảnh báo
  static const warnSoft = 0xFFFDD39A;
  static const warnBg = 0xFFFFE7C7;
  static const warnBgLight = 0xFFFFF7EC;
  static const orangeBg = 0xFFFDF4EA;

  /// Chữ cam trên nền sáng (link, chữ nhấn): đậm hơn `orange` để đọc rõ. `orange` chỉ dùng cho hình, gạch chân, nền icon.
  static const link = 0xFFA35A24;
}
