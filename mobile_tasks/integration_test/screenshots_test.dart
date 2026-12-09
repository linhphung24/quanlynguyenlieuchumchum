// Chụp ảnh màn hình cho App Store (chạy trên máy ảo iPhone qua GitHub Actions — .github/workflows/ios-screenshots.yml).
// Đăng nhập server THỬ NGHIỆM (dữ liệu demo) rồi mở từng màn bằng navigatorKey, không bấm theo toạ độ.
//   flutter drive --driver=test_driver/integration_test.dart --target=integration_test/screenshots_test.dart \
//     --dart-define=SHOT_SERVER=https://test.chumchumbakery.com --dart-define=SHOT_USER=test1 --dart-define=SHOT_PASS=...
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:integration_test/integration_test.dart';
import 'package:intl/date_symbol_data_local.dart';

import 'package:chumchum_bep/features/attendance/hr_home_screen.dart';
import 'package:chumchum_bep/features/sales/sales_screen.dart';
import 'package:chumchum_bep/main.dart';
import 'package:chumchum_bep/session.dart';
import 'package:chumchum_bep/ui/task_detail_screen.dart';
import 'package:chumchum_bep/ui/tasks_screen.dart';

const _server = String.fromEnvironment('SHOT_SERVER', defaultValue: 'https://test.chumchumbakery.com');
const _user = String.fromEnvironment('SHOT_USER', defaultValue: 'test1');
const _pass = String.fromEnvironment('SHOT_PASS');

void main() {
  final binding = IntegrationTestWidgetsFlutterBinding.ensureInitialized();

  // pumpAndSettle có thể treo vì vòng xoay / hẹn giờ tự tải lại → bơm khung hình theo thời gian
  Future<void> wait(WidgetTester t, [int seconds = 6]) async {
    for (var i = 0; i < seconds * 10; i++) {
      await t.pump(const Duration(milliseconds: 100));
    }
  }

  testWidgets('app store screenshots', (t) async {
    await initializeDateFormatting('vi');
    final session = Session();
    await session.init();
    if (session.isLoggedIn) await session.logout();
    await t.pumpWidget(ChumChumApp(session: session));
    await wait(t, 2);

    final nav = session.navigatorKey;
    Future<void> shot(String name, [int seconds = 6]) async {
      await wait(t, seconds);
      await binding.takeScreenshot(name);
    }

    Future<void> open(Widget screen, String name) async {
      nav.currentState!.push(MaterialPageRoute<void>(builder: (_) => screen));
      await shot(name);
      nav.currentState!.pop();
      await wait(t, 1);
    }

    await shot('01_login', 1);

    await session.login(_server, _user, _pass);
    await shot('02_dashboard', 8);

    await open(const TasksScreen(), '03_tasks');

    // Chi tiết 1 việc: ưu tiên bánh đặt
    final res = await session.api.get('/api/production/tasks', query: {'status': 'board'});
    final tasks = ((res as Map)['tasks'] as List).cast<Map>();
    final pick = tasks.firstWhere((x) => x['Kind'] == 'order', orElse: () => tasks.isEmpty ? {} : tasks.first);
    if (pick['Id'] != null) await open(TaskDetailScreen(taskId: pick['Id'] as int), '04_task_detail');

    await open(const SalesScreen(), '05_sales');
    await open(const HrHomeScreen(), '06_hr');
  });
}
