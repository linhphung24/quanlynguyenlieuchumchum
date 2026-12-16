import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:in_app_update/in_app_update.dart';

/// Cập nhật ngay trong app (Google Play In-app update) — chỉ Android, chỉ khi app cài từ Play
/// (cài bằng APK / bản debug → Play báo lỗi, bỏ qua im lặng).
/// Có bản mới: tải nền (flexible) → thanh "Đã tải bản mới · Cài đặt" → bấm là cài + mở lại app.
/// Play không cho tải nền → hiện màn cập nhật toàn màn hình của Play (immediate).
class AppUpdater {
  AppUpdater(this.messengerKey);
  final GlobalKey<ScaffoldMessengerState> messengerKey;

  DateTime? _lastCheck;
  bool _busy = false;
  bool _downloaded = false;

  static bool get supported =>
      !kIsWeb && defaultTargetPlatform == TargetPlatform.android;

  /// Gọi khi mở app và khi quay lại app (tối đa 1 lần / 3 giờ, trừ khi đã tải xong chờ cài).
  Future<void> check({bool force = false}) async {
    if (!supported || _busy) return;
    if (_downloaded) return _askInstall();
    final now = DateTime.now();
    if (!force &&
        _lastCheck != null &&
        now.difference(_lastCheck!) < const Duration(hours: 3))
      return;
    _lastCheck = now;
    _busy = true;
    try {
      final info = await InAppUpdate.checkForUpdate();
      if (info.installStatus == InstallStatus.downloaded) {
        _downloaded = true;
        _askInstall();
        return;
      }
      if (info.updateAvailability ==
          UpdateAvailability.developerTriggeredUpdateInProgress) {
        await InAppUpdate.performImmediateUpdate();
        return;
      }
      if (info.updateAvailability != UpdateAvailability.updateAvailable) return;
      if (info.flexibleUpdateAllowed) {
        final r = await InAppUpdate.startFlexibleUpdate();
        if (r == AppUpdateResult.success) {
          _downloaded = true;
          _askInstall();
        }
      } else if (info.immediateUpdateAllowed) {
        await InAppUpdate.performImmediateUpdate();
      }
    } catch (e) {
      debugPrint('[app-update] $e');
    } finally {
      _busy = false;
    }
  }

  void _askInstall() {
    messengerKey.currentState
      ?..hideCurrentSnackBar()
      ..showSnackBar(
        SnackBar(
          behavior: SnackBarBehavior.floating,
          duration: const Duration(days: 1),
          content: const Text('Đã tải bản cập nhật mới của app'),
          action: SnackBarAction(
            label: 'Cài đặt',
            onPressed: () =>
                InAppUpdate.completeFlexibleUpdate().catchError((Object e) {
                  debugPrint('[app-update] $e');
                }),
          ),
        ),
      );
  }
}
