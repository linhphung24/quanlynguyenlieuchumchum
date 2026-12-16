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
}
