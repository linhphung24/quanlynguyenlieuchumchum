/// Server bản thật.
const String kProdServerUrl = 'https://kho.chumchumbakery.com';

/// Địa chỉ server mặc định (sửa được ở màn hình đăng nhập). Bản cho người thử (Google Play Closed testing) build kèm
/// `--dart-define=SERVER_URL=https://test.chumchumbakery.com` → trỏ vào môi trường thử nghiệm (CSDL riêng).
const String kDefaultServerUrl = String.fromEnvironment('SERVER_URL', defaultValue: kProdServerUrl);

/// Bản build trỏ vào server thử nghiệm → màn đăng nhập hiện nhãn "Bản thử nghiệm".
const bool kIsTestBuild = kDefaultServerUrl != kProdServerUrl;

/// Bản iOS gửi TestFlight / Apple review (`--dart-define=HIDE_TEST_LABEL=true`): ẩn nhãn "Bản thử nghiệm"
/// (Apple hay từ chối app trông như bản beta). Vẫn trỏ [kDefaultServerUrl] và vẫn đổi được server.
const bool kHideTestLabel = bool.fromEnvironment('HIDE_TEST_LABEL');

/// Hiện nhãn "Bản thử nghiệm" ở màn đăng nhập.
const bool kShowTestLabel = kIsTestBuild && !kHideTestLabel;

/// Bảng màu tiệm bánh — giống bản web.
class Brand {
  static const orange = 0xFFC8773A;
  static const cream = 0xFFFDF6EC;
  static const brown = 0xFF1A0F07;
}
