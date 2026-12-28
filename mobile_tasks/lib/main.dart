import 'package:firebase_messaging/firebase_messaging.dart';
import 'package:flutter/foundation.dart';
import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:intl/date_symbol_data_local.dart';

import 'config.dart';
import 'features/attendance/presence.dart';
import 'session.dart';
import 'ui/login_screen.dart';
import 'ui/hub_shell.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  // Thông báo ngầm kiểm tra Wi-Fi lúc hết ca (tự chấm ra) — chạy cả khi app ở nền / đã tắt
  if (!kIsWeb) FirebaseMessaging.onBackgroundMessage(firebaseBackgroundHandler);
  await initializeDateFormatting('vi');
  final session = Session();
  await session.init();
  runApp(ChumChumApp(session: session));
  // Chưa đăng nhập vẫn kiểm tra cập nhật (đã đăng nhập thì HubShell kiểm tra)
  if (!session.isLoggedIn) WidgetsBinding.instance.addPostFrameCallback((_) => session.updater.check());
}

class ChumChumApp extends StatelessWidget {
  const ChumChumApp({super.key, required this.session});
  final Session session;

  @override
  Widget build(BuildContext context) {
    return AppScope(
      session: session,
      child: MaterialApp(
        title: 'ChumChumBakery',
        debugShowCheckedModeBanner: false,
        navigatorKey: session.navigatorKey,
        scaffoldMessengerKey: session.messengerKey,
        locale: const Locale('vi'),
        supportedLocales: const [Locale('vi'), Locale('en')],
        localizationsDelegates: GlobalMaterialLocalizations.delegates,
        theme: buildAppTheme(),
        // Bố cục gọn kiểu HappyTime: thu nhỏ chữ ~8% so với cỡ chữ hệ thống, không cho phóng quá 100%
        // (máy để chữ hệ thống "Lớn" làm app bị zoom to, vỡ ô).
        builder: (context, child) {
          final mq = MediaQuery.of(context);
          final sys = mq.textScaler.scale(100) / 100;
          final scale = (sys * 0.92).clamp(0.8, 1.0);
          return MediaQuery(
            data: mq.copyWith(textScaler: TextScaler.linear(scale)),
            child: child!,
          );
        },
        home: ListenableBuilder(
          listenable: session,
          builder: (context, _) => session.isLoggedIn
              ? HubShell(key: ValueKey('${session.baseUrl}#${session.user['Id']}'))
              : const LoginScreen(),
        ),
      ),
    );
  }
}

/// Giao diện chung kiểu C "Đậm & rõ" (16/12/2026): nền be, khối trắng bo 20,
/// chữ nâu đậm đậm nét, nút chính nâu đậm, điểm nhấn cam. Khớp `src/components/shared/ui.tsx` (web).
ThemeData buildAppTheme() {
  const orange = Color(Brand.orange);
  const ink = Color(Brand.brown);
  const bg = Color(0xFFF4EFE8);
  const line = Color(0xFFE6DCCF);
  const muted = Color(0xFF7A6656);
  final scheme = ColorScheme.fromSeed(
    seedColor: orange,
    primary: ink,
    onPrimary: Colors.white,
    secondary: orange,
    onSecondary: Colors.white,
    surface: Colors.white,
    onSurface: ink,
    error: const Color(0xFFB3261E),
  );
  final base = ThemeData(useMaterial3: true, colorScheme: scheme, visualDensity: VisualDensity.compact);
  // Material mặc định giãn chữ 0,25–0,5: tiếng Việt có dấu nhìn rời rạc → về 0
  TextStyle? tight(TextStyle? t) => t?.copyWith(letterSpacing: 0);
  final raw = base.textTheme.apply(bodyColor: ink, displayColor: ink);
  final text = raw.copyWith(
    bodyLarge: tight(raw.bodyLarge),
    bodyMedium: tight(raw.bodyMedium),
    bodySmall: tight(raw.bodySmall),
    titleMedium: tight(raw.titleMedium),
    titleSmall: tight(raw.titleSmall),
    labelLarge: tight(raw.labelLarge),
    labelMedium: tight(raw.labelMedium),
    labelSmall: tight(raw.labelSmall),
  );
  final shape12 = RoundedRectangleBorder(borderRadius: BorderRadius.circular(12));
  return base.copyWith(
    scaffoldBackgroundColor: bg,
    iconTheme: const IconThemeData(size: 22),
    textTheme: text.copyWith(
      bodyLarge: text.bodyLarge?.copyWith(fontSize: 15),
      bodyMedium: text.bodyMedium?.copyWith(fontSize: 14),
      bodySmall: text.bodySmall?.copyWith(fontSize: 12),
      headlineMedium: text.headlineMedium?.copyWith(fontSize: 24, fontWeight: FontWeight.w800, letterSpacing: -0.5),
      headlineSmall: text.headlineSmall?.copyWith(fontSize: 21, fontWeight: FontWeight.w800, letterSpacing: -0.3),
      titleLarge: text.titleLarge?.copyWith(fontSize: 18, fontWeight: FontWeight.w800),
      titleMedium: text.titleMedium?.copyWith(fontSize: 15, fontWeight: FontWeight.w700),
      titleSmall: text.titleSmall?.copyWith(fontSize: 13.5, fontWeight: FontWeight.w700),
      labelLarge: text.labelLarge?.copyWith(fontSize: 14, fontWeight: FontWeight.w700),
    ),
    appBarTheme: const AppBarTheme(
      backgroundColor: bg,
      foregroundColor: ink,
      elevation: 0,
      scrolledUnderElevation: 0,
      centerTitle: false,
      toolbarHeight: 52,
      titleTextStyle: TextStyle(color: ink, fontSize: 17, fontWeight: FontWeight.w800),
    ),
    cardTheme: CardThemeData(
      color: Colors.white,
      elevation: 0,
      margin: EdgeInsets.zero,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(20)),
    ),
    dividerTheme: const DividerThemeData(color: line, thickness: 1, space: 1),
    filledButtonTheme: FilledButtonThemeData(
      style: FilledButton.styleFrom(
        backgroundColor: ink,
        foregroundColor: Colors.white,
        minimumSize: const Size(40, 42),
        shape: shape12,
        textStyle: const TextStyle(fontSize: 14, fontWeight: FontWeight.w700),
      ),
    ),
    elevatedButtonTheme: ElevatedButtonThemeData(
      style: ElevatedButton.styleFrom(
        backgroundColor: ink,
        foregroundColor: Colors.white,
        elevation: 0,
        minimumSize: const Size(40, 42),
        shape: shape12,
        textStyle: const TextStyle(fontSize: 14, fontWeight: FontWeight.w700),
      ),
    ),
    outlinedButtonTheme: OutlinedButtonThemeData(
      style: OutlinedButton.styleFrom(
        foregroundColor: ink,
        minimumSize: const Size(40, 42),
        side: const BorderSide(color: Color(0xFFD6C7B6), width: 1.5),
        shape: shape12,
        textStyle: const TextStyle(fontSize: 14, fontWeight: FontWeight.w700),
      ),
    ),
    textButtonTheme: TextButtonThemeData(
      style: TextButton.styleFrom(
        foregroundColor: const Color(0xFFA35A24),
        textStyle: const TextStyle(fontWeight: FontWeight.w700),
      ),
    ),
    floatingActionButtonTheme: const FloatingActionButtonThemeData(
      backgroundColor: ink,
      foregroundColor: Colors.white,
      elevation: 2,
    ),
    inputDecorationTheme: InputDecorationTheme(
      filled: true,
      fillColor: Colors.white,
      isDense: true,
      contentPadding: const EdgeInsets.symmetric(horizontal: 12, vertical: 12),
      labelStyle: const TextStyle(color: muted),
      hintStyle: const TextStyle(color: Color(0xFFA8968A)),
      border: OutlineInputBorder(
        borderRadius: BorderRadius.circular(12),
        borderSide: const BorderSide(color: line),
      ),
      enabledBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(12),
        borderSide: const BorderSide(color: line),
      ),
      focusedBorder: OutlineInputBorder(
        borderRadius: BorderRadius.circular(12),
        borderSide: const BorderSide(color: orange, width: 2),
      ),
    ),
    chipTheme: base.chipTheme.copyWith(
      backgroundColor: Colors.white,
      selectedColor: ink,
      // FilterChip lấy labelStyle cả khi đang chọn → màu chữ phải đổi theo trạng thái (nền chọn là nâu đậm)
      labelStyle: TextStyle(
        color: WidgetStateColor.resolveWith((s) => s.contains(WidgetState.selected) ? Colors.white : ink),
        fontWeight: FontWeight.w600,
      ),
      secondaryLabelStyle: const TextStyle(color: Colors.white, fontWeight: FontWeight.w700),
      checkmarkColor: Colors.white,
      side: const BorderSide(color: line),
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(10)),
    ),
    segmentedButtonTheme: SegmentedButtonThemeData(
      style: ButtonStyle(
        shape: WidgetStatePropertyAll(shape12),
        backgroundColor: WidgetStateProperty.resolveWith((s) => s.contains(WidgetState.selected) ? ink : Colors.white),
        foregroundColor: WidgetStateProperty.resolveWith((s) => s.contains(WidgetState.selected) ? Colors.white : ink),
        side: const WidgetStatePropertyAll(BorderSide(color: line)),
      ),
    ),
    tabBarTheme: const TabBarThemeData(
      labelColor: ink,
      unselectedLabelColor: muted,
      indicatorColor: orange,
      labelStyle: TextStyle(fontWeight: FontWeight.w800),
      unselectedLabelStyle: TextStyle(fontWeight: FontWeight.w600),
      dividerColor: line,
    ),
    navigationBarTheme: NavigationBarThemeData(
      height: 62,
      backgroundColor: Colors.white,
      indicatorColor: const Color(0xFFFFE7C7),
      labelTextStyle: WidgetStateProperty.resolveWith(
        (s) => TextStyle(
          fontSize: 12,
          color: ink,
          fontWeight: s.contains(WidgetState.selected) ? FontWeight.w800 : FontWeight.w500,
        ),
      ),
    ),
    listTileTheme: const ListTileThemeData(
      iconColor: muted,
      textColor: ink,
      minVerticalPadding: 6,
      horizontalTitleGap: 12,
      minLeadingWidth: 24,
    ),
    snackBarTheme: SnackBarThemeData(
      backgroundColor: ink,
      behavior: SnackBarBehavior.floating,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(12)),
    ),
    dialogTheme: DialogThemeData(
      backgroundColor: Colors.white,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(20)),
      titleTextStyle: const TextStyle(color: ink, fontSize: 17, fontWeight: FontWeight.w800),
    ),
    bottomSheetTheme: const BottomSheetThemeData(
      backgroundColor: Colors.white,
      showDragHandle: true,
      shape: RoundedRectangleBorder(borderRadius: BorderRadius.vertical(top: Radius.circular(24))),
    ),
  );
}
