import 'dart:async';
import 'dart:convert';

import 'package:dio/dio.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';

import 'platform/platform.dart';

// deviceName(), xfilePart(), preloadFiles(), xfileImage(): khác nhau giữa app điện thoại và bản web
export 'platform/platform.dart';

/// App "Chum Chum" (gộp Chat + Công việc + Bán hàng) đăng nhập với `app: 'hub'`:
/// server chỉ cần tài khoản có ít nhất 1 phân hệ và trả danh sách phân hệ trong `user.modules`.
const String kAppId = 'hub';

/// Lỗi API có thông điệp tiếng Việt lấy từ server (`{ error: '...' }`).
class ApiException implements Exception {
  ApiException(this.message, [this.status]);
  final String message;
  final int? status;
  @override
  String toString() => message;
}

String errorMessage(Object e) {
  if (e is ApiException) return e.message;
  if (e is DioException) {
    final data = e.response?.data;
    if (data is Map && data['error'] != null) return data['error'].toString();
    if (e.type == DioExceptionType.connectionTimeout ||
        e.type == DioExceptionType.receiveTimeout ||
        e.type == DioExceptionType.sendTimeout) {
      return 'Mạng chậm hoặc mất kết nối, thử lại sau.';
    }
    if (e.type == DioExceptionType.connectionError)
      return 'Không kết nối được server.';
    return 'Lỗi ${e.response?.statusCode ?? ''}'.trim();
  }
  return e.toString();
}

/// Phiên đăng nhập lưu trong Keychain / Keystore.
class AuthStore {
  static const _s = FlutterSecureStorage(
    aOptions: AndroidOptions(encryptedSharedPreferences: true),
  );

  String baseUrl = '';
  String? accessToken;
  String? refreshToken;
  Map<String, dynamic>? user;

  /// Cửa hàng đang làm việc (nhiều cửa hàng) — gửi kèm mọi request qua header `x-store-id`.
  int? storeId;

  /// Công ty của server đang dùng (1 tài khoản có thể ở nhiều server: bản thật + bản thử nghiệm).
  String companyName = '';
  bool companyTest = false;

  /// Phiên các công ty KHÁC của cùng tài khoản (đăng nhập 1 lần, đổi công ty không cần nhập lại mật khẩu).
  List<Map<String, dynamic>> others = [];

  Future<void> load() async {
    baseUrl = await _s.read(key: 'baseUrl') ?? '';
    storeId = int.tryParse(await _s.read(key: 'storeId') ?? '');
    accessToken = await _s.read(key: 'accessToken');
    refreshToken = await _s.read(key: 'refreshToken');
    final u = await _s.read(key: 'user');
    user = u == null ? null : jsonDecode(u) as Map<String, dynamic>;
    companyName = await _s.read(key: 'companyName') ?? '';
    companyTest = await _s.read(key: 'companyTest') == '1';
    try {
      final o = await _s.read(key: 'companies');
      final list = o == null ? null : jsonDecode(o);
      others = list is List
          ? [
              for (final e in list)
                if (e is Map) e.cast<String, dynamic>(),
            ]
          : [];
    } catch (_) {
      others = [];
    }
  }

  /// Tên công ty hiện ở app (server trả `company` khi đăng nhập). Server cũ → tên miền.
  String get companyLabel => companyName.isNotEmpty
      ? companyName
      : (Uri.tryParse(baseUrl)?.host ?? baseUrl);

  Future<void> _saveCompany(Map<String, dynamic> tokens) async {
    final c = tokens['company'];
    if (c is! Map) return;
    companyName = '${c['name'] ?? ''}'.trim();
    companyTest = c['test'] == true;
    await _s.write(key: 'companyName', value: companyName);
    await _s.write(key: 'companyTest', value: companyTest ? '1' : '0');
  }

  /// Phiên đang dùng → để cất vào danh sách công ty khác khi đổi công ty.
  Map<String, dynamic> snapshot() => {
    'baseUrl': baseUrl,
    'accessToken': accessToken,
    'refreshToken': refreshToken,
    'user': user,
    'storeId': storeId,
    'companyName': companyName,
    'companyTest': companyTest,
  };

  /// Dùng phiên của 1 công ty (đã đăng nhập sẵn) làm phiên hiện tại.
  Future<void> restore(Map<String, dynamic> m) async {
    baseUrl = '${m['baseUrl'] ?? ''}';
    accessToken = m['accessToken'] as String?;
    refreshToken = m['refreshToken'] as String?;
    user = (m['user'] as Map?)?.cast<String, dynamic>();
    companyName = '${m['companyName'] ?? ''}';
    companyTest = m['companyTest'] == true;
    await _s.write(key: 'baseUrl', value: baseUrl);
    await _s.write(key: 'accessToken', value: accessToken);
    await _s.write(key: 'refreshToken', value: refreshToken);
    await _s.write(key: 'user', value: jsonEncode(user));
    await _s.write(key: 'companyName', value: companyName);
    await _s.write(key: 'companyTest', value: companyTest ? '1' : '0');
    await saveStoreId((m['storeId'] as num?)?.toInt());
  }

  Future<void> saveOthers(List<Map<String, dynamic>> list) async {
    others = list;
    await _s.write(key: 'companies', value: jsonEncode(list));
  }

  Future<void> save(Map<String, dynamic> tokens) async {
    accessToken = tokens['accessToken'] as String?;
    refreshToken = tokens['refreshToken'] as String?;
    user = (tokens['user'] as Map?)?.cast<String, dynamic>();
    await _s.write(key: 'baseUrl', value: baseUrl);
    await _s.write(key: 'accessToken', value: accessToken);
    await _s.write(key: 'refreshToken', value: refreshToken);
    await _s.write(key: 'user', value: jsonEncode(user));
    await _saveCompany(tokens);
  }

  /// Cập nhật danh sách phân hệ (server đổi quyền) mà không cần đăng nhập lại.
  Future<void> saveModules(List<String> modules) async {
    if (user == null) return;
    user = {...user!, 'modules': modules};
    await _s.write(key: 'user', value: jsonEncode(user));
  }

  /// Cập nhật vài trường của user (ảnh đại diện, chức vụ...) mà không cần đăng nhập lại.
  Future<void> saveUserFields(Map<String, dynamic> fields) async {
    if (user == null) return;
    user = {...user!, ...fields};
    await _s.write(key: 'user', value: jsonEncode(user));
  }

  Future<void> saveStoreId(int? id) async {
    storeId = id;
    if (id == null) {
      await _s.delete(key: 'storeId');
    } else {
      await _s.write(key: 'storeId', value: '$id');
    }
  }

  Future<void> clear() async {
    accessToken = null;
    refreshToken = null;
    user = null;
    companyName = '';
    companyTest = false;
    others = [];
    await _s.delete(key: 'accessToken');
    await _s.delete(key: 'refreshToken');
    await _s.delete(key: 'user');
    await _s.delete(key: 'companyName');
    await _s.delete(key: 'companyTest');
    await _s.delete(key: 'companies');
  }
}

/// Gọi API server: gắn `Authorization: Bearer`, gặp 401 `token_invalid` thì tự đổi refresh token 1 lần rồi gửi lại.
class ApiClient {
  ApiClient(this.store) {
    dio.interceptors.add(
      InterceptorsWrapper(
        onRequest: (options, handler) {
          options.baseUrl = store.baseUrl;
          final t = store.accessToken;
          if (t != null) options.headers['Authorization'] = 'Bearer $t';
          final st = store.storeId;
          if (st != null && !options.headers.containsKey('x-store-id'))
            options.headers['x-store-id'] = '$st';
          handler.next(options);
        },
        onError: (e, handler) async {
          final res = e.response;
          final retried = e.requestOptions.extra['retried'] == true;
          final isTokenError =
              res?.statusCode == 401 &&
              res?.data is Map &&
              (res!.data as Map)['code'] == 'token_invalid';
          if (!isTokenError || retried || store.refreshToken == null)
            return handler.next(e);
          try {
            await _refreshOnce();
          } catch (_) {
            onSessionExpired?.call();
            return handler.next(e);
          }
          final opts = e.requestOptions
            ..extra['retried'] = true
            ..headers['Authorization'] = 'Bearer ${store.accessToken}';
          // FormData chỉ gửi được 1 lần → dựng lại từ hàm đã lưu (ảnh hoàn thành việc)
          final rebuild = opts.extra['rebuildData'];
          if (rebuild is FormData Function()) opts.data = rebuild();
          try {
            handler.resolve(await dio.fetch(opts));
          } on DioException catch (e2) {
            handler.next(e2);
          }
        },
      ),
    );
  }

  final AuthStore store;
  final Dio dio = Dio(
    BaseOptions(
      connectTimeout: const Duration(seconds: 15),
      receiveTimeout: const Duration(seconds: 90),
      sendTimeout: const Duration(seconds: 180),
    ),
  );

  /// Gọi khi refresh token cũng hết hạn → về màn đăng nhập.
  void Function()? onSessionExpired;

  Future<void>? _refreshing;
  Future<void> _refreshOnce() =>
      _refreshing ??= _doRefresh().whenComplete(() => _refreshing = null);

  Future<void> _doRefresh() async {
    final res = await Dio(BaseOptions(baseUrl: store.baseUrl))
        .post<Map<String, dynamic>>(
          '/api/auth/refresh',
          data: {
            'refreshToken': store.refreshToken,
            'deviceName': deviceName(),
            'app': kAppId,
          },
        );
    await store.save(res.data!);
  }

  /// Đăng nhập lần đầu (không qua interceptor).
  Future<Map<String, dynamic>> login(
    String baseUrl,
    String username,
    String password,
  ) async {
    try {
      final res =
          await Dio(
            BaseOptions(
              baseUrl: baseUrl,
              connectTimeout: const Duration(seconds: 15),
            ),
          ).post<Map<String, dynamic>>(
            '/api/auth/token',
            data: {
              'username': username,
              'password': password,
              'deviceName': deviceName(),
              'app': kAppId,
            },
          );
      return res.data!;
    } on DioException catch (e) {
      throw ApiException(errorMessage(e), e.response?.statusCode);
    }
  }

  Future<dynamic> get(String path, {Map<String, dynamic>? query}) =>
      _wrap(() => dio.get(path, queryParameters: query));
  Future<dynamic> post(String path, {Object? data}) =>
      _wrap(() => dio.post(path, data: data));
  Future<dynamic> patch(String path, {Object? data}) =>
      _wrap(() => dio.patch(path, data: data));
  Future<dynamic> put(String path, {Object? data}) =>
      _wrap(() => dio.put(path, data: data));
  Future<dynamic> delete(
    String path, {
    Map<String, dynamic>? query,
    Object? data,
  }) => _wrap(() => dio.delete(path, queryParameters: query, data: data));

  /// Gửi multipart. [build] được gọi lại nếu phải gửi lại sau khi đổi token.
  Future<dynamic> postForm(
    String path,
    FormData Function() build, {
    void Function(int sent, int total)? onProgress,
  }) => _wrap(
    () => dio.post(
      path,
      data: build(),
      options: Options(extra: {'rebuildData': build}),
      onSendProgress: onProgress,
    ),
  );

  Future<dynamic> _wrap(Future<Response<dynamic>> Function() run) async {
    try {
      return (await run()).data;
    } on DioException catch (e) {
      throw ApiException(errorMessage(e), e.response?.statusCode);
    }
  }

  /// URL ảnh: server trả đường dẫn tương đối (/api/chat/files/...).
  String absoluteUrl(String url) =>
      url.startsWith('http') ? url : '${store.baseUrl}$url';
}
