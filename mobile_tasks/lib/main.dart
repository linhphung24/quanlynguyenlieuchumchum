import 'package:flutter/material.dart';
import 'package:flutter_localizations/flutter_localizations.dart';
import 'package:intl/date_symbol_data_local.dart';

import 'config.dart';
import 'session.dart';
import 'ui/login_screen.dart';
import 'ui/hub_shell.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  await initializeDateFormatting('vi');
  final session = Session();
  await session.init();
  runApp(ChumChumApp(session: session));
  // Chưa đăng nhập vẫn kiểm tra cập nhật (đã đăng nhập thì HubShell kiểm tra)
  if (!session.isLoggedIn)
    WidgetsBinding.instance.addPostFrameCallback(
      (_) => session.updater.check(),
    );
}

class ChumChumApp extends StatelessWidget {
  const ChumChumApp({super.key, required this.session});
  final Session session;

  @override
  Widget build(BuildContext context) {
    const orange = Color(Brand.orange);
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
        theme: ThemeData(
          useMaterial3: true,
          colorScheme: ColorScheme.fromSeed(seedColor: orange, primary: orange),
          scaffoldBackgroundColor: const Color(0xFFF7F4F0),
          appBarTheme: const AppBarTheme(
            backgroundColor: Colors.white,
            foregroundColor: Color(Brand.brown),
            elevation: 0,
            scrolledUnderElevation: 0.5,
          ),
        ),
        home: ListenableBuilder(
          listenable: session,
          builder: (context, _) => session.isLoggedIn
              ? HubShell(
                  key: ValueKey('${session.baseUrl}#${session.user['Id']}'),
                )
              : const LoginScreen(),
        ),
      ),
    );
  }
}
