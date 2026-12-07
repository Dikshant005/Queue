import 'dart:async';
import 'package:flowguard/core/location/location_service.dart';
import 'package:flowguard/core/network/api_exception.dart';
import 'package:flowguard/core/providers/core_providers.dart';
import 'package:flowguard/data/models/activity_models.dart';
import 'package:flowguard/data/models/appointment_models.dart';
import 'package:flowguard/data/models/auth_models.dart';
import 'package:flowguard/data/models/home_models.dart';
import 'package:flowguard/data/models/queue_models.dart';
import 'package:flowguard/data/repositories/activity_repository.dart';
import 'package:flowguard/data/repositories/appointment_repository.dart';
import 'package:flowguard/data/repositories/auth_repository.dart';
import 'package:flowguard/data/repositories/discovery_repository.dart';
import 'package:flowguard/data/repositories/home_repository.dart';
import 'package:flowguard/data/repositories/queue_repository.dart';
import 'package:flowguard/presentation/activity_screen/activity_screen.dart';
import 'package:flowguard/presentation/activity_screen/providers/activity_provider.dart';
import 'package:flowguard/presentation/auth_screens/providers/auth_provider.dart';
import 'package:flowguard/presentation/home_screen/home_screen.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';

class _ActivityTestAuthRepo implements AuthRepository {
  final AuthUser user = const AuthUser(
    id: 'cust-1',
    fullName: 'Riya Verma',
    phone: '9876543210',
  );

  @override
  Future<AuthUser?> restoreSession() async => user;

  @override
  Future<void> logout() async {}

  @override
  Future<AuthUser> getMe() async => user;

  @override
  Future<dynamic> noSuchMethod(Invocation invocation) =>
      super.noSuchMethod(invocation);
}

class _FakeActivityRepository implements ActivityRepository {
  final List<({int page, int limit, ActivityFeedFilter filter})> feedCalls = [];
  final List<String> detailCalls = [];

  Future<PaginatedActivityFeedDto> Function({
    required int page,
    required int limit,
    required ActivityFeedFilter filter,
  })? onGetFeed;

  Future<CustomerActivityDetailDto> Function(String activityId)? onGetDetail;

  @override
  Future<PaginatedActivityFeedDto> getActivityFeed({
    int page = 1,
    int limit = 20,
    ActivityFeedFilter filter = const ActivityFeedFilter(),
  }) async {
    feedCalls.add((page: page, limit: limit, filter: filter));
    if (onGetFeed != null) {
      return onGetFeed!(page: page, limit: limit, filter: filter);
    }
    return const PaginatedActivityFeedDto(
      items: [],
      pagination: PaginationMeta(
        page: 1,
        limit: 20,
        total: 0,
        totalPages: 0,
        hasNext: false,
      ),
    );
  }

  @override
  Future<CustomerActivityDetailDto> getActivityDetail(String activityId) async {
    detailCalls.add(activityId);
    if (onGetDetail != null) {
      return onGetDetail!(activityId);
    }
    throw const ApiException(
      statusCode: 404,
      code: 'ACTIVITY_NOT_FOUND',
      message: 'Activity item was not found.',
    );
  }
}

class _StubHomeRepo implements HomeRepository {
  @override
  Future<HomeDashboardDto> getHome({
    double? latitude,
    double? longitude,
    double radiusKm = 10,
    int page = 1,
    int limit = 20,
  }) async =>
      const HomeDashboardDto(
        customer: HomeCustomerDto(
          id: 'cust-1',
          fullName: 'Riya Verma',
          firstName: 'Riya',
        ),
        categories: [],
        nearbyBusinesses: PaginatedNearbyBusinesses(
          items: [],
          pagination: PaginationMeta(
            page: 1,
            limit: 20,
            total: 0,
            totalPages: 0,
            hasNext: false,
          ),
        ),
        unreadNotificationCount: 0,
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

class _StubQueueRepo implements QueueRepository {
  final Map<String, CustomerQueueEntryDto> entries = {};

  @override
  Future<CustomerQueueEntryDto> getQueueEntryDetail(String entryId) async {
    return entries[entryId] ??
        CustomerQueueEntryDto(
          id: entryId,
          entryType: 'CUSTOMER_VISIT',
          status: QueueEntryStatus.waiting,
          branch: const QueueEntryBranchDto(
            id: 'branch-1',
            name: 'Main Branch',
            address: '500 Activity Blvd',
            business: BusinessSummaryDto(id: 'biz-1', name: 'Clinic One'),
          ),
          lane: const QueueEntryLaneDto(
            id: 'lane-1',
            kind: 'VISIT',
            name: 'Visit Lane',
          ),
          session: const QueueEntrySessionDto(
            id: 'sess-1',
            status: 'open',
          ),
          services: const [],
          token: const QueueTokenDto(
            id: 'tok-1',
            tokenNumber: 1,
            tokenLetter: 'A',
            tokenDisplay: 'A-001',
            status: 'ACTIVE',
          ),
        );
  }

  @override
  Future<dynamic> noSuchMethod(Invocation invocation) =>
      super.noSuchMethod(invocation);
}

class _StubAppointmentRepo implements AppointmentRepository {
  final Map<String, CustomerAppointmentDto> details = {};

  @override
  Future<CustomerAppointmentDto> getAppointmentDetail(
      String appointmentId) async {
    return details[appointmentId] ??
        CustomerAppointmentDto(
          id: appointmentId,
          bookingNumber: 'APT-100',
          status: AppointmentStatus.confirmed,
          scheduledStart: DateTime.utc(2026, 12, 8, 10),
          scheduledEnd: DateTime.utc(2026, 12, 8, 10, 30),
          totalPrice: 500,
          totalDurationMinutes: 30,
          branch: const AppointmentBranchDto(
            id: 'branch-1',
            name: 'Main Branch',
            address: '500 Activity Blvd',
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

CustomerActivityItemDto _queueItem(
  String uuid, {
  String status = 'WAITING',
  String token = 'V-001',
  String? linkedBooking,
}) {
  return CustomerActivityItemDto(
    activityId: 'queue:$uuid',
    activityType: ActivityType.queue,
    sourceEntity: ActivitySourceEntityDto(
      kind: ActivitySourceKind.queueEntry,
      id: uuid,
    ),
    latestStatus: status,
    activityAt: DateTime.utc(2026, 12, 8, 10, 15),
    createdAt: DateTime.utc(2026, 12, 8, 9, 55),
    branch: const ActivityBranchDto(
      id: 'branch-1',
      name: 'Main Branch',
      timezone: 'Asia/Kolkata',
      business: ActivityBranchBusinessDto(id: 'biz-1', name: 'Clinic One'),
    ),
    services: const [
      ActivityServiceItemDto(
        branchServiceId: 'bs-1',
        name: 'Queue Consult',
        price: 300,
        durationMinutes: 15,
        order: 0,
      ),
    ],
    totalPrice: 300,
    totalDurationMinutes: 15,
    queue: ActivityQueueSummaryDto(
      entryType:
          linkedBooking != null ? 'APPOINTMENT_SERVICE' : 'CUSTOMER_VISIT',
      lane: const ActivityQueueLaneDto(
        id: 'lane-1',
        kind: 'VISIT',
        name: 'Visit Lane',
      ),
      token: ActivityQueueTokenDto(
        id: 'tok-1',
        tokenNumber: 1,
        tokenLetter: 'V',
        tokenDisplay: token,
        status: 'ACTIVE',
      ),
      appointment: linkedBooking != null
          ? ActivityQueueAppointmentRefDto(
              appointmentId: '22222222-2222-4222-8222-222222222222',
              appointmentServiceId: 'asvc-1',
              bookingNumber: linkedBooking,
            )
          : null,
    ),
    events: [
      ActivityTimelineEventDto(
        id: 'evt-1',
        action: 'APPROVED',
        newStatus: status,
        createdAt: DateTime.utc(2026, 12, 8, 10, 0),
      ),
    ],
  );
}

CustomerActivityItemDto _apptItem(
  String uuid, {
  String bookingNumber = 'APT-100',
  String status = 'confirmed',
  bool checkedIn = false,
}) {
  return CustomerActivityItemDto(
    activityId: 'appointment:$uuid',
    activityType: ActivityType.appointment,
    sourceEntity: ActivitySourceEntityDto(
      kind: ActivitySourceKind.appointment,
      id: uuid,
    ),
    latestStatus: status,
    activityAt: DateTime.utc(2026, 12, 8, 10, 0),
    createdAt: DateTime.utc(2026, 12, 7, 10, 0),
    branch: const ActivityBranchDto(
      id: 'branch-1',
      name: 'Main Branch',
      timezone: 'Asia/Kolkata',
      business: ActivityBranchBusinessDto(id: 'biz-1', name: 'Clinic One'),
    ),
    services: [
      ActivityServiceItemDto(
        branchServiceId: 'bs-2',
        name: 'Dental Checkup',
        price: 500,
        durationMinutes: 30,
        order: 0,
        checkedIn: checkedIn,
      ),
    ],
    totalPrice: 500,
    totalDurationMinutes: 30,
    appointment: ActivityAppointmentSummaryDto(
      bookingNumber: bookingNumber,
      scheduledStart: DateTime.utc(2026, 12, 8, 10, 0),
      scheduledEnd: DateTime.utc(2026, 12, 8, 10, 30),
    ),
    events: const [],
  );
}

void main() {
  const q1 = '11111111-1111-4111-8111-111111111111';
  const q2 = '33333333-3333-4333-8333-333333333333';
  const a1 = '22222222-2222-4222-8222-222222222222';

  group('ActivityController Unit Tests', () {
    test(
        'pagination, filter resets, stale response discard, date filters, warning preservation, and logout cleanup',
        () async {
      final repo = _FakeActivityRepository();
      final slowAllCompleter = Completer<PaginatedActivityFeedDto>();
      var failRefresh = false;

      repo.onGetFeed = ({required page, required limit, required filter}) async {
        if (failRefresh) {
          throw const ApiException(
            statusCode: 503,
            code: 'INTERNAL_SERVER_ERROR',
            message: 'Temporary error.',
          );
        }
        if (filter.type == null && filter.status == null && page == 1) {
          return PaginatedActivityFeedDto(
            items: [_queueItem(q1)],
            pagination: const PaginationMeta(
              page: 1,
              limit: 20,
              total: 2,
              totalPages: 2,
              hasNext: true,
            ),
          );
        }
        if (page == 2) {
          return PaginatedActivityFeedDto(
            items: [_apptItem(a1)],
            pagination: const PaginationMeta(
              page: 2,
              limit: 20,
              total: 2,
              totalPages: 2,
              hasNext: false,
            ),
          );
        }
        if (filter.status == ActivityStatusFilter.waiting) {
          return slowAllCompleter.future;
        }
        return PaginatedActivityFeedDto(
          items: [_apptItem(a1)],
          pagination: const PaginationMeta(
            page: 1,
            limit: 20,
            total: 1,
            totalPages: 1,
            hasNext: false,
          ),
        );
      };

      final container = ProviderContainer(
        overrides: [
          authRepositoryProvider.overrideWithValue(_ActivityTestAuthRepo()),
          activityRepositoryProvider.overrideWithValue(repo),
        ],
      );
      addTearDown(container.dispose);

      await container.read(authControllerProvider.notifier).restoreSession();
      await container.read(activityControllerProvider.notifier).load();

      expect(container.read(activityControllerProvider).items, hasLength(1));
      expect(container.read(activityControllerProvider).hasNext, isTrue);

      await container.read(activityControllerProvider.notifier).loadMore();
      expect(container.read(activityControllerProvider).items, hasLength(2));
      expect(container.read(activityControllerProvider).hasNext, isFalse);

      // Select queue-only status WAITING while slow response is pending, then switch to Appointments tab.
      unawaited(
        container
            .read(activityControllerProvider.notifier)
            .selectStatus(ActivityStatusFilter.waiting),
      );
      await container
          .read(activityControllerProvider.notifier)
          .selectTab(ActivityFeedTab.appointments);

      // Complete older WAITING request late; stale generation must ignore it.
      slowAllCompleter.complete(
        PaginatedActivityFeedDto(
          items: [_queueItem(q2)],
          pagination: const PaginationMeta(
            page: 1,
            limit: 20,
            total: 1,
            totalPages: 1,
            hasNext: false,
          ),
        ),
      );
      await Future<void>.delayed(Duration.zero);

      final afterSwitch = container.read(activityControllerProvider);
      expect(afterSwitch.filter.type, ActivityType.appointment);
      expect(afterSwitch.filter.status, isNull);
      expect(afterSwitch.items.single.activityId, 'appointment:$a1');

      // Date range filter updates parameters cleanly and rejects reversed dates locally.
      await container
          .read(activityControllerProvider.notifier)
          .setDateRange(fromDate: '2026-12-10', toDate: '2026-12-01');
      expect(
        container.read(activityControllerProvider).refreshWarning,
        contains('Start date'),
      );

      await container
          .read(activityControllerProvider.notifier)
          .setDateRange(fromDate: '2026-12-01', toDate: '2026-12-08');
      expect(repo.feedCalls.last.filter.fromDate, '2026-12-01');
      expect(repo.feedCalls.last.filter.toDate, '2026-12-08');

      // Refresh failure while items exist preserves cached items and sets warning.
      failRefresh = true;
      await container
          .read(activityControllerProvider.notifier)
          .load(forceRefresh: true);
      expect(container.read(activityControllerProvider).items, hasLength(1));
      expect(
        container.read(activityControllerProvider).refreshWarning,
        'Temporary error.',
      );

      // Logout clears activity state immediately.
      await container.read(authControllerProvider.notifier).logout();
      final afterLogout = container.read(activityControllerProvider);
      expect(afterLogout.items, isEmpty);
      expect(afterLogout.hasLoadedOnce, isFalse);
      expect(afterLogout.pagination, isNull);
    });
  });

  group('ActivityScreen Widget & Navigation Tests', () {
    testWidgets(
        'ActivityScreen renders unified queue + linked appointment cards and routes via GET /activity/:activityId',
        (tester) async {
      final repo = _FakeActivityRepository();
      final queueRepo = _StubQueueRepo();
      final apptRepo = _StubAppointmentRepo();

      repo.onGetFeed = ({required page, required limit, required filter}) async {
        if (filter.type == ActivityType.queue) {
          return PaginatedActivityFeedDto(
            items: [_queueItem(q1, linkedBooking: 'APT-100')],
            pagination: const PaginationMeta(
              page: 1,
              limit: 20,
              total: 1,
              totalPages: 1,
              hasNext: false,
            ),
          );
        }
        return PaginatedActivityFeedDto(
          items: [
            _queueItem(q1, linkedBooking: 'APT-100'),
            _apptItem(a1, bookingNumber: 'APT-100', checkedIn: true),
          ],
          pagination: const PaginationMeta(
            page: 1,
            limit: 20,
            total: 2,
            totalPages: 1,
            hasNext: false,
          ),
        );
      };

      repo.onGetDetail = (activityId) async {
        if (activityId == 'queue:$q1') {
          return CustomerActivityDetailDto(
            item: _queueItem(q1, linkedBooking: 'APT-100'),
            queueDetail: await queueRepo.getQueueEntryDetail(q1),
          );
        }
        if (activityId == 'appointment:$a1') {
          return CustomerActivityDetailDto(
            item: _apptItem(a1, bookingNumber: 'APT-100', checkedIn: true),
            appointmentDetail: await apptRepo.getAppointmentDetail(a1),
          );
        }
        throw const ApiException(
          statusCode: 404,
          code: 'ACTIVITY_NOT_FOUND',
          message: 'Activity item was not found.',
        );
      };

      late ProviderContainer container;
      await tester.pumpWidget(
        ProviderScope(
          overrides: [
            authRepositoryProvider.overrideWithValue(_ActivityTestAuthRepo()),
            activityRepositoryProvider.overrideWithValue(repo),
            queueRepositoryProvider.overrideWithValue(queueRepo),
            appointmentRepositoryProvider.overrideWithValue(apptRepo),
          ],
          child: Consumer(
            builder: (context, ref, _) {
              container = ProviderScope.containerOf(context);
              return const MaterialApp(home: ActivityScreen());
            },
          ),
        ),
      );

      await container.read(authControllerProvider.notifier).restoreSession();
      await tester.pumpAndSettle();

      // Both appointment and linked queue item appear distinctly (no deduplication).
      expect(find.text('Queue Consult'), findsOneWidget);
      expect(find.text('Token V-001'), findsOneWidget);
      expect(find.text('Dental Checkup'), findsOneWidget);
      expect(find.text('#APT-100'), findsOneWidget);

      // Appointments tab hides queue-only status filter chips like "Waiting".
      await tester.tap(find.byKey(const ValueKey('activity-tab-appointments')));
      await tester.pumpAndSettle();
      expect(
        find.byKey(const ValueKey('activity-status-WAITING')),
        findsNothing,
      );
      expect(
        find.byKey(const ValueKey('activity-status-CONFIRMED')),
        findsOneWidget,
      );

      // Queue tab sends type=QUEUE and opens QueueTrackerScreen via GET /activity/queue:<id>.
      await tester.tap(find.byKey(const ValueKey('activity-tab-queue')));
      await tester.pumpAndSettle();
      expect(
        find.byKey(const ValueKey('activity-status-CONFIRMED')),
        findsNothing,
      );

      await tester.tap(find.text('View Tracker →'));
      await tester.pumpAndSettle();
      expect(repo.detailCalls, contains('queue:$q1'));
      expect(find.text('A-001'), findsOneWidget);
    });

    testWidgets(
        'ActivityScreen navigates APPOINTMENT item via GET /activity/appointment:<id>, clears filters, and handles 404 safely',
        (tester) async {
      final repo = _FakeActivityRepository();
      final apptRepo = _StubAppointmentRepo();

      repo.onGetFeed = ({required page, required limit, required filter}) async {
        if (filter.status == ActivityStatusFilter.noShow) {
          return const PaginatedActivityFeedDto(
            items: [],
            pagination: PaginationMeta(
              page: 1,
              limit: 20,
              total: 0,
              totalPages: 0,
              hasNext: false,
            ),
          );
        }
        return PaginatedActivityFeedDto(
          items: [_apptItem(a1, bookingNumber: 'APT-202')],
          pagination: const PaginationMeta(
            page: 1,
            limit: 20,
            total: 1,
            totalPages: 1,
            hasNext: false,
          ),
        );
      };

      var shouldFail404 = true;
      repo.onGetDetail = (activityId) async {
        if (shouldFail404) {
          throw const ApiException(
            statusCode: 404,
            code: 'ACTIVITY_NOT_FOUND',
            message: 'Activity item was not found.',
          );
        }
        return CustomerActivityDetailDto(
          item: _apptItem(a1, bookingNumber: 'APT-202'),
          appointmentDetail: await apptRepo.getAppointmentDetail(a1),
        );
      };

      late ProviderContainer container;
      await tester.pumpWidget(
        ProviderScope(
          overrides: [
            authRepositoryProvider.overrideWithValue(_ActivityTestAuthRepo()),
            activityRepositoryProvider.overrideWithValue(repo),
            appointmentRepositoryProvider.overrideWithValue(apptRepo),
          ],
          child: Consumer(
            builder: (context, ref, _) {
              container = ProviderScope.containerOf(context);
              return const MaterialApp(home: ActivityScreen());
            },
          ),
        ),
      );

      await container.read(authControllerProvider.notifier).restoreSession();
      await tester.pumpAndSettle();

      // Empty filter result shows Clear Filters and restores feed when tapped.
      await container
          .read(activityControllerProvider.notifier)
          .selectStatus(ActivityStatusFilter.noShow);
      await tester.pumpAndSettle();
      expect(find.text('No Matching Activity'), findsOneWidget);
      await tester.tap(find.text('Clear Filters'));
      await tester.pumpAndSettle();
      expect(find.text('#APT-202'), findsOneWidget);

      await tester.tap(find.text('View Details →'));
      await tester.pumpAndSettle();
      expect(find.text('Activity item was not found.'), findsOneWidget);

      shouldFail404 = false;
      await tester.tap(find.text('View Details →'));
      await tester.pumpAndSettle();
      expect(repo.detailCalls, ['appointment:$a1', 'appointment:$a1']);
      expect(find.text('APT-100'), findsOneWidget);
    });

    testWidgets(
        'HomeScreen IndexedStack defers Activity load until Activity bottom nav tab is selected',
        (tester) async {
      final repo = _FakeActivityRepository();

      late ProviderContainer container;
      await tester.pumpWidget(
        ProviderScope(
          overrides: [
            authRepositoryProvider.overrideWithValue(_ActivityTestAuthRepo()),
            homeRepositoryProvider.overrideWithValue(_StubHomeRepo()),
            discoveryRepositoryProvider.overrideWithValue(_StubDiscoveryRepo()),
            locationServiceProvider.overrideWithValue(_StubLocationService()),
            activityRepositoryProvider.overrideWithValue(repo),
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

      expect(repo.feedCalls, isEmpty);

      await tester.tap(find.text('My Activity'));
      await tester.pumpAndSettle();

      expect(repo.feedCalls, hasLength(1));
      expect(find.text('No Activity Yet'), findsOneWidget);
    });
  });
}
