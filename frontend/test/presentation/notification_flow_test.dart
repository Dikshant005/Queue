import 'dart:async';
import 'package:flowguard/core/location/location_service.dart';
import 'package:flowguard/core/network/api_exception.dart';
import 'package:flowguard/core/notifications/push_token_provider.dart';
import 'package:flowguard/core/providers/core_providers.dart';
import 'package:flowguard/data/models/appointment_models.dart';
import 'package:flowguard/data/models/auth_models.dart';
import 'package:flowguard/data/models/home_models.dart';
import 'package:flowguard/data/models/notification_models.dart';
import 'package:flowguard/data/models/queue_models.dart';
import 'package:flowguard/data/repositories/appointment_repository.dart';
import 'package:flowguard/data/repositories/auth_repository.dart';
import 'package:flowguard/data/repositories/discovery_repository.dart';
import 'package:flowguard/data/repositories/home_repository.dart';
import 'package:flowguard/data/repositories/notification_repository.dart';
import 'package:flowguard/data/repositories/queue_repository.dart';
import 'package:flowguard/presentation/auth_screens/providers/auth_provider.dart';
import 'package:flowguard/presentation/home_screen/home_screen.dart';
import 'package:flowguard/presentation/notifications_screen/notifications_screen.dart';
import 'package:flowguard/presentation/notifications_screen/providers/notifications_provider.dart';
import 'package:flowguard/presentation/settings_screen/settings_screen.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';

class _NotifTestAuthRepo implements AuthRepository {
  final AuthUser user = const AuthUser(
    id: 'cust-1',
    fullName: 'Aarav Sharma',
    phone: '9876543210',
  );
  int logoutCalls = 0;

  @override
  Future<AuthUser?> restoreSession() async => user;

  @override
  Future<void> logout() async {
    logoutCalls++;
  }

  @override
  Future<AuthUser> getMe() async => user;

  @override
  Future<dynamic> noSuchMethod(Invocation invocation) =>
      super.noSuchMethod(invocation);
}

class _FakePushTokenProvider implements PushTokenProvider {
  @override
  final bool isConfigured = true;
  final String currentToken = 'fcm-live-token-123456';
  final StreamController<String> _refreshController =
      StreamController<String>.broadcast();

  _FakePushTokenProvider();

  @override
  String? get unconfiguredReason => null;

  @override
  Future<PushDeviceRegistrationData?> getDeviceRegistration() async {
    return PushDeviceRegistrationData(
      token: currentToken,
      platform: PushDevicePlatform.android,
      deviceLabel: 'Pixel 9',
    );
  }

  void emitRefresh(String nextToken) {
    _refreshController.add(nextToken);
  }

  void dispose() {
    _refreshController.close();
  }

  @override
  Stream<String> get onTokenRefresh => _refreshController.stream;
}

class _FakeNotificationRepository implements NotificationRepository {
  int unreadCountServer = 2;
  int markAllCalls = 0;
  final List<String> markReadCalls = [];
  final List<({int page, int limit, NotificationInboxFilter filter})>
      inboxCalls = [];
  final List<String> registeredTokens = [];
  final List<String> revokedTokens = [];

  Future<PaginatedNotificationsDto> Function({
    required int page,
    required int limit,
    required NotificationInboxFilter filter,
  })? onGetNotifications;

  Future<MarkNotificationReadResultDto> Function(String id)? onMarkRead;
  Future<MarkAllNotificationsReadResultDto> Function()? onMarkAll;
  Future<NotificationPreferencesDto> Function()? onGetPreferences;
  Future<NotificationPreferencesDto> Function({
    bool? pushEnabled,
    bool? queueEnabled,
    bool? appointmentEnabled,
  })? onUpdatePreferences;

  @override
  Future<PaginatedNotificationsDto> getNotifications({
    int page = 1,
    int limit = 20,
    NotificationInboxFilter filter = const NotificationInboxFilter(),
  }) async {
    inboxCalls.add((page: page, limit: limit, filter: filter));
    if (onGetNotifications != null) {
      return onGetNotifications!(page: page, limit: limit, filter: filter);
    }
    return PaginatedNotificationsDto(
      items: const [],
      unreadCount: unreadCountServer,
      pagination: const PaginationMeta(
        page: 1,
        limit: 20,
        total: 0,
        totalPages: 0,
        hasNext: false,
      ),
    );
  }

  @override
  Future<int> getUnreadCount() async => unreadCountServer;

  @override
  Future<MarkNotificationReadResultDto> markNotificationRead(
      String notificationId) async {
    markReadCalls.add(notificationId);
    if (onMarkRead != null) {
      return onMarkRead!(notificationId);
    }
    if (unreadCountServer > 0) unreadCountServer--;
    return MarkNotificationReadResultDto(
      id: notificationId,
      isRead: true,
      readAt: DateTime.utc(2026, 12, 8, 12, 0),
    );
  }

  @override
  Future<MarkAllNotificationsReadResultDto> markAllRead() async {
    markAllCalls++;
    if (onMarkAll != null) return onMarkAll!();
    final updated = unreadCountServer;
    unreadCountServer = 0;
    return MarkAllNotificationsReadResultDto(
      updatedCount: updated,
      readAt: DateTime.utc(2026, 12, 8, 12, 5),
    );
  }

  @override
  Future<NotificationPreferencesDto> getPreferences() async {
    if (onGetPreferences != null) return onGetPreferences!();
    return const NotificationPreferencesDto();
  }

  @override
  Future<NotificationPreferencesDto> updatePreferences({
    bool? pushEnabled,
    bool? queueEnabled,
    bool? appointmentEnabled,
  }) async {
    if (onUpdatePreferences != null) {
      return onUpdatePreferences!(
        pushEnabled: pushEnabled,
        queueEnabled: queueEnabled,
        appointmentEnabled: appointmentEnabled,
      );
    }
    return NotificationPreferencesDto(
      pushEnabled: pushEnabled ?? true,
      queueEnabled: queueEnabled ?? true,
      appointmentEnabled: appointmentEnabled ?? true,
    );
  }

  @override
  Future<RegisteredDeviceDto> registerDevice({
    required String fcmToken,
    required PushDevicePlatform platform,
    String? deviceLabel,
  }) async {
    registeredTokens.add(fcmToken);
    return RegisteredDeviceDto(
      id: 'dev-1',
      platform: platform,
      deviceLabel: deviceLabel,
      isActive: true,
      lastSeenAt: DateTime.utc(2026, 12, 8, 12, 0),
    );
  }

  @override
  Future<RevokedDeviceResultDto> revokeDeviceByToken({
    required String fcmToken,
  }) async {
    revokedTokens.add(fcmToken);
    return RevokedDeviceResultDto(
      id: 'dev-1',
      isActive: false,
      revokedAt: DateTime.utc(2026, 12, 8, 12, 10),
    );
  }

  @override
  Future<RevokedDeviceResultDto> revokeDeviceById({
    required String deviceId,
  }) async =>
      RevokedDeviceResultDto(
        id: deviceId,
        isActive: false,
        revokedAt: DateTime.utc(2026, 12, 8, 12, 10),
      );
}

class _StubHomeRepo implements HomeRepository {
  int unreadCount;
  _StubHomeRepo({this.unreadCount = 2});

  @override
  Future<HomeDashboardDto> getHome({
    double? latitude,
    double? longitude,
    double radiusKm = 10,
    int page = 1,
    int limit = 20,
  }) async =>
      HomeDashboardDto(
        customer: const HomeCustomerDto(
          id: 'cust-1',
          fullName: 'Aarav Sharma',
          firstName: 'Aarav',
        ),
        categories: const [],
        nearbyBusinesses: const PaginatedNearbyBusinesses(
          items: [],
          pagination: PaginationMeta(
            page: 1,
            limit: 20,
            total: 0,
            totalPages: 0,
            hasNext: false,
          ),
        ),
        unreadNotificationCount: unreadCount,
      );

  @override
  Future<dynamic> noSuchMethod(Invocation invocation) =>
      super.noSuchMethod(invocation);
}

class _StubDiscoveryRepo implements DiscoveryRepository {
  @override
  Future<dynamic> noSuchMethod(Invocation invocation) =>
      super.noSuchMethod(invocation);
}

class _StubLocationService implements LocationService {
  @override
  Future<LocationFetchResult> getCurrentLocationIfPermitted() async =>
      const LocationFetchResult(permission: AppLocationPermission.denied);
  @override
  Future<LocationFetchResult> requestAndGetLocation() async =>
      const LocationFetchResult(permission: AppLocationPermission.denied);
  @override
  Future<bool> openAppSettings() async => false;
  @override
  Future<bool> openLocationSettings() async => false;
}

class _StubQueueRepo implements QueueRepository {
  @override
  Future<CustomerQueueEntryDto> getQueueEntryDetail(String entryId) async {
    return CustomerQueueEntryDto(
      id: entryId,
      entryType: 'CUSTOMER_VISIT',
      status: QueueEntryStatus.waiting,
      branch: const QueueEntryBranchDto(
        id: 'branch-1',
        name: 'Main Branch',
        address: 'Sector 14',
        business: BusinessSummaryDto(id: 'biz-1', name: 'Clinic One'),
      ),
      lane: const QueueEntryLaneDto(
        id: 'lane-1',
        kind: 'VISIT',
        name: 'Visit Lane',
      ),
      session: const QueueEntrySessionDto(id: 'sess-1', status: 'open'),
      services: const [],
      token: const QueueTokenDto(
        id: 'tok-1',
        tokenNumber: 5,
        tokenLetter: 'V',
        tokenDisplay: 'V-005',
        status: 'ACTIVE',
      ),
    );
  }

  @override
  Future<dynamic> noSuchMethod(Invocation invocation) =>
      super.noSuchMethod(invocation);
}

class _StubAppointmentRepo implements AppointmentRepository {
  @override
  Future<CustomerAppointmentDto> getAppointmentDetail(
      String appointmentId) async {
    return CustomerAppointmentDto(
      id: appointmentId,
      bookingNumber: 'APT-777',
      status: AppointmentStatus.confirmed,
      scheduledStart: DateTime.utc(2026, 12, 8, 10),
      scheduledEnd: DateTime.utc(2026, 12, 8, 10, 30),
      totalPrice: 500,
      totalDurationMinutes: 30,
      branch: const AppointmentBranchDto(
        id: 'branch-1',
        name: 'Main Branch',
        address: 'Sector 14',
        timezone: 'Asia/Kolkata',
        business: BusinessSummaryDto(id: 'biz-1', name: 'Clinic One'),
      ),
      services: const [],
    );
  }

  @override
  Future<dynamic> noSuchMethod(Invocation invocation) =>
      super.noSuchMethod(invocation);
}

CustomerNotificationDto _queueNotif({
  String id = 'n-q1',
  bool isRead = false,
  String entryId = 'q-entry-1',
}) {
  return CustomerNotificationDto(
    id: id,
    category: NotificationCategory.queue,
    eventType: 'QUEUE_TOKEN_ISSUED',
    title: 'Queue token issued',
    message: 'Token V-005 issued.',
    queueEntryId: entryId,
    payload: {'targetType': 'QUEUE_ENTRY', 'queueEntryId': entryId},
    isRead: isRead,
    createdAt: DateTime.utc(2026, 12, 8, 10, 0),
  );
}

CustomerNotificationDto _apptNotif({
  String id = 'n-a1',
  bool isRead = false,
  String appointmentId = 'appt-1',
}) {
  return CustomerNotificationDto(
    id: id,
    category: NotificationCategory.appointment,
    eventType: 'APPOINTMENT_BOOKED',
    title: 'Appointment confirmed',
    message: 'APT-777 confirmed.',
    appointmentId: appointmentId,
    payload: {'targetType': 'APPOINTMENT', 'appointmentId': appointmentId},
    isRead: isRead,
    createdAt: DateTime.utc(2026, 12, 8, 9, 30),
  );
}

CustomerNotificationDto _supportNotif({
  String id = 'n-s1',
  bool isRead = false,
}) {
  return CustomerNotificationDto(
    id: id,
    category: NotificationCategory.system,
    eventType: 'SUPPORT_TICKET_CREATED',
    title: 'Support ticket opened',
    message: 'Ticket T-90 created.',
    referenceId: 'ticket-90',
    payload: {'targetType': 'SUPPORT_TICKET', 'ticketId': 'ticket-90'},
    isRead: isRead,
    createdAt: DateTime.utc(2026, 12, 8, 9, 0),
  );
}

void main() {
  group('Notification Providers Unit Tests', () {
    test(
        'Inbox pagination, deduplicated concurrent markAsRead, markAllAsRead, and logout cleanup',
        () async {
      final repo = _FakeNotificationRepository();
      final markCompleter = Completer<MarkNotificationReadResultDto>();
      repo.unreadCountServer = 2;

      repo.onGetNotifications = ({required page, required limit, required filter}) async {
        if (page == 1) {
          return PaginatedNotificationsDto(
            items: [_queueNotif(id: 'n-1'), _apptNotif(id: 'n-2')],
            unreadCount: 2,
            pagination: const PaginationMeta(
              page: 1,
              limit: 20,
              total: 3,
              totalPages: 2,
              hasNext: true,
            ),
          );
        }
        return PaginatedNotificationsDto(
          items: [_supportNotif(id: 'n-3', isRead: true)],
          unreadCount: 2,
          pagination: const PaginationMeta(
            page: 2,
            limit: 20,
            total: 3,
            totalPages: 2,
            hasNext: false,
          ),
        );
      };

      repo.onMarkRead = (_) => markCompleter.future;

      final container = ProviderContainer(
        overrides: [
          authRepositoryProvider.overrideWithValue(_NotifTestAuthRepo()),
          notificationRepositoryProvider.overrideWithValue(repo),
        ],
      );
      addTearDown(container.dispose);

      await container.read(authControllerProvider.notifier).restoreSession();
      await container.read(notificationsInboxControllerProvider.notifier).load();

      expect(container.read(notificationsInboxControllerProvider).items, hasLength(2));
      expect(container.read(unreadNotificationCountProvider), 2);

      await container.read(notificationsInboxControllerProvider.notifier).loadMore();
      expect(container.read(notificationsInboxControllerProvider).items, hasLength(3));

      // Duplicate concurrent markAsRead calls share a single PATCH request.
      final f1 = container
          .read(notificationsInboxControllerProvider.notifier)
          .markAsRead('n-1');
      final f2 = container
          .read(notificationsInboxControllerProvider.notifier)
          .markAsRead('n-1');

      expect(repo.markReadCalls, ['n-1']);
      // Count does not decrement before server confirmation.
      expect(container.read(unreadNotificationCountProvider), 2);

      markCompleter.complete(
        MarkNotificationReadResultDto(
          id: 'n-1',
          isRead: true,
          readAt: DateTime.utc(2026, 12, 8, 11, 0),
        ),
      );
      await Future.wait([f1, f2]);

      expect(container.read(unreadNotificationCountProvider), 1);
      expect(
        container.read(notificationsInboxControllerProvider).items.first.isRead,
        isTrue,
      );

      // Mark all as read preserves history and drops unread count to 0.
      await container
          .read(notificationsInboxControllerProvider.notifier)
          .markAllAsRead();
      expect(container.read(unreadNotificationCountProvider), 0);
      expect(
        container
            .read(notificationsInboxControllerProvider)
            .items
            .every((n) => n.isRead),
        isTrue,
      );

      // Logout clears inbox & unread count cleanly.
      await container.read(authControllerProvider.notifier).logout();
      final afterLogout = container.read(notificationsInboxControllerProvider);
      expect(afterLogout.items, isEmpty);
      expect(afterLogout.hasLoadedOnce, isFalse);
      expect(container.read(unreadNotificationCountProvider), 0);
    });

    test('NotificationPreferencesController rolls back on failure and clears on logout',
        () async {
      final repo = _FakeNotificationRepository();
      var shouldFail = true;
      repo.onGetPreferences = () async => const NotificationPreferencesDto(
            pushEnabled: true,
            queueEnabled: true,
            appointmentEnabled: false,
          );
      repo.onUpdatePreferences = ({
        bool? pushEnabled,
        bool? queueEnabled,
        bool? appointmentEnabled,
      }) async {
        if (shouldFail) {
          throw const ApiException(
            statusCode: 500,
            code: 'INTERNAL_SERVER_ERROR',
            message: 'Save failed.',
          );
        }
        return NotificationPreferencesDto(
          pushEnabled: pushEnabled ?? true,
          queueEnabled: queueEnabled ?? true,
          appointmentEnabled: appointmentEnabled ?? false,
        );
      };

      final container = ProviderContainer(
        overrides: [
          authRepositoryProvider.overrideWithValue(_NotifTestAuthRepo()),
          notificationRepositoryProvider.overrideWithValue(repo),
        ],
      );
      addTearDown(container.dispose);

      await container.read(authControllerProvider.notifier).restoreSession();
      await container
          .read(notificationPreferencesControllerProvider.notifier)
          .load();

      final ok1 = await container
          .read(notificationPreferencesControllerProvider.notifier)
          .updatePreference(pushEnabled: false);
      expect(ok1, isFalse);
      // Rolled back to true.
      expect(
        container
            .read(notificationPreferencesControllerProvider)
            .preferences
            ?.pushEnabled,
        isTrue,
      );
      expect(
        container.read(notificationPreferencesControllerProvider).saveError,
        'Save failed.',
      );

      shouldFail = false;
      final ok2 = await container
          .read(notificationPreferencesControllerProvider.notifier)
          .updatePreference(pushEnabled: false);
      expect(ok2, isTrue);
      expect(
        container
            .read(notificationPreferencesControllerProvider)
            .preferences
            ?.pushEnabled,
        isFalse,
      );

      await container.read(authControllerProvider.notifier).logout();
      expect(
        container.read(notificationPreferencesControllerProvider).preferences,
        isNull,
      );
    });

    test(
        'Device registration skips cleanly when unconfigured; registers, refreshes, and revokes before logout when configured',
        () async {
      final repo = _FakeNotificationRepository();
      final unconfiguredContainer = ProviderContainer(
        overrides: [
          authRepositoryProvider.overrideWithValue(_NotifTestAuthRepo()),
          notificationRepositoryProvider.overrideWithValue(repo),
        ],
      );
      addTearDown(unconfiguredContainer.dispose);

      await unconfiguredContainer
          .read(authControllerProvider.notifier)
          .restoreSession();
      final unconfiguredOk = await unconfiguredContainer
          .read(notificationDeviceControllerProvider.notifier)
          .registerCurrentDeviceIfConfigured();
      expect(unconfiguredOk, isFalse);
      expect(repo.registeredTokens, isEmpty);

      final fakePush = _FakePushTokenProvider();
      addTearDown(fakePush.dispose);
      final configuredContainer = ProviderContainer(
        overrides: [
          authRepositoryProvider.overrideWithValue(_NotifTestAuthRepo()),
          notificationRepositoryProvider.overrideWithValue(repo),
          pushTokenProvider.overrideWithValue(fakePush),
        ],
      );
      addTearDown(configuredContainer.dispose);

      await configuredContainer
          .read(authControllerProvider.notifier)
          .restoreSession();
      final ok = await configuredContainer
          .read(notificationDeviceControllerProvider.notifier)
          .registerCurrentDeviceIfConfigured();
      expect(ok, isTrue);
      expect(repo.registeredTokens, ['fcm-live-token-123456']);

      fakePush.emitRefresh('fcm-refreshed-token-7890');
      await Future<void>.delayed(Duration.zero);
      expect(
        repo.registeredTokens,
        ['fcm-live-token-123456', 'fcm-refreshed-token-7890'],
      );

      await configuredContainer.read(authControllerProvider.notifier).logout();
      expect(repo.revokedTokens, ['fcm-refreshed-token-7890']);
    });
  });

  group('Notifications UI, Home Badge & Navigation Tests', () {
    testWidgets(
        'HomeScreen unread badge syncs with inbox mark-read and mark-all-read, navigating to Queue & Appointment details',
        (tester) async {
      final repo = _FakeNotificationRepository();
      repo.unreadCountServer = 2;
      repo.onGetNotifications = ({required page, required limit, required filter}) async {
        final items = [
          _queueNotif(id: 'n-q1', isRead: false, entryId: 'q-entry-1'),
          _apptNotif(id: 'n-a1', isRead: false, appointmentId: 'appt-1'),
          _supportNotif(id: 'n-s1', isRead: true),
        ];
        final filtered = filter.category == NotificationCategory.queue
            ? [items[0]]
            : (filter.unreadOnly
                ? items.where((i) => !i.isRead).toList()
                : items);
        return PaginatedNotificationsDto(
          items: filtered,
          unreadCount: repo.unreadCountServer,
          pagination: PaginationMeta(
            page: 1,
            limit: 20,
            total: filtered.length,
            totalPages: 1,
            hasNext: false,
          ),
        );
      };

      late ProviderContainer container;
      await tester.pumpWidget(
        ProviderScope(
          overrides: [
            authRepositoryProvider.overrideWithValue(_NotifTestAuthRepo()),
            homeRepositoryProvider.overrideWithValue(_StubHomeRepo(unreadCount: 2)),
            discoveryRepositoryProvider.overrideWithValue(_StubDiscoveryRepo()),
            locationServiceProvider.overrideWithValue(_StubLocationService()),
            notificationRepositoryProvider.overrideWithValue(repo),
            queueRepositoryProvider.overrideWithValue(_StubQueueRepo()),
            appointmentRepositoryProvider.overrideWithValue(_StubAppointmentRepo()),
          ],
          child: Consumer(
            builder: (context, ref, _) {
              container = ProviderScope.containerOf(context);
              return const MaterialApp(home: HomeScreen());
            },
          ),
        ),
      );

      await container.read(authControllerProvider.notifier).restoreSession();
      await tester.pumpAndSettle();

      // Home badge displays 2 from HomeDashboardDto.unreadNotificationCount.
      expect(find.byKey(const ValueKey('home-unread-badge')), findsOneWidget);
      expect(find.text('2'), findsOneWidget);

      // Open Inbox from Home bell icon.
      await tester.tap(find.byIcon(Icons.notifications_none_rounded));
      await tester.pumpAndSettle();

      expect(find.text('Queue token issued'), findsOneWidget);
      expect(find.text('Appointment confirmed'), findsOneWidget);
      expect(find.text('Support ticket opened'), findsOneWidget);

      // Tap unsupported SUPPORT_TICKET notification -> shows safe SnackBar without crashing.
      await tester.tap(find.text('Support ticket opened'));
      await tester.pumpAndSettle();
      expect(
        find.text('No detailed destination is linked to this notification.'),
        findsOneWidget,
      );

      // Tap unread Queue notification -> marks read (count becomes 1) and opens QueueTrackerScreen.
      await tester.tap(find.text('Queue token issued'));
      await tester.pumpAndSettle();
      expect(repo.markReadCalls, contains('n-q1'));
      expect(find.text('V-005'), findsOneWidget);

      // Return to inbox, mark all read -> unread count drops to 0.
      await tester.tap(find.byIcon(Icons.chevron_left_rounded).first);
      await tester.pumpAndSettle();
      await tester.tap(find.byKey(const ValueKey('notifications-mark-all-read')));
      await tester.pumpAndSettle();
      expect(repo.markAllCalls, 1);

      // Pop back to Home -> unread badge is gone.
      await tester.tap(find.byIcon(Icons.chevron_left_rounded).first);
      await tester.pumpAndSettle();
      expect(find.byKey(const ValueKey('home-unread-badge')), findsNothing);
    });

    testWidgets(
        'NotificationsScreen handles error + Retry, empty state, and APPOINTMENT navigation',
        (tester) async {
      final repo = _FakeNotificationRepository();
      var attempt = 0;
      repo.onGetNotifications = ({required page, required limit, required filter}) async {
        attempt++;
        if (attempt == 1) {
          throw const ApiException(
            statusCode: 500,
            code: 'INTERNAL_SERVER_ERROR',
            message: 'Inbox unavailable.',
          );
        }
        if (filter.category == NotificationCategory.system) {
          return const PaginatedNotificationsDto(
            items: [],
            unreadCount: 1,
            pagination: PaginationMeta(
              page: 1,
              limit: 20,
              total: 0,
              totalPages: 0,
              hasNext: false,
            ),
          );
        }
        return PaginatedNotificationsDto(
          items: [_apptNotif(id: 'n-a1', appointmentId: 'appt-1')],
          unreadCount: 1,
          pagination: const PaginationMeta(
            page: 1,
            limit: 20,
            total: 1,
            totalPages: 1,
            hasNext: false,
          ),
        );
      };

      late ProviderContainer container;
      await tester.pumpWidget(
        ProviderScope(
          overrides: [
            authRepositoryProvider.overrideWithValue(_NotifTestAuthRepo()),
            notificationRepositoryProvider.overrideWithValue(repo),
            appointmentRepositoryProvider.overrideWithValue(_StubAppointmentRepo()),
          ],
          child: Consumer(
            builder: (context, ref, _) {
              container = ProviderScope.containerOf(context);
              return const MaterialApp(home: NotificationsScreen());
            },
          ),
        ),
      );

      await container.read(authControllerProvider.notifier).restoreSession();
      await tester.pumpAndSettle();

      expect(find.text('Inbox unavailable.'), findsOneWidget);
      await tester.tap(find.text('Retry'));
      await tester.pumpAndSettle();
      expect(find.text('Appointment confirmed'), findsOneWidget);

      await tester.tap(find.byKey(const ValueKey('notif-filter-system')));
      await tester.pumpAndSettle();
      expect(find.text('No notifications in this category'), findsOneWidget);

      await tester.tap(find.byKey(const ValueKey('notif-filter-all')));
      await tester.pumpAndSettle();
      await tester.tap(find.text('Appointment confirmed'));
      await tester.pumpAndSettle();
      expect(find.text('APT-777'), findsOneWidget);
    });

    testWidgets(
        'SettingsScreen opens NotificationPreferencesScreen, updates supported toggles, and rolls back on failure',
        (tester) async {
      final repo = _FakeNotificationRepository();
      repo.onGetPreferences = () async => const NotificationPreferencesDto(
            pushEnabled: true,
            queueEnabled: true,
            appointmentEnabled: true,
          );

      var failSave = false;
      repo.onUpdatePreferences = ({
        bool? pushEnabled,
        bool? queueEnabled,
        bool? appointmentEnabled,
      }) async {
        if (failSave) {
          throw const ApiException(
            statusCode: 500,
            code: 'INTERNAL_SERVER_ERROR',
            message: 'Preference save error.',
          );
        }
        return NotificationPreferencesDto(
          pushEnabled: pushEnabled ?? true,
          queueEnabled: queueEnabled ?? true,
          appointmentEnabled: appointmentEnabled ?? true,
        );
      };

      late ProviderContainer container;
      await tester.pumpWidget(
        ProviderScope(
          overrides: [
            authRepositoryProvider.overrideWithValue(_NotifTestAuthRepo()),
            notificationRepositoryProvider.overrideWithValue(repo),
          ],
          child: Consumer(
            builder: (context, ref, _) {
              container = ProviderScope.containerOf(context);
              return const MaterialApp(home: SettingsScreen());
            },
          ),
        ),
      );

      await container.read(authControllerProvider.notifier).restoreSession();
      await tester.pumpAndSettle();

      await tester.tap(find.text('Notifications'));
      await tester.pumpAndSettle();

      expect(find.text('Notification Preferences'), findsOneWidget);
      expect(find.text('Push Notifications'), findsOneWidget);
      expect(find.text('Queue Updates'), findsOneWidget);
      expect(find.text('Appointment Updates'), findsOneWidget);
      expect(
        find.textContaining('Push notification delivery (FCM) is not configured'),
        findsOneWidget,
      );

      await tester.tap(find.byKey(const ValueKey('pref-queue-switch')));
      await tester.pumpAndSettle();
      expect(
        container
            .read(notificationPreferencesControllerProvider)
            .preferences
            ?.queueEnabled,
        isFalse,
      );

      failSave = true;
      await tester.tap(find.byKey(const ValueKey('pref-push-switch')));
      await tester.pumpAndSettle();
      expect(find.text('Preference save error.'), findsOneWidget);
      expect(
        container
            .read(notificationPreferencesControllerProvider)
            .preferences
            ?.pushEnabled,
        isTrue,
      );
    });
  });
}
