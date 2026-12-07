import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../data/repositories/auth_repository.dart';
import '../../presentation/auth_screens/providers/auth_provider.dart';
import '../network/dio_client.dart';
import '../storage/local_preferences.dart';
import '../storage/token_storage.dart';

/// Secure token persistence provider.
final tokenStorageProvider = Provider<TokenStorage>(
  (ref) => const SecureTokenStorage(),
);

/// Non-sensitive local preferences provider.
final localPreferencesProvider = Provider<LocalPreferences>(
  (ref) => LocalPreferences(),
);

/// Configured Dio HTTP client with single-flight Bearer refresh interceptor.
final dioClientProvider = Provider<DioClient>((ref) {
  final tokenStorage = ref.watch(tokenStorageProvider);
  return DioClient(
    tokenStorage: tokenStorage,
    onSessionExpired: () {
      ref.read(authControllerProvider.notifier).handleSessionExpired();
    },
  );
});

/// Customer authentication repository provider.
final authRepositoryProvider = Provider<AuthRepository>((ref) {
  final client = ref.watch(dioClientProvider);
  final tokenStorage = ref.watch(tokenStorageProvider);
  return ApiAuthRepository(
    dio: client.dio,
    refreshDio: client.refreshDio,
    tokenStorage: tokenStorage,
  );
});
