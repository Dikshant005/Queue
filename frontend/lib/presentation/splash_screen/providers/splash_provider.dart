import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../auth_screens/providers/auth_provider.dart';

/// Restores stored auth session during splash and returns `true` if authenticated.
final splashLoadingProvider = FutureProvider.autoDispose<bool>((ref) async {
  final results = await Future.wait<dynamic>([
    Future<void>.delayed(const Duration(milliseconds: 1200)),
    ref.read(authControllerProvider.notifier).restoreSession(),
  ]);
  return results[1] as bool;
});

