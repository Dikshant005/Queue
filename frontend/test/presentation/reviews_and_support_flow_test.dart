import 'dart:async';
import 'package:flowguard/constant/text_constants.dart';
import 'package:flowguard/core/network/api_exception.dart';
import 'package:flowguard/core/providers/core_providers.dart';
import 'package:flowguard/data/models/appointment_models.dart';
import 'package:flowguard/data/models/auth_models.dart';
import 'package:flowguard/data/models/discovery_models.dart';
import 'package:flowguard/data/models/favorite_models.dart';
import 'package:flowguard/data/models/home_models.dart';
import 'package:flowguard/data/models/queue_models.dart';
import 'package:flowguard/data/models/review_models.dart';
import 'package:flowguard/data/models/support_models.dart';
import 'package:flowguard/data/repositories/appointment_repository.dart';
import 'package:flowguard/data/repositories/auth_repository.dart';
import 'package:flowguard/data/repositories/discovery_repository.dart';
import 'package:flowguard/data/repositories/favorites_repository.dart';
import 'package:flowguard/data/repositories/home_repository.dart';
import 'package:flowguard/data/repositories/queue_repository.dart';
import 'package:flowguard/data/repositories/review_repository.dart';
import 'package:flowguard/data/repositories/support_repository.dart';
import 'package:flowguard/presentation/appointment_details_screen/appointment_details_screen.dart';
import 'package:flowguard/presentation/auth_screens/providers/auth_provider.dart';
import 'package:flowguard/presentation/business_detail_screen/business_detail_screen.dart';
import 'package:flowguard/presentation/business_detail_screen/providers/business_detail_provider.dart';
import 'package:flowguard/presentation/help_support_screen/providers/support_provider.dart';
import 'package:flowguard/presentation/profile_screen/profile_screen.dart';
import 'package:flowguard/presentation/queue_tracker_screen/queue_tracker_screen.dart';
import 'package:flowguard/presentation/rate_review_screen/providers/review_provider.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';

class _Phase8AuthRepo implements AuthRepository {
  final AuthUser user = const AuthUser(
    id: 'cust-1',
    fullName: 'Aarav Sharma',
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

class _FakeReviewRepo implements ReviewRepository {
  int createCalls = 0;
  int updateCalls = 0;
  int deleteCalls = 0;
  int reportCalls = 0;
  String? lastQueueEntryId;
  String? lastAppointmentId;
  String? lastServiceId;

  Future<CustomerReviewDto> Function()? onCreate;
  Future<CustomerReviewDto> Function()? onUpdate;
  Future<DeleteReviewResultDto> Function()? onDelete;
  Future<ReviewReportResultDto> Function()? onReport;
  List<CustomerReviewDto> myReviews = [];

  @override
  Future<CustomerReviewDto> createReview({
    String? queueEntryId,
    String? appointmentId,
    String? serviceId,
    required int rating,
    String? comment,
    List<String>? tags,
  }) async {
    createCalls++;
    lastQueueEntryId = queueEntryId;
    lastAppointmentId = appointmentId;
    lastServiceId = serviceId;
    if (onCreate != null) return onCreate!();
    return _reviewItem(
      id: 'rev-new',
      sourceType:
          queueEntryId != null ? ReviewSourceType.queueEntry : ReviewSourceType.appointment,
      queueEntryId: queueEntryId,
      appointmentId: appointmentId,
      rating: rating,
    );
  }

  @override
  Future<PaginatedCustomerReviewsDto> getMyReviews({
    int page = 1,
    int limit = 20,
    int? rating,
    String? businessId,
    String? branchId,
  }) async {
    final items = rating == null
        ? myReviews
        : myReviews.where((r) => r.rating == rating).toList();
    return PaginatedCustomerReviewsDto(
      items: items,
      pagination: PaginationMeta(
        page: page,
        limit: limit,
        total: items.length,
        totalPages: 1,
        hasNext: false,
      ),
    );
  }

  @override
  Future<CustomerReviewDto> getMyReviewDetail(String reviewId) async {
    return myReviews.firstWhere((r) => r.id == reviewId);
  }

  @override
  Future<CustomerReviewDto> updateReview({
    required String reviewId,
    int? rating,
    String? comment,
    bool clearComment = false,
    List<String>? tags,
  }) async {
    updateCalls++;
    if (onUpdate != null) return onUpdate!();
    return _reviewItem(id: reviewId, rating: rating ?? 5);
  }

  @override
  Future<DeleteReviewResultDto> deleteReview(String reviewId) async {
    deleteCalls++;
    if (onDelete != null) return onDelete!();
    return DeleteReviewResultDto(id: reviewId, deletedAt: DateTime.utc(2026, 12, 8));
  }

  @override
  Future<ReviewReportResultDto> reportReview({
    required String reviewId,
    required String reason,
    String? details,
  }) async {
    reportCalls++;
    if (onReport != null) return onReport!();
    return ReviewReportResultDto(
      reportId: 'rep-1',
      reviewId: reviewId,
      moderationStatus: ReviewModerationStatus.flagged,
    );
  }
}

class _FakeSupportRepo implements SupportRepository {
  int createCalls = 0;
  int replyCalls = 0;
  int closeCalls = 0;
  int reopenCalls = 0;
  final List<String> createIdempotencyKeys = [];
  SupportTicketDetailDto detail = _ticketDetail(
    id: 'tick-1',
    status: SupportTicketStatus.waitingForCustomer,
  );
  List<SupportTicketSummaryDto> tickets = [
    _ticketSummary(id: 'tick-1', status: SupportTicketStatus.waitingForCustomer),
  ];

  Future<SupportTicketDetailDto> Function()? onCreate;
  Future<AddSupportMessageResultDto> Function(String message)? onReply;
  Future<SupportTicketDetailDto> Function()? onClose;
  Future<SupportTicketDetailDto> Function()? onReopen;

  @override
  Future<SupportTicketDetailDto> createTicket({
    required String subject,
    required String description,
    required SupportCategory category,
    String? queueEntryId,
    String? appointmentId,
    String? reviewId,
    String? idempotencyKey,
  }) async {
    createCalls++;
    if (idempotencyKey != null) createIdempotencyKeys.add(idempotencyKey);
    if (onCreate != null) return onCreate!();
    return _ticketDetail(
      id: 'tick-created',
      status: SupportTicketStatus.open,
      subject: subject,
      category: category,
      related: queueEntryId != null
          ? SupportRelatedEntityDto(
              type: SupportRelatedEntityType.queueEntry,
              id: queueEntryId,
            )
          : (appointmentId != null
              ? SupportRelatedEntityDto(
                  type: SupportRelatedEntityType.appointment,
                  id: appointmentId,
                )
              : null),
    );
  }

  @override
  Future<PaginatedSupportTicketsDto> getMyTickets({
    int page = 1,
    int limit = 20,
    SupportTicketStatus? status,
    SupportCategory? category,
  }) async {
    final filtered = status == null
        ? tickets
        : tickets.where((t) => t.status == status).toList();
    return PaginatedSupportTicketsDto(
      items: filtered,
      pagination: PaginationMeta(
        page: page,
        limit: limit,
        total: filtered.length,
        totalPages: 1,
        hasNext: false,
      ),
    );
  }

  @override
  Future<SupportTicketDetailDto> getTicketDetail(String ticketId) async {
    return detail;
  }

  @override
  Future<AddSupportMessageResultDto> addMessage({
    required String ticketId,
    required String message,
    String? idempotencyKey,
  }) async {
    replyCalls++;
    if (onReply != null) return onReply!(message);
    final newMsg = SupportMessageDto(
      id: 'msg-$replyCalls',
      senderRole: 'CUSTOMER',
      message: message,
      createdAt: DateTime.utc(2026, 12, 8, 12, replyCalls),
    );
    return AddSupportMessageResultDto(
      message: newMsg,
      ticketStatus: SupportTicketStatus.inProgress,
    );
  }

  @override
  Future<SupportTicketDetailDto> closeTicket({
    required String ticketId,
    String? reason,
  }) async {
    closeCalls++;
    if (onClose != null) return onClose!();
    detail = _ticketDetail(id: ticketId, status: SupportTicketStatus.closed);
    return detail;
  }

  @override
  Future<SupportTicketDetailDto> reopenTicket({
    required String ticketId,
    String? reason,
  }) async {
    reopenCalls++;
    if (onReopen != null) return onReopen!();
    detail = _ticketDetail(id: ticketId, status: SupportTicketStatus.open);
    return detail;
  }
}

class _StubDiscoveryRepo implements DiscoveryRepository {
  int reviewPageLoads = 0;

  @override
  Future<BusinessDetailsDto> getBusinessDetails(String businessId) async =>
      BusinessDetailsDto(
        id: businessId,
        name: 'Northside Clinic',
        description: 'Clinic',
        categories: const [],
        rating: const RatingSummaryDto(average: 4.5, reviewCount: 1),
        branches: const [
          BranchDto(
            id: 'br-1',
            name: 'Main Branch',
            address: '100 Main Rd',
            city: 'Dehradun',
            latitude: 30.3,
            longitude: 78.0,
          ),
        ],
      );

  @override
  Future<PaginatedBranchServices> getBranchServices({
    required String branchId,
    int page = 1,
    int limit = 20,
  }) async =>
      const PaginatedBranchServices(
        items: [],
        pagination: PaginationMeta(
          page: 1,
          limit: 20,
          total: 0,
          totalPages: 0,
          hasNext: false,
        ),
      );

  @override
  Future<BusinessReviewsPageDto> getBusinessReviews({
    required String businessId,
    int page = 1,
    int limit = 20,
  }) async {
    reviewPageLoads++;
    return BusinessReviewsPageDto(
      summary: const ReviewSummaryAggregateDto(
        average: 4.5,
        reviewCount: 1,
        distribution: {5: 1},
      ),
      items: [
        PublicReviewDto(
          id: 'pub-rev-1',
          rating: 5,
          comment: 'Very helpful staff',
          tags: const ['Staff Behavior'],
          createdAt: DateTime.utc(2026, 12, 8, 9),
          customerName: 'Riya',
          branchId: 'br-1',
          branchName: 'Main Branch',
        ),
      ],
      pagination: const PaginationMeta(
        page: 1,
        limit: 20,
        total: 1,
        totalPages: 1,
        hasNext: false,
      ),
    );
  }

  @override
  Future<dynamic> noSuchMethod(Invocation invocation) =>
      super.noSuchMethod(invocation);
}

class _StubFavoritesRepo implements FavoritesRepository {
  @override
  Future<bool> checkFavorite({
    required FavoriteType type,
    required String targetId,
  }) async =>
      false;

  @override
  Future<PaginatedFavoritesDto> listFavorites({
    FavoriteType? type,
    int page = 1,
    int limit = 20,
  }) async =>
      const PaginatedFavoritesDto(
        items: [],
        pagination: PaginationMeta(
          page: 1,
          limit: 20,
          total: 0,
          totalPages: 0,
          hasNext: false,
        ),
      );

  @override
  Future<dynamic> noSuchMethod(Invocation invocation) =>
      super.noSuchMethod(invocation);
}

class _StubHomeRepo implements HomeRepository {
  @override
  Future<dynamic> noSuchMethod(Invocation invocation) =>
      super.noSuchMethod(invocation);
}

class _StubQueueRepo implements QueueRepository {
  @override
  Future<CustomerQueueEntryDto> getQueueEntryDetail(String entryId) async =>
      CustomerQueueEntryDto(
        id: entryId,
        entryType: 'CUSTOMER_VISIT',
        status: QueueEntryStatus.completed,
        branch: const QueueEntryBranchDto(
          id: 'br-1',
          name: 'Main Branch',
          address: '100 Main Rd',
          business: BusinessSummaryDto(id: 'biz-1', name: 'Northside Clinic'),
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
          tokenNumber: 1,
          tokenLetter: 'V',
          tokenDisplay: 'V-001',
          status: 'COMPLETED',
        ),
      );

  @override
  Future<BranchQueueInfoDto> getBranchQueueInfo(String branchId) async =>
      BranchQueueInfoDto(
        branch: PublicQueueBranchRefDto(
          id: branchId,
          name: 'Main Branch',
          businessName: 'Northside Clinic',
          operatingModel: 'VISIT',
        ),
        configurationStatus: 'CONFIGURED',
        availability: 'NO_ACTIVE_SESSION',
        lanes: const [],
        services: const [],
      );

  @override
  Future<dynamic> noSuchMethod(Invocation invocation) =>
      super.noSuchMethod(invocation);
}

class _StubAppointmentRepo implements AppointmentRepository {
  @override
  Future<CustomerAppointmentDto> getAppointmentDetail(
      String appointmentId) async =>
      CustomerAppointmentDto(
        id: appointmentId,
        bookingNumber: 'APT-999',
        status: AppointmentStatus.completed,
        scheduledStart: DateTime.utc(2026, 12, 8, 10),
        scheduledEnd: DateTime.utc(2026, 12, 8, 10, 30),
        totalPrice: 500,
        totalDurationMinutes: 30,
        branch: const AppointmentBranchDto(
          id: 'br-1',
          name: 'Main Branch',
          address: '100 Main Rd',
          timezone: 'Asia/Kolkata',
          business: BusinessSummaryDto(id: 'biz-1', name: 'Northside Clinic'),
        ),
        services: const [
          AppointmentServiceDetailDto(
            id: 'as-1',
            branchServiceId: 'bs-1',
            serviceId: 'svc-1',
            name: 'Dental Checkup',
            price: 500,
            durationMinutes: 30,
            serviceOrder: 0,
          ),
        ],
      );

  @override
  Future<dynamic> noSuchMethod(Invocation invocation) =>
      super.noSuchMethod(invocation);
}

CustomerReviewDto _reviewItem({
  required String id,
  ReviewSourceType sourceType = ReviewSourceType.queueEntry,
  String? queueEntryId = 'q-1',
  String? appointmentId,
  int rating = 5,
}) {
  return CustomerReviewDto(
    id: id,
    sourceType: sourceType,
    queueEntryId: queueEntryId,
    appointmentId: appointmentId,
    rating: rating,
    comment: 'Clean facility',
    tags: const ['Cleanliness'],
    moderationStatus: ReviewModerationStatus.published,
    business: const BusinessSummaryDto(id: 'biz-1', name: 'Northside Clinic'),
    branch: const ReviewBranchRefDto(id: 'br-1', name: 'Main Branch'),
    createdAt: DateTime.utc(2026, 12, 8, 10),
    updatedAt: DateTime.utc(2026, 12, 8, 10),
  );
}

SupportTicketSummaryDto _ticketSummary({
  required String id,
  SupportTicketStatus status = SupportTicketStatus.open,
  String subject = 'Queue wait issue',
  SupportCategory category = SupportCategory.queueIssue,
  SupportRelatedEntityDto? related,
}) {
  return SupportTicketSummaryDto(
    id: id,
    ticketNumber: 'SUP-20261208-001',
    subject: subject,
    category: category,
    description: 'Detailed issue description exceeding ten chars.',
    priority: SupportTicketPriority.high,
    status: status,
    relatedEntity: related,
    messageCount: 1,
    createdAt: DateTime.utc(2026, 12, 8, 10),
    updatedAt: DateTime.utc(2026, 12, 8, 10),
  );
}

SupportTicketDetailDto _ticketDetail({
  required String id,
  required SupportTicketStatus status,
  String subject = 'Queue wait issue',
  SupportCategory category = SupportCategory.queueIssue,
  SupportRelatedEntityDto? related,
}) {
  return SupportTicketDetailDto(
    ticket: _ticketSummary(
      id: id,
      status: status,
      subject: subject,
      category: category,
      related: related,
    ),
    messages: [
      SupportMessageDto(
        id: 'm-1',
        senderRole: 'CUSTOMER',
        message: 'Detailed issue description exceeding ten chars.',
        createdAt: DateTime.utc(2026, 12, 8, 10),
      ),
    ],
    events: const [],
  );
}

void main() {
  group('Reviews & Support Provider Unit Tests', () {
    test('MyReviewsController loads, filters, deletes, refreshes aggregates, and clears on logout',
        () async {
      final reviewRepo = _FakeReviewRepo()
        ..myReviews = [
          _reviewItem(id: 'rev-1', rating: 5),
          _reviewItem(id: 'rev-2', rating: 3),
        ];

      final container = ProviderContainer(
        overrides: [
          authRepositoryProvider.overrideWithValue(_Phase8AuthRepo()),
          reviewRepositoryProvider.overrideWithValue(reviewRepo),
          discoveryRepositoryProvider.overrideWithValue(_StubDiscoveryRepo()),
          homeRepositoryProvider.overrideWithValue(_StubHomeRepo()),
        ],
      );
      addTearDown(container.dispose);

      await container.read(authControllerProvider.notifier).restoreSession();
      await container.read(myReviewsControllerProvider.notifier).load();

      expect(container.read(myReviewsControllerProvider).items, hasLength(2));

      await container
          .read(myReviewsControllerProvider.notifier)
          .selectRatingFilter(5);
      expect(container.read(myReviewsControllerProvider).items, hasLength(1));

      final deleted = await container
          .read(myReviewsControllerProvider.notifier)
          .deleteReview(container.read(myReviewsControllerProvider).items.single);
      expect(deleted, isTrue);
      expect(container.read(myReviewsControllerProvider).items, isEmpty);

      await container.read(authControllerProvider.notifier).logout();
      expect(container.read(myReviewsControllerProvider).hasLoadedOnce, isFalse);
      expect(container.read(myReviewsControllerProvider).items, isEmpty);
    });

    test('Support duplicate submission guard, idempotency replay, and logout cleanup',
        () async {
      final supportRepo = _FakeSupportRepo();
      final completer = Completer<SupportTicketDetailDto>();
      supportRepo.onCreate = () => completer.future;

      var uuidSeq = 0;
      final container = ProviderContainer(
        overrides: [
          authRepositoryProvider.overrideWithValue(_Phase8AuthRepo()),
          supportRepositoryProvider.overrideWithValue(supportRepo),
          supportUuidGeneratorProvider.overrideWithValue(() => 'uuid-${++uuidSeq}'),
        ],
      );
      addTearDown(container.dispose);

      await container.read(authControllerProvider.notifier).restoreSession();

      final ctrl =
          container.read(createSupportTicketControllerProvider.notifier);
      final f1 = ctrl.submit(
        subject: 'Double tap test',
        description: 'Testing duplicate submit protection cleanly.',
        category: SupportCategory.generalInquiry,
      );
      final f2 = ctrl.submit(
        subject: 'Double tap test',
        description: 'Testing duplicate submit protection cleanly.',
        category: SupportCategory.generalInquiry,
      );

      expect(supportRepo.createCalls, 1);
      completer.complete(
        _ticketDetail(id: 'tick-1', status: SupportTicketStatus.open),
      );
      final results = await Future.wait([f1, f2]);
      expect(results[0], isNotNull);
      expect(results[1], isNull);

      await container.read(supportTicketsControllerProvider.notifier).load();
      expect(container.read(supportTicketsControllerProvider).items, hasLength(1));

      await container.read(authControllerProvider.notifier).logout();
      expect(
        container.read(supportTicketsControllerProvider).hasLoadedOnce,
        isFalse,
      );
      expect(container.read(supportTicketsControllerProvider).items, isEmpty);
    });
  });

  group('Reviews & Support UI & Navigation Flows', () {
    testWidgets(
        'Completed QueueTrackerScreen -> RateReviewScreen submits review with queueEntryId',
        (tester) async {
      final reviewRepo = _FakeReviewRepo();

      late ProviderContainer container;
      await tester.pumpWidget(
        ProviderScope(
          overrides: [
            authRepositoryProvider.overrideWithValue(_Phase8AuthRepo()),
            queueRepositoryProvider.overrideWithValue(_StubQueueRepo()),
            reviewRepositoryProvider.overrideWithValue(reviewRepo),
            discoveryRepositoryProvider.overrideWithValue(_StubDiscoveryRepo()),
            homeRepositoryProvider.overrideWithValue(_StubHomeRepo()),
          ],
          child: Consumer(
            builder: (context, ref, _) {
              container = ProviderScope.containerOf(context);
              return const MaterialApp(
                home: QueueTrackerScreen(entryId: 'queue-completed-1'),
              );
            },
          ),
        ),
      );

      await container.read(authControllerProvider.notifier).restoreSession();
      await tester.pumpAndSettle();

      await tester.ensureVisible(
        find.byKey(const ValueKey('queue-write-review-btn')),
      );
      await tester.tap(find.byKey(const ValueKey('queue-write-review-btn')));
      await tester.pumpAndSettle();

      await tester.ensureVisible(find.text(TextConstants.submitReviewButton));
      await tester.tap(find.text(TextConstants.submitReviewButton));
      await tester.pumpAndSettle();

      expect(reviewRepo.createCalls, 1);
      expect(reviewRepo.lastQueueEntryId, 'queue-completed-1');
      expect(reviewRepo.lastAppointmentId, isNull);
    });

    testWidgets(
        'Completed AppointmentDetailsScreen -> RateReviewScreen submits review with appointmentId',
        (tester) async {
      final reviewRepo = _FakeReviewRepo();

      late ProviderContainer container;
      await tester.pumpWidget(
        ProviderScope(
          overrides: [
            authRepositoryProvider.overrideWithValue(_Phase8AuthRepo()),
            appointmentRepositoryProvider.overrideWithValue(_StubAppointmentRepo()),
            reviewRepositoryProvider.overrideWithValue(reviewRepo),
            discoveryRepositoryProvider.overrideWithValue(_StubDiscoveryRepo()),
            homeRepositoryProvider.overrideWithValue(_StubHomeRepo()),
          ],
          child: Consumer(
            builder: (context, ref, _) {
              container = ProviderScope.containerOf(context);
              return const MaterialApp(
                home: AppointmentDetailsScreen(appointmentId: 'appt-completed-1'),
              );
            },
          ),
        ),
      );

      await container.read(authControllerProvider.notifier).restoreSession();
      await tester.pumpAndSettle();

      await tester.ensureVisible(
        find.byKey(const ValueKey('appt-write-review-btn')),
      );
      await tester.tap(find.byKey(const ValueKey('appt-write-review-btn')));
      await tester.pumpAndSettle();

      await tester.ensureVisible(find.text(TextConstants.submitReviewButton));
      await tester.tap(find.text(TextConstants.submitReviewButton));
      await tester.pumpAndSettle();

      expect(reviewRepo.createCalls, 1);
      expect(reviewRepo.lastAppointmentId, 'appt-completed-1');
      expect(reviewRepo.lastServiceId, 'svc-1');
      expect(reviewRepo.lastQueueEntryId, isNull);
    });

    testWidgets(
        'BusinessDetailScreen Reviews tab omits generic Write a Review and reports review cleanly',
        (tester) async {
      final discoveryRepo = _StubDiscoveryRepo();
      final reviewRepo = _FakeReviewRepo();

      late ProviderContainer container;
      await tester.pumpWidget(
        ProviderScope(
          overrides: [
            authRepositoryProvider.overrideWithValue(_Phase8AuthRepo()),
            discoveryRepositoryProvider.overrideWithValue(discoveryRepo),
            favoritesRepositoryProvider.overrideWithValue(_StubFavoritesRepo()),
            queueRepositoryProvider.overrideWithValue(_StubQueueRepo()),
            reviewRepositoryProvider.overrideWithValue(reviewRepo),
            homeRepositoryProvider.overrideWithValue(_StubHomeRepo()),
          ],
          child: Consumer(
            builder: (context, ref, _) {
              container = ProviderScope.containerOf(context);
              return const MaterialApp(
                home: BusinessDetailScreen(businessId: 'biz-1'),
              );
            },
          ),
        ),
      );

      await container.read(authControllerProvider.notifier).restoreSession();
      await tester.pumpAndSettle();

      container
          .read(businessDetailTabProvider('biz-1').notifier)
          .selectTab(BusinessDetailTab.reviews);
      await tester.pumpAndSettle();

      expect(find.text('Write a Review'), findsNothing);
      expect(find.text('Very helpful staff'), findsOneWidget);

      await tester.ensureVisible(
        find.byKey(const ValueKey('report-review-pub-rev-1')),
      );
      await tester.tap(find.byKey(const ValueKey('report-review-pub-rev-1')));
      await tester.pumpAndSettle();

      await tester.enterText(
        find.byType(TextField).first,
        'Contains spam link',
      );
      await tester.tap(
        find.descendant(
          of: find.byType(AlertDialog),
          matching: find.text('Report'),
        ),
      );
      await tester.pumpAndSettle();

      expect(reviewRepo.reportCalls, 1);
      expect(discoveryRepo.reviewPageLoads, greaterThanOrEqualTo(2));
    });

    testWidgets(
        'Profile -> Help & Support -> Tickets -> TicketDetailsScreen replies, closes, and handles reopen rejection',
        (tester) async {
      final supportRepo = _FakeSupportRepo();
      supportRepo.onReopen = () async {
        throw const ApiException(
          statusCode: 409,
          code: 'REOPEN_WINDOW_EXPIRED',
          message: 'The reopen window for this closed ticket has expired.',
        );
      };

      late ProviderContainer container;
      await tester.pumpWidget(
        ProviderScope(
          overrides: [
            authRepositoryProvider.overrideWithValue(_Phase8AuthRepo()),
            supportRepositoryProvider.overrideWithValue(supportRepo),
          ],
          child: Consumer(
            builder: (context, ref, _) {
              container = ProviderScope.containerOf(context);
              return const MaterialApp(home: ProfileScreen());
            },
          ),
        ),
      );

      await container.read(authControllerProvider.notifier).restoreSession();
      await tester.pumpAndSettle();

      // Open Help & Support from Profile.
      await tester.scrollUntilVisible(
        find.text(TextConstants.menuHelpSupport),
        200,
      );
      await tester.tap(find.text(TextConstants.menuHelpSupport));
      await tester.pumpAndSettle();

      // Open My Support Tickets.
      await tester.tap(find.text('My Support Tickets'));
      await tester.pumpAndSettle();
      expect(find.text('Queue wait issue'), findsOneWidget);

      // Open TicketDetailsScreen.
      await tester.tap(find.text('Queue wait issue'));
      await tester.pumpAndSettle();
      expect(find.text('#SUP-20261208-001'), findsOneWidget);

      // Send customer reply.
      await tester.enterText(
        find.byKey(const ValueKey('ticket-reply-input')),
        'Any update please?',
      );
      await tester.tap(find.byKey(const ValueKey('ticket-send-btn')));
      await tester.pumpAndSettle();
      expect(supportRepo.replyCalls, 1);
      expect(find.text('Any update please?'), findsOneWidget);

      // Close ticket -> composer disappears and Reopen appears.
      await tester.tap(find.byKey(const ValueKey('ticket-close-btn')));
      await tester.pumpAndSettle();
      await tester.tap(find.widgetWithText(TextButton, 'Close').last);
      await tester.pumpAndSettle();
      expect(supportRepo.closeCalls, 1);
      expect(find.byKey(const ValueKey('ticket-reply-input')), findsNothing);
      expect(find.byKey(const ValueKey('ticket-reopen-btn')), findsOneWidget);

      // Attempt Reopen -> surfaces backend REOPEN_WINDOW_EXPIRED cleanly.
      await tester.tap(find.byKey(const ValueKey('ticket-reopen-btn')));
      await tester.pumpAndSettle();
      await tester.tap(find.widgetWithText(TextButton, 'Reopen').last);
      await tester.pumpAndSettle();
      expect(
        find.text('The reopen window for this closed ticket has expired.'),
        findsOneWidget,
      );
    });
  });
}
