import 'package:flutter/material.dart';

import 'app_services.dart';
import 'config.dart';
import 'services/session.dart';
import 'ui/home_shell.dart';
import 'ui/login_screen.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  final session = Session();
  await session.init();
  runApp(ChumChumApp(services: AppServices(session)));
}

class ChumChumApp extends StatelessWidget {
  const ChumChumApp({super.key, required this.services});
  final AppServices services;

  @override
  Widget build(BuildContext context) {
    const orange = Color(Brand.orange);
    return AppScope(
      services: services,
      child: MaterialApp(
        title: 'Chum Chum Chat',
        debugShowCheckedModeBanner: false,
        navigatorKey: services.navigatorKey,
        scaffoldMessengerKey: services.messengerKey,
        theme: ThemeData(
          useMaterial3: true,
          colorScheme: ColorScheme.fromSeed(seedColor: orange, primary: orange),
          scaffoldBackgroundColor: Colors.white,
          appBarTheme: const AppBarTheme(
            backgroundColor: Colors.white,
            foregroundColor: Color(Brand.brown),
            elevation: 0,
            scrolledUnderElevation: 0.5,
          ),
        ),
        home: ListenableBuilder(
          listenable: services.session,
          builder: (context, _) =>
              services.session.isLoggedIn ? HomeShell(key: ValueKey(services.session.user['Id'])) : const LoginScreen(),
        ),
      ),
    );
  }
}
