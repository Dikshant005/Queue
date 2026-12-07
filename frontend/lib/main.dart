import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'constant/color_constants.dart';
import 'constant/text_constants.dart';
import 'presentation/auth_screens/auth_screen.dart';
import 'presentation/auth_screens/providers/auth_provider.dart';
import 'presentation/splash_screen/splash_screen.dart';

final GlobalKey<NavigatorState> appNavigatorKey = GlobalKey<NavigatorState>();

void main() {
  WidgetsFlutterBinding.ensureInitialized();
  SystemChrome.setSystemUIOverlayStyle(
    const SystemUiOverlayStyle(
      statusBarColor: Colors.transparent,
      statusBarIconBrightness: Brightness.dark,
    ),
  );
  runApp(
    const ProviderScope(
      child: FlowGuardApp(),
    ),
  );
}

class FlowGuardApp extends ConsumerWidget {
  const FlowGuardApp({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    ref.listen<AuthState>(authControllerProvider, (previous, next) {
      if (previous?.status == AuthStatus.authenticated &&
          next.status == AuthStatus.unauthenticated &&
          next.sessionExpiredNotice) {
        appNavigatorKey.currentState?.pushAndRemoveUntil(
          MaterialPageRoute(builder: (_) => const AuthScreen()),
          (route) => false,
        );
      }
    });

    return MaterialApp(
      navigatorKey: appNavigatorKey,
      title: TextConstants.appTitle,
      debugShowCheckedModeBanner: false,
      theme: ThemeData(
        scaffoldBackgroundColor: ColorConstants.scaffoldBackground,
        colorScheme: ColorScheme.fromSeed(
          seedColor: ColorConstants.primaryBlue,
          primary: ColorConstants.primaryBlue,
        ),
        useMaterial3: true,
      ),
      home: const SplashScreen(),
    );
  }
}
