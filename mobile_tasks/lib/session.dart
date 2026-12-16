import 'package:dio/dio.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';

import 'api.dart';
import 'app_update.dart';
import 'config.dart';
import 'features/chat/chat_services.dart';
import 'models.dart';
import 'push.dart';

/// Phân hệ của app "Chum Chum" (server trả trong `user.modules`).
class AppModule {
  static const chat = 'chat';
  static const tasks = 'tasks';
  static const sales = 'sales';

  /// Duyệt hóa đơn điện tử + sửa đơn đã thanh toán (Quản lý / Kế toán / Thủ kho).
  static const salesReview = 'sales_review';

  /// Chấm công — quản lý bật cho từng nhân viên ở phân hệ Nhân sự (web).
  static const attendance = 'attendance';
}

/// Trạng thái đăng nhập dùng chung toàn app.
class Session extends ChangeNotifier {
  Session() {
    api.onSessionExpired = () {
      if (isLoggedIn)
        _signOutLocal(
          message: 'Phiên đăng nhập đã hết hạn, vui lòng đăng nhập lại.',
        );
    };
  }

  final AuthStore store = AuthStore();
  late final ApiClient api = ApiClient(store);
  late final PushService push = PushService(api);
  late final ChatServices chat = ChatServices(this);

  /// Tăng mỗi khi có thông báo việc bếp lúc app đang mở → màn Công việc / Dashboard tự tải lại.
  final taskPushTick = ValueNotifier<int>(0);

  final navigatorKey = GlobalKey<NavigatorState>();
  final messengerKey = GlobalKey<ScaffoldMessengerState>();

  /// Cập nhật app ngay trong app (Android cài từ Google Play).
  late final AppUpdater updater = AppUpdater(messengerKey);

  /// Thông báo hiện ở màn đăng nhập (vd phiên hết hạn).
  String? notice;

  bool get isLoggedIn => store.refreshToken != null && store.user != null;
  Map<String, dynamic> get user => store.user ?? const {};
  String get displayName =>
      '${user['DisplayName'] ?? user['FullName'] ?? user['Username'] ?? ''}';
  String get role => '${user['Role'] ?? ''}'.toLowerCase();
  String get baseUrl => store.baseUrl;

  /// Chức vụ hiện ở góc app: chức vụ quản trị đặt, không có thì theo vai trò.
  String get positionLabel {
    final p = '${user['Position'] ?? ''}'.trim();
    if (p.isNotEmpty) return p;
    final l = '${user['RoleLabel'] ?? ''}'.trim();
    return l.isNotEmpty ? l : roleLabelOf(role);
  }

  /// Ảnh đại diện (URL đầy đủ) — null = chưa có.
  String? get avatarUrl => absoluteUrl('${user['AvatarUrl'] ?? ''}');

  String? absoluteUrl(String u) {
    if (u.isEmpty) return null;
    return u.startsWith('http') ? u : '$baseUrl$u';
  }

  /// Hồ sơ mới từ server (dashboard `me`, màn Tài khoản) → lưu + vẽ lại góc app.
  Future<void> updateMe(Map<String, dynamic> me) async {
    const keys = [
      'FullName',
      'DisplayName',
      'Role',
      'RoleLabel',
      'Position',
      'AvatarUrl',
    ];
    final fields = {
      for (final k in keys)
        if (me.containsKey(k)) k: me[k],
    };
    if (fields.entries.every(
      (e) => '${user[e.key] ?? ''}' == '${e.value ?? ''}',
    ))
      return;
    await store.saveUserFields(fields);
    notifyListeners();
  }

  /// Phân hệ được dùng. Server cũ (chưa có `modules`) → coi như chỉ có Công việc (app Bếp trước đây).
  List<String> get modules {
    final m = user['modules'];
    if (m is List) return [for (final e in m) '$e'];
    return const [AppModule.tasks];
  }

  bool has(String module) => modules.contains(module);

  /// Dashboard trả `modules` mới nhất (admin vừa bật/tắt ô) → áp dụng ngay.
  Future<void> updateModules(List<String> m) async {
    final cur = modules;
    if (m.length == cur.length && m.every(cur.contains)) return;
    await store.saveModules(m);
    notifyListeners();
  }

  /// Cửa hàng được làm việc (server trả ở dashboard `stores`). Rỗng = 1 cửa hàng / server cũ.
  List<StoreBrief> stores = const [];

  int? get storeId => store.storeId;

  StoreBrief? get currentStore {
    for (final s in stores) {
      if (s.id == storeId) return s;
    }
    return null;
  }

  /// Dashboard trả danh sách cửa hàng + cửa hàng server đang dùng cho request này.
  Future<void> updateStores(List<StoreBrief> list, int? serverStoreId) async {
    stores = list;
    final cur = store.storeId;
    if (list.isEmpty) {
      notifyListeners();
      return;
    }
    // Chưa chọn / cửa hàng đã chọn không còn được phép → theo server
    if (cur == null || !list.any((s) => s.id == cur)) {
      await store.saveStoreId(serverStoreId ?? list.first.id);
    }
    notifyListeners();
  }

  /// Tải danh sách cửa hàng khi chưa qua Dashboard (vào thẳng màn Công việc). Server cũ / lỗi → bỏ qua.
  Future<void> loadStores() async {
    if (stores.isNotEmpty) return;
    try {
      final d = await api.get('/api/stores');
      final raw = d is Map ? d['stores'] : null;
      if (raw is! List) return;
      await updateStores([
        for (final e in raw)
          if (e is Map) StoreBrief.fromJson(e.cast<String, dynamic>()),
      ], (d['storeId'] as num?)?.toInt());
    } catch (_) {}
  }

  Future<void> selectStore(int id) async {
    if (id == store.storeId) return;
    await store.saveStoreId(id);
    taskPushTick.value++;
    notifyListeners();
  }

  /// Có ô Bán hàng: xem ca hoặc duyệt đơn bán.
  bool get hasSales => has(AppModule.sales) || has(AppModule.salesReview);

  /// Các ô trên dashboard (Bán hàng tính 1 dù có cả xem ca lẫn duyệt).
  List<String> get tiles => [
    if (has(AppModule.attendance)) AppModule.attendance,
    if (has(AppModule.chat)) AppModule.chat,
    if (has(AppModule.tasks)) AppModule.tasks,
    if (hasSales) AppModule.sales,
  ];

  /// Quyền Công việc sản xuất — cập nhật mỗi lần tải danh sách việc (server trả `rights`).
  TaskRights? rights;

  /// Quản lý được giao việc / hoàn tác (server vẫn kiểm tra quyền `Menu_ProductionTasks` create).
  bool get canAssign =>
      rights?.create ?? (role == 'admin' || role == 'manager');

  TaskRights get effectiveRights =>
      rights ??
      TaskRights(
        view: true,
        create: canAssign,
        edit: canAssign || role == 'thobanh',
      );

  Future<void> init() => store.load();

  /// Công ty đang làm việc + các công ty khác của tài khoản (đổi ở Cài đặt).
  String get companyName => store.companyLabel;
  bool get companyTest => store.companyTest;
  List<Map<String, dynamic>> get otherCompanies => store.others;

  /// Đăng nhập trên mọi server (= công ty) cùng lúc. Có ở 1 công ty → vào luôn (trả list 1 phần tử, đã kích hoạt).
  /// Có ở nhiều công ty → trả danh sách để màn đăng nhập cho chọn rồi gọi [chooseCompany].
  /// Bản web luôn dùng server của chính tên miền đang mở (không gọi chéo tên miền).
  Future<List<CompanyLogin>> login(String username, String password) async {
    final servers = kIsWeb ? [Uri.base.origin] : kCompanyServers;
    final results = await Future.wait(
      servers.map((url) async {
        try {
          return (
            url,
            await api.login(url, username.trim(), password),
            null as Object?,
          );
        } catch (e) {
          return (url, null as Map<String, dynamic>?, e as Object?);
        }
      }),
    );
    final ok = [
      for (final r in results)
        if (r.$2 != null) CompanyLogin(r.$1, r.$2!),
    ];
    if (ok.isEmpty) throw _bestLoginError([for (final r in results) r.$3!]);
    if (ok.length == 1) await chooseCompany(ok, 0);
    return ok;
  }

  /// Không đăng nhập được ở đâu: ưu tiên lỗi cụ thể (không có quyền, bị chặn tạm...) hơn "sai mật khẩu",
  /// "sai mật khẩu" hơn lỗi mạng (tài khoản chỉ có ở 1 server, server kia không cần trả lời).
  Object _bestLoginError(List<Object> errors) {
    int? st(Object e) => e is ApiException ? e.status : null;
    for (final e in errors) {
      final s = st(e);
      if (s != null && s != 401 && s < 500) return e;
    }
    for (final e in errors) {
      if (st(e) == 401) return e;
    }
    return errors.first;
  }

  /// Vào công ty đã chọn; phiên các công ty còn lại cất để đổi sau không cần nhập lại mật khẩu.
  Future<void> chooseCompany(List<CompanyLogin> logins, int index) async {
    final chosen = logins[index];
    store.baseUrl = chosen.baseUrl;
    await store.saveStoreId(null);
    await store.save(chosen.tokens);
    await store.saveOthers([
      for (var i = 0; i < logins.length; i++)
        if (i != index) logins[i].toSnapshot(),
    ]);
    stores = const [];
    rights = null;
    notice = null;
    notifyListeners();
  }

  /// Đổi sang công ty khác (phiên đã có từ lúc đăng nhập). Thông báo đẩy chuyển sang server mới.
  Future<void> switchCompany(int otherIndex) async {
    final list = [...store.others];
    if (otherIndex < 0 || otherIndex >= list.length) return;
    chat.realtime.stop();
    await push.stop();
    final target = list[otherIndex];
    list[otherIndex] = store.snapshot();
    await store.restore(target);
    await store.saveOthers(list);
    stores = const [];
    rights = null;
    notifyListeners();
  }

  Future<void> logout() async {
    chat.realtime.stop();
    await push.stop();
    try {
      await api.post(
        '/api/auth/logout',
        data: {'refreshToken': store.refreshToken},
      );
    } catch (_) {
      // Mất mạng vẫn cho đăng xuất trên máy
    }
    // Đăng xuất luôn các công ty khác của tài khoản
    await Future.wait(
      store.others.map((o) async {
        try {
          await Dio(
            BaseOptions(
              baseUrl: '${o['baseUrl']}',
              connectTimeout: const Duration(seconds: 8),
            ),
          ).post<dynamic>(
            '/api/auth/logout',
            data: {'refreshToken': o['refreshToken']},
          );
        } catch (_) {}
      }),
    );
    await _signOutLocal();
  }

  Future<void> _signOutLocal({String? message}) async {
    notice = message;
    await store.clear();
    stores = const [];
    notifyListeners();
  }
}

/// Tên vai trò khi server cũ chưa trả `RoleLabel` (giống ROLE_LABELS ở src/lib/constants.ts).
String roleLabelOf(String role) => switch (role) {
  'admin' => 'Quản trị viên',
  'manager' => 'Quản lý',
  'ketoan' || 'accountant' => 'Kế toán',
  'thukho' => 'Thủ kho',
  'staff' || 'banhang' => 'Nhân viên bán hàng',
  'trucpage' => 'Nhân viên trực page',
  'thobanh' => 'Thợ bánh (bếp)',
  _ => role,
};

class AppScope extends InheritedWidget {
  const AppScope({super.key, required this.session, required super.child});
  final Session session;

  static Session of(BuildContext context) =>
      context.dependOnInheritedWidgetOfExactType<AppScope>()!.session;

  @override
  bool updateShouldNotify(AppScope oldWidget) => session != oldWidget.session;
}

/// Kết quả đăng nhập ở 1 server (= 1 công ty).
class CompanyLogin {
  CompanyLogin(this.baseUrl, this.tokens);
  final String baseUrl;
  final Map<String, dynamic> tokens;

  Map<String, dynamic>? get _company =>
      (tokens['company'] as Map?)?.cast<String, dynamic>();

  /// Server cũ chưa trả `company` → tên miền.
  String get name {
    final n = '${_company?['name'] ?? ''}'.trim();
    return n.isNotEmpty ? n : (Uri.tryParse(baseUrl)?.host ?? baseUrl);
  }

  bool get test => _company?['test'] == true;

  Map<String, dynamic> toSnapshot() => {
    'baseUrl': baseUrl,
    'accessToken': tokens['accessToken'],
    'refreshToken': tokens['refreshToken'],
    'user': tokens['user'],
    'storeId': null,
    'companyName': name,
    'companyTest': test,
  };
}
