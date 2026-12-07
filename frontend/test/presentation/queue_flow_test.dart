import 'dart:async';
import 'package:flowguard/constant/text_constants.dart';
import 'package:flowguard/core/network/api_exception.dart';
import 'package:flowguard/core/providers/core_providers.dart';
import 'package:flowguard/core/storage/token_storage.dart';
import 'package:flowguard/data/models/auth_models.dart';
import 'package:flowguard/data/models/discovery_models.dart';
import 'package:flowguard/data/models/home_models.dart';
import 'package:flowguard/data/models/queue_models.dart';
import 'package:flowguard/data/repositories/auth_repository.dart';
import 'package:flowguard/data/repositories/discovery_repository.dart';
import 'package:flowguard/data/repositories/queue_repository.dart';
import 'package:flowguard/presentation/active_queues_screen/active_queues_screen.dart';
import 'package:flowguard/presentation/auth_screens/providers/auth_provider.dart';
import 'package:flowguard/presentation/queue_history_screen/queue_history_screen.dart';
import 'package:flowguard/presentation/queue_info_screen/queue_info_screen.dart';
import 'package:flowguard/presentation/queue_tracker_screen/providers/queue_provider.dart';
import 'package:flowguard/presentation/queue_tracker_screen/queue_tracker_screen.dart';
import 'package:flowguard/presentation/select_services_screen/select_services_screen.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';

class _QueueTestAuthRepo implements AuthRepository {
  bool failLogout = false;
  final AuthUser user = const AuthUser(
    id: 'user-1',
    fullName: 'Aarav Sharma',
    phone: '9876543210',
  );

  @override
  Future<AuthUser> getMe() async => user;
  @override
  Future<void> logout() async {}
  @override
  Future<AuthTokens> refreshSession(String refreshToken) async =>
      const AuthTokens(accessToken: 'acc', refreshToken: 'ref');
  @override
  Future<AuthUser?> restoreSession() async => user;
  @override
  Future<OtpSendResponse> sendLoginOtp({required String phone}) async =>
      OtpSendResponse(requestId: 'r1', expiresAt: DateTime.now());
  @override
  Future<OtpSendResponse> sendSignupOtp({
    required String fullName,
    required String phone,
  }) async =>
      OtpSendResponse(requestId: 'r1', expiresAt: DateTime.now());
  @override
  Future<VerifyOtpResponse> verifyOtp({
    required String phone,
    required String otp,
  }) async =>
      VerifyOtpResponse(
        status: 'authenticated',
        accessToken: 'acc',
        refreshToken: 'ref',
        user: user,
      );
}

class _QueueTestDiscoveryRepo implements DiscoveryRepository {
  final List<BranchServiceDto> services;

  _QueueTestDiscoveryRepo({required this.services});

  @override
  Future<PaginatedBranchServices> getBranchServices({
    required String branchId,
    int page = 1,
    int limit = 20,
  }) async =>
      PaginatedBranchServices(
        items: services,
        pagination: PaginationMeta(
          page: 1,
          limit: 20,
          total: services.length,
          totalPages: 1,
          hasNext: false,
        ),
      );

  @override
  Future<dynamic> noSuchMethod(Invocation invocation) =>
      super.noSuchMethod(invocation);
}

CustomerQueueEntryDto _buildEntry({
  required String id,
  required QueueEntryStatus status,
  String businessName = 'Sunrise Clinic',
  String branchName = 'North Branch',
  String? tokenDisplay,
  String? declineReason,
}) {
  return CustomerQueueEntryDto(
    id: id,
    entryType: 'CUSTOMER_VISIT',
    status: status,
    branch: QueueEntryBranchDto(
      id: 'br-1',
      name: branchName,
      address: '12 Rajpur Rd',
      city: 'Dehradun',
      business: BusinessSummaryDto(id: 'biz-1', name: businessName),
    ),
    lane: const QueueEntryLaneDto(
      id: 'lane-1',
      kind: 'VISIT',
      name: 'Main Queue',
    ),
    session: const QueueEntrySessionDto(id: 'sess-1', status: 'open'),
    services: const [
      QueueEntryServiceDto(
        branchServiceId: 'bs-1',
        name: 'Consultation',
        price: 300,
        durationMinutes: 15,
        order: 0,
      ),
    ],
    token: tokenDisplay != null
        ? QueueTokenDto(
            id: 'tok-$id',
            tokenNumber: 12,
            tokenLetter: 'A',
            tokenDisplay: tokenDisplay,
            status: 'waiting',
          )
        : null,
    declineReason: declineReason,
    createdAt: DateTime(2026, 12, 8, 9, 0),
  );
}

class _FakeQueueRepository implements QueueRepository {
  Map<String, BranchQueueInfoDto> branchQueues = {};
  Map<String, CustomerQueueEntryDto> entryDetails = {};
  List<CustomerQueueEntryDto> activeEntries = [];
  List<CustomerQueueEntryDto> historyPage1 = [];
  List<CustomerQueueEntryDto> historyPage2 = [];

  int submitCalls = 0;
  List<String> submittedIdempotencyKeys = [];
  List<String>? lastSubmittedServiceIds;
  ApiException? submitError;
  Completer<void>? submitGate;

  int activeCalls = 0;
  int detailCalls = 0;
  int cancelCalls = 0;
  ApiException? cancelError;
  ApiException? detailError;
  Completer<void>? cancelGate;

  @override
  Future<BranchQueueInfoDto> getBranchQueueInfo(String branchId) async {
    return branchQueues[branchId] ??
        BranchQueueInfoDto(
          branch: PublicQueueBranchRefDto(
            id: branchId,
            name: 'Branch $branchId',
            businessName: 'Business $branchId',
            operatingModel: 'VISIT',
          ),
          configurationStatus: 'CONFIGURED',
          availability: 'OPEN',
          session: const PublicQueueSessionDto(
            status: 'open',
            acceptsIncoming: true,
          ),
          lanes: const [
            PublicQueueLaneDto(
              name: 'Main Queue',
              type: 'VISIT',
              active: true,
              paused: false,
              capacity: 20,
              availableCapacity: 12,
              waitingCount: 3,
              calledCount: 1,
              currentlyServing: ['A-010'],
              acceptsNewRequests: true,
            ),
          ],
          services: const [
            PublicQueueServiceDto(
              id: 'svc-1',
              branchServiceId: 'bs-1',
              name: 'Consultation',
              active: true,
              queueEnabled: true,
              acceptsNewRequests: true,
            ),
          ],
        );
  }

  @override
  Future<SubmitQueueEntryResponseDto> submitQueueEntry({
    required String branchId,
    required List<String> branchServiceIds,
    required String idempotencyKey,
  }) async {
    submitCalls++;
    submittedIdempotencyKeys.add(idempotencyKey);
    lastSubmittedServiceIds = branchServiceIds;

    if (submitGate != null) {
      await submitGate!.future;
    }
    if (submitError != null) {
      throw submitError!;
    }

    return const SubmitQueueEntryResponseDto(
      id: 'entry-new',
      entryType: 'CUSTOMER_VISIT',
      status: QueueEntryStatus.pendingApproval,
      services: [
        QueueEntryServiceDto(
          branchServiceId: 'bs-1',
          name: 'Consultation',
          price: 300,
          durationMinutes: 15,
          order: 0,
        ),
      ],
    );
  }

  @override
  Future<List<CustomerQueueEntryDto>> getActiveQueueEntries() async {
    activeCalls++;
    return activeEntries;
  }

  @override
  Future<CustomerQueueEntryDto> getQueueEntryDetail(String entryId) async {
    detailCalls++;
    if (detailError != null) {
      throw detailError!;
    }
    return entryDetails[entryId] ??
        _buildEntry(
          id: entryId,
          status: QueueEntryStatus.waiting,
          tokenDisplay: 'A-012',
        );
  }

  @override
  Future<PaginatedQueueHistoryDto> getQueueHistory({
    int page = 1,
    int limit = 20,
  }) async {
    if (page == 1) {
      return PaginatedQueueHistoryDto(
        items: historyPage1,
        pagination: PaginationMeta(
          page: 1,
          limit: limit,
          total: historyPage1.length + historyPage2.length,
          totalPages: historyPage2.isNotEmpty ? 2 : 1,
          hasNext: historyPage2.isNotEmpty,
        ),
      );
    }
    return PaginatedQueueHistoryDto(
      items: historyPage2,
      pagination: PaginationMeta(
        page: 2,
        limit: limit,
        total: historyPage1.length + historyPage2.length,
        totalPages: 2,
        hasNext: false,
      ),
    );
  }

  @override
  Future<QueueCancellationResultDto> cancelQueueEntry({
    required String entryId,
    String? reason,
  }) async {
    cancelCalls++;
    if (cancelGate != null) {
      await cancelGate!.future;
    }
    if (cancelError != null) {
      throw cancelError!;
    }
    entryDetails[entryId] = _buildEntry(
      id: entryId,
      status: QueueEntryStatus.cancelled,
      tokenDisplay: 'A-012',
    );
    activeEntries = activeEntries.where((e) => e.id != entryId).toList();
    return QueueCancellationResultDto(
      entry: QueueCancellationEntryDto(
        id: entryId,
        branchId: 'br-1',
        status: QueueEntryStatus.cancelled,
        cancelledAt: DateTime(2026, 12, 8, 9, 15),
        capacityReserved: false,
        reason: reason,
      ),
    );
  }
}

void main() {
  group('Phase 4 Queue Providers', () {
    test('branchQueueInfoProvider and queueEntryDetailProvider isolate state by ID',
        () async {
      final repo = _FakeQueueRepository();
      repo.entryDetails['e-1'] = _buildEntry(
        id: 'e-1',
        status: QueueEntryStatus.pendingApproval,
        businessName: 'Alpha Clinic',
      );
      repo.entryDetails['e-2'] = _buildEntry(
        id: 'e-2',
        status: QueueEntryStatus.waiting,
        businessName: 'Beta Salon',
        tokenDisplay: 'B-005',
      );

      final container = ProviderContainer(
        overrides: [
          authRepositoryProvider.overrideWithValue(_QueueTestAuthRepo()),
          queueRepositoryProvider.overrideWithValue(repo),
        ],
      );
      addTearDown(container.dispose);

      await container.read(authControllerProvider.notifier).restoreSession();

      final b1 = await container.read(branchQueueInfoProvider('br-1').future);
      final b2 = await container.read(branchQueueInfoProvider('br-2').future);
      expect(b1.branch.id, 'br-1');
      expect(b2.branch.id, 'br-2');

      await container.read(queueEntryDetailProvider('e-1').notifier).loadEntry();
      await container.read(queueEntryDetailProvider('e-2').notifier).loadEntry();

      expect(
        container.read(queueEntryDetailProvider('e-1')).entry?.branch.business.name,
        'Alpha Clinic',
      );
      expect(
        container.read(queueEntryDetailProvider('e-2')).entry?.branch.business.name,
        'Beta Salon',
      );
      expect(
        container.read(queueEntryDetailProvider('e-2')).entry?.token?.tokenDisplay,
        'B-005',
      );
    });

    test('QueueSubmissionController reuses idempotency key on retry after timeout and rotates on selection change',
        () async {
      final repo = _FakeQueueRepository();
      var uuidSeq = 0;

      final container = ProviderContainer(
        overrides: [
          authRepositoryProvider.overrideWithValue(_QueueTestAuthRepo()),
          queueRepositoryProvider.overrideWithValue(repo),
          queueUuidGeneratorProvider.overrideWithValue(() => 'uuid-${++uuidSeq}'),
        ],
      );
      addTearDown(container.dispose);

      await container.read(authControllerProvider.notifier).restoreSession();
      final sub = container.read(queueSubmissionControllerProvider('br-1').notifier);

      sub.toggleService('bs-1', isTaskModel: false);
      sub.toggleService('bs-2', isTaskModel: false);

      // Simulate network timeout -> uncertain outcome -> same idempotencyKey must be kept
      repo.submitError = const ApiException(
        code: 'TIMEOUT',
        message: 'Timed out',
      );
      final failed = await sub.submit(isTaskModel: false);
      expect(failed, isNull);
      expect(repo.submittedIdempotencyKeys, ['uuid-1']);

      // Retry without changing selection -> reuses 'uuid-1'
      repo.submitError = null;
      final succeeded = await sub.submit(isTaskModel: false);
      expect(succeeded, isNotNull);
      expect(repo.submittedIdempotencyKeys, ['uuid-1', 'uuid-1']);

      // Change selection -> fresh key on next submission
      sub.toggleService('bs-3', isTaskModel: false);
      await sub.submit(isTaskModel: false);
      expect(repo.submittedIdempotencyKeys, ['uuid-1', 'uuid-1', 'uuid-2']);
    });

    test('QueueSubmissionController enforces duplicate tap guard and TASK 1-service constraint',
        () async {
      final repo = _FakeQueueRepository();
      final container = ProviderContainer(
        overrides: [
          authRepositoryProvider.overrideWithValue(_QueueTestAuthRepo()),
          queueRepositoryProvider.overrideWithValue(repo),
        ],
      );
      addTearDown(container.dispose);

      await container.read(authControllerProvider.notifier).restoreSession();
      final sub = container.read(queueSubmissionControllerProvider('br-task').notifier);

      sub.toggleService('bs-1', isTaskModel: true);
      sub.toggleService('bs-2', isTaskModel: true);
      expect(
        container.read(queueSubmissionControllerProvider('br-task')).selectedServiceIds,
        ['bs-2'],
      );

      repo.submitGate = Completer<void>();
      final first = sub.submit(isTaskModel: true);
      final second = await sub.submit(isTaskModel: true);
      expect(second, isNull);
      expect(repo.submitCalls, 1);

      repo.submitGate!.complete();
      expect(await first, isNotNull);
    });

    test('ActiveQueuesController, QueueHistoryController pagination, and logout cleanup',
        () async {
      final repo = _FakeQueueRepository();
      repo.activeEntries = [
        _buildEntry(id: 'act-1', status: QueueEntryStatus.pendingApproval),
      ];
      repo.historyPage1 = [
        _buildEntry(id: 'hist-1', status: QueueEntryStatus.completed),
      ];
      repo.historyPage2 = [
        _buildEntry(id: 'hist-2', status: QueueEntryStatus.noShow),
      ];

      final container = ProviderContainer(
        overrides: [
          authRepositoryProvider.overrideWithValue(_QueueTestAuthRepo()),
          queueRepositoryProvider.overrideWithValue(repo),
        ],
      );
      addTearDown(container.dispose);

      await container.read(authControllerProvider.notifier).restoreSession();

      await container.read(activeQueuesControllerProvider.notifier).loadActiveQueues();
      expect(container.read(activeQueuesControllerProvider).items, hasLength(1));

      final historyNotifier = container.read(queueHistoryControllerProvider.notifier);
      await historyNotifier.loadHistory();
      expect(container.read(queueHistoryControllerProvider).items, hasLength(1));
      expect(container.read(queueHistoryControllerProvider).hasNext, isTrue);

      await historyNotifier.loadMore();
      expect(container.read(queueHistoryControllerProvider).items, hasLength(2));
      expect(container.read(queueHistoryControllerProvider).hasNext, isFalse);

      await container.read(authControllerProvider.notifier).logout();
      expect(container.read(activeQueuesControllerProvider).items, isEmpty);
      expect(container.read(queueHistoryControllerProvider).items, isEmpty);
    });

    test('QueueEntryDetailController stops polling when terminal/backgrounded and keeps valid data on transient error',
        () async {
      final repo = _FakeQueueRepository();
      repo.entryDetails['e-poll'] = _buildEntry(
        id: 'e-poll',
        status: QueueEntryStatus.waiting,
        tokenDisplay: 'A-012',
      );

      final container = ProviderContainer(
        overrides: [
          authRepositoryProvider.overrideWithValue(_QueueTestAuthRepo()),
          queueRepositoryProvider.overrideWithValue(repo),
          queuePollingIntervalProvider.overrideWithValue(
            const Duration(milliseconds: 30),
          ),
        ],
      );
      addTearDown(container.dispose);

      await container.read(authControllerProvider.notifier).restoreSession();
      final sub = container.listen(
        queueEntryDetailProvider('e-poll'),
        (prev, next) {},
        fireImmediately: true,
      );
      addTearDown(sub.close);

      final notifier = container.read(queueEntryDetailProvider('e-poll').notifier);
      await notifier.loadEntry();
      expect(notifier.isPollingActive, isTrue);

      // Transient error keeps valid entry visible and exposes warning
      repo.detailError = const ApiException(
        code: 'NETWORK_ERROR',
        message: 'Offline',
      );
      await notifier.refresh(isPoll: true);
      expect(container.read(queueEntryDetailProvider('e-poll')).entry?.id, 'e-poll');
      expect(container.read(queueEntryDetailProvider('e-poll')).refreshWarning, 'Offline');

      // Pause foreground stops timer
      notifier.setForegroundActive(false);
      expect(notifier.isPollingActive, isFalse);

      // Terminal status stops polling automatically
      repo.detailError = null;
      repo.entryDetails['e-poll'] = _buildEntry(
        id: 'e-poll',
        status: QueueEntryStatus.completed,
        tokenDisplay: 'A-012',
      );
      notifier.setForegroundActive(true);
      await notifier.refresh();
      expect(notifier.isPollingActive, isFalse);
    });
  });

  group('Phase 4 Queue Widget & Flow Tests', () {
    testWidgets('QueueInfoScreen displays closed intake reason and disables Join Queue',
        (tester) async {
      final repo = _FakeQueueRepository();
      repo.branchQueues['br-closed'] = const BranchQueueInfoDto(
        branch: PublicQueueBranchRefDto(
          id: 'br-closed',
          name: 'West Branch',
          businessName: 'Care Clinic',
          operatingModel: 'VISIT',
        ),
        configurationStatus: 'CONFIGURED',
        availability: 'STOPPING_INCOMING',
        session: PublicQueueSessionDto(
          status: 'stopping_incoming',
          acceptsIncoming: false,
        ),
        lanes: [],
        services: [],
      );

      await tester.pumpWidget(
        ProviderScope(
          overrides: [
            queueRepositoryProvider.overrideWithValue(repo),
          ],
          child: const MaterialApp(
            home: QueueInfoScreen(branchId: 'br-closed'),
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.text('Intake Stopped'), findsAtLeastNWidgets(1));
      final joinButton = tester.widget<ElevatedButton>(
        find.byType(ElevatedButton),
      );
      expect(joinButton.onPressed, isNull);
    });

    testWidgets('SelectServicesScreen VISIT multi-select submits cleanly without fake token',
        (tester) async {
      final repo = _FakeQueueRepository();
      final discoveryRepo = _QueueTestDiscoveryRepo(
        services: const [
          BranchServiceDto(
            id: 'svc-1',
            branchServiceId: 'bs-1',
            name: 'Consultation',
            price: 300,
            durationMinutes: 15,
            queueEnabled: true,
            appointmentEnabled: true,
          ),
          BranchServiceDto(
            id: 'svc-2',
            branchServiceId: 'bs-2',
            name: 'Blood Panel',
            price: 500,
            durationMinutes: 20,
            queueEnabled: true,
            appointmentEnabled: true,
          ),
          BranchServiceDto(
            id: 'svc-3',
            branchServiceId: 'bs-3',
            name: 'Surgery Consult',
            price: 900,
            durationMinutes: 40,
            queueEnabled: false,
            appointmentEnabled: true,
          ),
        ],
      );

      late ProviderContainer container;
      await tester.pumpWidget(
        ProviderScope(
          overrides: [
            authRepositoryProvider.overrideWithValue(_QueueTestAuthRepo()),
            discoveryRepositoryProvider.overrideWithValue(discoveryRepo),
            queueRepositoryProvider.overrideWithValue(repo),
          ],
          child: Consumer(
            builder: (context, ref, _) {
              container = ProviderScope.containerOf(context);
              return const MaterialApp(
                home: SelectServicesScreen(
                  branchId: 'br-1',
                  branchName: 'North Branch',
                  businessName: 'Sunrise Clinic',
                  isQueueFlow: true,
                ),
              );
            },
          ),
        ),
      );
      await container.read(authControllerProvider.notifier).restoreSession();
      await tester.pumpAndSettle();

      expect(find.text('Not available for queue'), findsOneWidget);

      await tester.tap(find.text('Consultation'));
      await tester.tap(find.text('Blood Panel'));
      await tester.pump();
      expect(find.text('Join Queue (2 Selected)'), findsOneWidget);

      await tester.tap(find.text('Join Queue (2 Selected)'));
      await tester.pumpAndSettle();

      expect(repo.lastSubmittedServiceIds, ['bs-1', 'bs-2']);
      expect(find.text('Queue Request Submitted'), findsOneWidget);
      expect(find.textContaining('Awaiting staff approval'), findsOneWidget);
    });

    testWidgets('SelectServicesScreen TASK mode allows only single service selection',
        (tester) async {
      final repo = _FakeQueueRepository();
      repo.branchQueues['br-task'] = const BranchQueueInfoDto(
        branch: PublicQueueBranchRefDto(
          id: 'br-task',
          name: 'Lab Desk',
          businessName: 'DiagCare',
          operatingModel: 'TASK',
        ),
        configurationStatus: 'CONFIGURED',
        availability: 'OPEN',
        session: PublicQueueSessionDto(status: 'open', acceptsIncoming: true),
        lanes: [],
        services: [],
      );
      final discoveryRepo = _QueueTestDiscoveryRepo(
        services: const [
          BranchServiceDto(
            id: 'svc-1',
            branchServiceId: 'bs-1',
            name: 'ECG',
            price: 300,
            durationMinutes: 15,
            queueEnabled: true,
            appointmentEnabled: false,
          ),
          BranchServiceDto(
            id: 'svc-2',
            branchServiceId: 'bs-2',
            name: 'X-Ray',
            price: 600,
            durationMinutes: 20,
            queueEnabled: true,
            appointmentEnabled: false,
          ),
        ],
      );

      late ProviderContainer container;
      await tester.pumpWidget(
        ProviderScope(
          overrides: [
            authRepositoryProvider.overrideWithValue(_QueueTestAuthRepo()),
            discoveryRepositoryProvider.overrideWithValue(discoveryRepo),
            queueRepositoryProvider.overrideWithValue(repo),
          ],
          child: Consumer(
            builder: (context, ref, _) {
              container = ProviderScope.containerOf(context);
              return const MaterialApp(
                home: SelectServicesScreen(
                  branchId: 'br-task',
                  branchName: 'Lab Desk',
                  businessName: 'DiagCare',
                  isQueueFlow: true,
                ),
              );
            },
          ),
        ),
      );
      await container.read(authControllerProvider.notifier).restoreSession();
      await tester.pumpAndSettle();

      await tester.tap(find.text('ECG'));
      await tester.tap(find.text('X-Ray'));
      await tester.pump();

      expect(find.text('Join Queue (1 Selected)'), findsOneWidget);
      await tester.tap(find.text('Join Queue (1 Selected)'));
      await tester.pumpAndSettle();
      expect(repo.lastSubmittedServiceIds, ['bs-2']);
    });

    testWidgets('ActiveQueuesScreen lists multiple active entries and handles empty state',
        (tester) async {
      final repo = _FakeQueueRepository();
      repo.activeEntries = [
        _buildEntry(
          id: 'act-pending',
          status: QueueEntryStatus.pendingApproval,
          businessName: 'Pending Dental',
        ),
        _buildEntry(
          id: 'act-waiting',
          status: QueueEntryStatus.waiting,
          businessName: 'Active Salon',
          tokenDisplay: 'S-004',
        ),
      ];

      late ProviderContainer container;
      await tester.pumpWidget(
        ProviderScope(
          overrides: [
            authRepositoryProvider.overrideWithValue(_QueueTestAuthRepo()),
            queueRepositoryProvider.overrideWithValue(repo),
          ],
          child: Consumer(
            builder: (context, ref, _) {
              container = ProviderScope.containerOf(context);
              return const MaterialApp(home: ActiveQueuesScreen());
            },
          ),
        ),
      );
      await container.read(authControllerProvider.notifier).restoreSession();
      await tester.pumpAndSettle();

      expect(find.text('Pending Dental'), findsOneWidget);
      expect(find.text('Pending Approval'), findsOneWidget);
      expect(find.text('Active Salon'), findsOneWidget);
      expect(find.text('S-004'), findsOneWidget);

      // Empty state check after clearing items
      repo.activeEntries = [];
      await container
          .read(activeQueuesControllerProvider.notifier)
          .loadActiveQueues(forceRefresh: true);
      await tester.pumpAndSettle();
      expect(find.text('No Active Queue Entries'), findsOneWidget);
      expect(find.text('Explore Businesses'), findsOneWidget);
    });

    testWidgets('QueueTrackerScreen hides cancel for IN_SERVICE and confirms cancellation when eligible',
        (tester) async {
      final repo = _FakeQueueRepository();
      repo.entryDetails['e-service'] = _buildEntry(
        id: 'e-service',
        status: QueueEntryStatus.inService,
        tokenDisplay: 'A-012',
      );
      repo.entryDetails['e-wait'] = _buildEntry(
        id: 'e-wait',
        status: QueueEntryStatus.waiting,
        tokenDisplay: 'A-012',
      );

      late ProviderContainer container;
      await tester.pumpWidget(
        ProviderScope(
          overrides: [
            authRepositoryProvider.overrideWithValue(_QueueTestAuthRepo()),
            queueRepositoryProvider.overrideWithValue(repo),
          ],
          child: Consumer(
            builder: (context, ref, _) {
              container = ProviderScope.containerOf(context);
              return const MaterialApp(
                home: QueueTrackerScreen(entryId: 'e-service'),
              );
            },
          ),
        ),
      );
      await container.read(authControllerProvider.notifier).restoreSession();
      await tester.pumpAndSettle();

      expect(find.text('In Service'), findsAtLeastNWidgets(1));
      expect(find.text(TextConstants.leaveQueueButton), findsNothing);

      // Switch to eligible entry and confirm cancel
      await tester.pumpWidget(
        ProviderScope(
          overrides: [
            authRepositoryProvider.overrideWithValue(_QueueTestAuthRepo()),
            queueRepositoryProvider.overrideWithValue(repo),
          ],
          child: Consumer(
            builder: (context, ref, _) {
              container = ProviderScope.containerOf(context);
              return const MaterialApp(
                home: QueueTrackerScreen(entryId: 'e-wait'),
              );
            },
          ),
        ),
      );
      await container.read(authControllerProvider.notifier).restoreSession();
      await tester.pumpAndSettle();

      await tester.ensureVisible(find.text(TextConstants.leaveQueueButton));
      await tester.tap(find.text(TextConstants.leaveQueueButton));
      await tester.pumpAndSettle();
      expect(find.text(TextConstants.cancelQueueTitle), findsOneWidget);

      await tester.tap(find.text(TextConstants.confirmCancelQueueButton));
      await tester.pumpAndSettle();
      expect(repo.cancelCalls, 1);
      expect(
        find.text(TextConstants.cancellationSuccessfulTitle),
        findsOneWidget,
      );
    });

    testWidgets('QueueHistoryScreen renders historical entries and opens terminal detail',
        (tester) async {
      final repo = _FakeQueueRepository();
      repo.historyPage1 = [
        _buildEntry(
          id: 'hist-1',
          status: QueueEntryStatus.declined,
          businessName: 'Apex Hospital',
          declineReason: 'Session full',
        ),
      ];
      repo.entryDetails['hist-1'] = repo.historyPage1.first;

      late ProviderContainer container;
      await tester.pumpWidget(
        ProviderScope(
          overrides: [
            authRepositoryProvider.overrideWithValue(_QueueTestAuthRepo()),
            queueRepositoryProvider.overrideWithValue(repo),
          ],
          child: Consumer(
            builder: (context, ref, _) {
              container = ProviderScope.containerOf(context);
              return const MaterialApp(home: QueueHistoryScreen());
            },
          ),
        ),
      );
      await container.read(authControllerProvider.notifier).restoreSession();
      await tester.pumpAndSettle();

      expect(find.text('Apex Hospital'), findsOneWidget);
      expect(find.text('Declined'), findsOneWidget);

      await tester.tap(find.text('Apex Hospital'));
      await tester.pumpAndSettle();

      expect(find.text('Decline reason: Session full'), findsOneWidget);
      expect(find.text(TextConstants.leaveQueueButton), findsNothing);
    });
  });
}
