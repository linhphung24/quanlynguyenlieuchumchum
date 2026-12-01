import 'package:flutter/foundation.dart';

import '../api/api_client.dart';

/// Trạng thái đăng nhập dùng chung toàn app.
class Session extends ChangeNotifier {
  Session() {
    api.onSessionExpired = () {
      if (isLoggedIn) _signOutLocal(message: 'Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại.');
    };
  }

  final AuthStore store = AuthStore();
  late final ApiClient api = ApiClient(store);

  /// Thông báo hiện ở màn đăng nhập (vd phiên hết hạn).
  String? notice;

  bool get isLoggedIn => store.refreshToken != null && store.user != null;
  Map<String, dynamic> get user => store.user ?? const {};
  String get displayName => '${user['DisplayName'] ?? user['FullName'] ?? user['Username'] ?? ''}';
  String get baseUrl => store.baseUrl;

  /// Chạy trước khi dừng phiên (gỡ đăng ký thông báo...).
  Future<void> Function()? beforeLogout;

  Future<void> init() => store.load();

  Future<void> login(String baseUrl, String username, String password) async {
    final url = baseUrl.trim().replaceAll(RegExp(r'/+$'), '');
    final tokens = await api.login(url, username.trim(), password);
    store.baseUrl = url;
    await store.save(tokens);
    notice = null;
    notifyListeners();
  }

  Future<void> logout() async {
    try {
      await beforeLogout?.call();
      await api.post('/api/auth/logout', data: {'refreshToken': store.refreshToken});
    } catch (_) {
      // Mất mạng vẫn cho đăng xuất trên máy
    }
    await _signOutLocal();
  }

  Future<void> _signOutLocal({String? message}) async {
    notice = message;
    await store.clear();
    notifyListeners();
  }
}
