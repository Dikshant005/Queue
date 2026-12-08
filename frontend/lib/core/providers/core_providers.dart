import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../data/repositories/activity_repository.dart';
import '../../data/repositories/appointment_repository.dart';
import '../../data/repositories/auth_repository.dart';
import '../../data/repositories/discovery_repository.dart';
import '../../data/repositories/favorites_repository.dart';
import '../../data/repositories/home_repository.dart';
import '../../data/repositories/notification_repository.dart';
import '../../data/repositories/queue_repository.dart';
import '../../data/repositories/review_repository.dart';
import '../../data/repositories/support_repository.dart';
import '../../presentation/auth_screens/providers/auth_provider.dart';
import '../location/location_service.dart';
import '../network/dio_client.dart';
import '../notifications/push_token_provider.dart';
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

/// Platform location service provider.
final locationServiceProvider = Provider<LocationService>(
  (ref) => const GeolocatorLocationService(),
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

/// Home dashboard & nearby discovery repository provider.
final homeRepositoryProvider = Provider<HomeRepository>((ref) {
  final client = ref.watch(dioClientProvider);
  return ApiHomeRepository(dio: client.dio);
});

/// Public discovery, business, branch, service, and review repository provider.
final discoveryRepositoryProvider = Provider<DiscoveryRepository>((ref) {
  final client = ref.watch(dioClientProvider);
  return ApiDiscoveryRepository(dio: client.dio);
});

/// Customer favorites repository provider.
final favoritesRepositoryProvider = Provider<FavoritesRepository>((ref) {
  final client = ref.watch(dioClientProvider);
  return ApiFavoritesRepository(dio: client.dio);
});

/// Customer and public queue repository provider.
final queueRepositoryProvider = Provider<QueueRepository>((ref) {
  final client = ref.watch(dioClientProvider);
  return ApiQueueRepository(dio: client.dio);
});

/// Customer and public appointment repository provider.
final appointmentRepositoryProvider = Provider<AppointmentRepository>((ref) {
  final client = ref.watch(dioClientProvider);
  return ApiAppointmentRepository(dio: client.dio);
});

/// Unified customer activity feed repository provider.
final activityRepositoryProvider = Provider<ActivityRepository>((ref) {
  final client = ref.watch(dioClientProvider);
  return ApiActivityRepository(dio: client.dio);
});

/// Push notification token provider (unconfigured by default until FCM setup).
final pushTokenProvider = Provider<PushTokenProvider>(
  (ref) => const UnconfiguredPushTokenProvider(),
);

/// Customer notification inbox, preferences, and device repository provider.
final notificationRepositoryProvider = Provider<NotificationRepository>((ref) {
  final client = ref.watch(dioClientProvider);
  return ApiNotificationRepository(dio: client.dio);
});

/// Customer reviews and reporting repository provider.
final reviewRepositoryProvider = Provider<ReviewRepository>((ref) {
  final client = ref.watch(dioClientProvider);
  return ApiReviewRepository(dio: client.dio);
});

/// Customer support tickets and messaging repository provider.
final supportRepositoryProvider = Provider<SupportRepository>((ref) {
  final client = ref.watch(dioClientProvider);
  return ApiSupportRepository(dio: client.dio);
});
