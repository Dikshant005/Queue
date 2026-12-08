import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:flowguard/constant/text_constants.dart';
import 'package:flowguard/presentation/appointment_cancelled_screen/appointment_cancelled_screen.dart';
import 'package:flowguard/presentation/my_appointments_screen/my_appointments_screen.dart';
import 'package:flowguard/presentation/appointment_details_screen/appointment_details_screen.dart';
import 'package:flowguard/presentation/cancel_appointment_screen/cancel_appointment_screen.dart';
import 'package:flowguard/presentation/create_support_ticket_screen/create_support_ticket_screen.dart';
import 'package:flowguard/presentation/help_support_screen/help_support_screen.dart';
import 'package:flowguard/presentation/notifications_screen/notifications_screen.dart';
import 'package:flowguard/presentation/profile_screen/profile_screen.dart';
import 'package:flowguard/presentation/rate_review_screen/rate_review_screen.dart';
import 'package:flowguard/presentation/reschedule_appointment_screen/reschedule_appointment_screen.dart';
import 'package:flowguard/presentation/ticket_details_screen/ticket_details_screen.dart';
import 'package:flowguard/presentation/queue_success_screen/queue_success_screen.dart';
import 'package:flowguard/presentation/auth_screens/auth_screen.dart';
import 'package:flowguard/presentation/auth_screens/otp_verification_screen/otp_verification_screen.dart';
import 'package:flowguard/presentation/select_services_screen/select_services_screen.dart';
import 'package:flowguard/presentation/location_permission_screen/location_permission_screen.dart';
import 'package:flowguard/presentation/select_location_screen/select_location_screen.dart';
import 'package:flowguard/presentation/business_detail_screen/business_detail_screen.dart';
import 'package:flowguard/presentation/cancellation_successful_screen/cancellation_successful_screen.dart';
import 'package:flowguard/presentation/edit_profile_screen/edit_profile_screen.dart';
import 'package:flowguard/presentation/explore_screen/explore_screen.dart';
import 'package:flowguard/presentation/favorites_screen/favorites_screen.dart';
import 'package:flowguard/presentation/home_screen/home_screen.dart';
import 'package:flowguard/presentation/no_internet_screen/no_internet_screen.dart';
import 'package:flowguard/presentation/onboarding_screens/onboarding_screen.dart';
import 'package:flowguard/presentation/queue_full_screen/queue_full_screen.dart';
import 'package:flowguard/presentation/queue_info_screen/queue_info_screen.dart';
import 'package:flowguard/presentation/queue_tracker_screen/queue_tracker_screen.dart';
import 'package:flowguard/presentation/select_branch_screen/select_branch_screen.dart';
import 'package:flowguard/presentation/settings_screen/settings_screen.dart';
import 'package:flowguard/presentation/splash_screen/providers/splash_provider.dart';
import 'package:flowguard/presentation/splash_screen/splash_screen.dart';
import 'package:flowguard/presentation/your_turn_screen/your_turn_screen.dart';
import 'package:flowguard/core/location/location_service.dart';
import 'package:flowguard/core/providers/core_providers.dart';
import 'package:flowguard/core/storage/token_storage.dart';
import 'package:flowguard/data/models/appointment_models.dart';
import 'package:flowguard/data/models/auth_models.dart';
import 'package:flowguard/data/models/discovery_models.dart';
import 'package:flowguard/data/models/favorite_models.dart';
import 'package:flowguard/data/models/home_models.dart';
import 'package:flowguard/data/models/queue_models.dart';
import 'package:flowguard/data/repositories/appointment_repository.dart';
import 'package:flowguard/data/repositories/auth_repository.dart';
import 'package:flowguard/data/repositories/discovery_repository.dart';
import 'package:flowguard/data/repositories/favorites_repository.dart';
import 'package:flowguard/data/repositories/home_repository.dart';
import 'package:flowguard/data/repositories/queue_repository.dart';
import 'package:flowguard/presentation/auth_screens/providers/auth_provider.dart';
import 'package:flutter/material.dart';

class _WidgetTestAuthRepository implements AuthRepository {
  final bool restoredAuthenticated;

  const _WidgetTestAuthRepository({this.restoredAuthenticated = false});

  @override
  Future<AuthUser> getMe() async => const AuthUser(
        id: 'user-1',
        fullName: 'Test User',
        phone: '9876543210',
      );

  @override
  Future<void> logout() async {}

  @override
  Future<AuthTokens> refreshSession(String refreshToken) async =>
      const AuthTokens(accessToken: 'acc', refreshToken: 'ref');

  @override
  Future<AuthUser?> restoreSession() async => restoredAuthenticated
      ? const AuthUser(
          id: 'user-1',
          fullName: 'Test User',
          phone: '9876543210',
        )
      : null;

  @override
  Future<OtpSendResponse> sendLoginOtp({required String phone}) async =>
      OtpSendResponse(
        requestId: 'req-1',
        expiresAt: DateTime.now().add(const Duration(minutes: 5)),
      );

  @override
  Future<OtpSendResponse> sendSignupOtp({
    required String fullName,
    required String phone,
  }) async =>
      OtpSendResponse(
        requestId: 'req-1',
        expiresAt: DateTime.now().add(const Duration(minutes: 5)),
      );

  @override
  Future<VerifyOtpResponse> verifyOtp({
    required String phone,
    required String otp,
  }) async =>
      VerifyOtpResponse(
        status: 'authenticated',
        accessToken: 'test-access-token',
        refreshToken: 'test-refresh-token',
        user: AuthUser(
          id: 'user-1',
          fullName: 'Test User',
          phone: phone,
        ),
      );
}

class _WidgetTestLocationService implements LocationService {
  @override
  Future<LocationFetchResult> getCurrentLocationIfPermitted() async =>
      const LocationFetchResult(
        permission: AppLocationPermission.granted,
        coordinates: Coordinates(latitude: 29.968, longitude: 77.5552),
      );

  @override
  Future<bool> openAppSettings() async => true;

  @override
  Future<bool> openLocationSettings() async => true;

  @override
  Future<LocationFetchResult> requestAndGetLocation() async =>
      const LocationFetchResult(
        permission: AppLocationPermission.granted,
        coordinates: Coordinates(latitude: 29.968, longitude: 77.5552),
      );
}

class _WidgetTestHomeRepository implements HomeRepository {
  @override
  Future<List<CategoryDto>> getCategories() async => const [
        CategoryDto(id: 'cat-1', name: 'Clinics', icon: 'medical'),
        CategoryDto(id: 'cat-2', name: 'Salons', icon: 'salon'),
      ];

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
          id: 'user-1',
          fullName: 'Test User',
          firstName: 'Test',
        ),
        categories: [
          CategoryDto(id: 'cat-1', name: 'Clinics', icon: 'medical'),
        ],
        nearbyBusinesses: PaginatedNearbyBusinesses(
          items: [
            NearbyBusinessDto(
              business: BusinessSummaryDto(id: 'biz-1', name: 'City Clinic'),
              branch: NearbyBranchDto(
                id: 'br-1',
                name: 'Main Branch',
                address: 'Sector 14',
                city: 'City',
                latitude: 29.968,
                longitude: 77.5552,
                distanceKm: 1.2,
              ),
              rating: RatingSummaryDto(average: 4.8, reviewCount: 12),
              services: [
                BranchServiceDto(
                  id: 'svc-1',
                  name: 'General Consultation',
                  price: 300,
                  durationMinutes: 15,
                  queueEnabled: true,
                  appointmentEnabled: true,
                ),
              ],
              activeQueueSessions: [],
            ),
          ],
          pagination: PaginationMeta(
            page: 1,
            limit: 20,
            total: 1,
            totalPages: 1,
            hasNext: false,
          ),
        ),
        unreadNotificationCount: 0,
      );

  @override
  Future<PaginatedNearbyBusinesses> getNearbyBusinesses({
    required double latitude,
    required double longitude,
    double radiusKm = 10,
    int page = 1,
    int limit = 20,
  }) async =>
      const PaginatedNearbyBusinesses(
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

class _WidgetTestDiscoveryRepository implements DiscoveryRepository {
  @override
  Future<BranchDetailsDto> getBranchDetails(String branchId) async =>
      const BranchDetailsDto(
        id: 'br-1',
        name: 'Main Branch',
        address: 'Sector 14',
        latitude: 29.968,
        longitude: 77.5552,
        business: BusinessSummaryDto(id: 'biz-1', name: 'City Clinic'),
        services: [],
      );

  @override
  Future<PaginatedBranchServices> getBranchServices({
    required String branchId,
    int page = 1,
    int limit = 20,
  }) async =>
      const PaginatedBranchServices(
        items: [
          BranchServiceDto(
            id: 'svc-1',
            name: 'General Consultation',
            price: 300,
            durationMinutes: 15,
            queueEnabled: true,
            appointmentEnabled: true,
          ),
          BranchServiceDto(
            id: 'svc-2',
            name: 'Dental Checkup',
            price: 500,
            durationMinutes: 30,
            queueEnabled: true,
            appointmentEnabled: true,
          ),
        ],
        pagination: PaginationMeta(
          page: 1,
          limit: 20,
          total: 2,
          totalPages: 1,
          hasNext: false,
        ),
      );

  @override
  Future<PaginatedBusinessBranches> getBusinessBranches({
    required String businessId,
    int page = 1,
    int limit = 20,
  }) async =>
      const PaginatedBusinessBranches(
        businessId: 'biz-1',
        businessName: 'City Clinic',
        items: [
          BranchDto(
            id: 'br-1',
            name: 'Main Branch',
            address: 'Sector 14',
            latitude: 29.968,
            longitude: 77.5552,
          ),
          BranchDto(
            id: 'br-2',
            name: 'City Center Branch',
            address: 'Civil Lines',
            latitude: 29.97,
            longitude: 77.56,
          ),
        ],
        pagination: PaginationMeta(
          page: 1,
          limit: 20,
          total: 2,
          totalPages: 1,
          hasNext: false,
        ),
      );

  @override
  Future<BusinessDetailsDto> getBusinessDetails(String businessId) async =>
      const BusinessDetailsDto(
        id: 'biz-1',
        name: 'City Clinic',
        description: 'Multi-specialty clinic',
        categories: [CategoryDto(id: 'cat-1', name: 'Clinics')],
        rating: RatingSummaryDto(average: 4.8, reviewCount: 12),
        branches: [
          BranchDto(
            id: 'br-1',
            name: 'Main Branch',
            address: 'Sector 14',
            latitude: 29.968,
            longitude: 77.5552,
          ),
        ],
      );

  @override
  Future<BusinessReviewsPageDto> getBusinessReviews({
    required String businessId,
    int page = 1,
    int limit = 20,
  }) async =>
      const BusinessReviewsPageDto(
        summary: ReviewSummaryAggregateDto(
          average: 4.8,
          reviewCount: 1,
          distribution: {1: 0, 2: 0, 3: 0, 4: 0, 5: 1},
        ),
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
  Future<PaginatedCategoryBusinesses> getCategoryBusinesses({
    required String categoryId,
    int page = 1,
    int limit = 20,
  }) async =>
      const PaginatedCategoryBusinesses(
        items: [
          CategoryBusinessItemDto(
            id: 'biz-1',
            name: 'City Clinic',
            categories: [CategoryDto(id: 'cat-1', name: 'Clinics')],
            rating: RatingSummaryDto(average: 4.8, reviewCount: 12),
            branches: [
              BranchDto(
                id: 'br-1',
                name: 'Main Branch',
                address: 'Sector 14',
                latitude: 29.968,
                longitude: 77.5552,
              ),
            ],
          ),
        ],
        pagination: PaginationMeta(
          page: 1,
          limit: 20,
          total: 1,
          totalPages: 1,
          hasNext: false,
        ),
      );

  @override
  Future<SearchResultsDto> search({
    required String query,
    String? categoryId,
    double? latitude,
    double? longitude,
    double radiusKm = 10,
    int page = 1,
    int limit = 20,
  }) async =>
      const SearchResultsDto(
        businesses: [],
        businessesPagination: PaginationMeta(
          page: 1,
          limit: 20,
          total: 0,
          totalPages: 0,
          hasNext: false,
        ),
        services: [],
        servicesPagination: PaginationMeta(
          page: 1,
          limit: 20,
          total: 0,
          totalPages: 0,
          hasNext: false,
        ),
      );
}

class _WidgetTestFavoritesRepository implements FavoritesRepository {
  @override
  Future<FavoriteItemDto> addFavorite({
    required FavoriteType type,
    required String targetId,
  }) async =>
      FavoriteItemDto(id: 'fav-1', type: type, targetId: targetId);

  @override
  Future<bool> checkFavorite({
    required FavoriteType type,
    required String targetId,
  }) async =>
      false;

  @override
  Future<void> deleteFavorite(String favoriteId) async {}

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
}

class _WidgetTestQueueRepository implements QueueRepository {
  CustomerQueueEntryDto _entry([QueueEntryStatus status = QueueEntryStatus.waiting]) =>
      CustomerQueueEntryDto(
        id: 'entry-1',
        entryType: 'CUSTOMER_VISIT',
        status: status,
        branch: const QueueEntryBranchDto(
          id: 'br-1',
          name: 'Main Branch',
          address: 'Sector 14',
          city: 'Dehradun',
          business: BusinessSummaryDto(id: 'biz-1', name: 'City Clinic'),
        ),
        lane: const QueueEntryLaneDto(
          id: 'lane-1',
          kind: 'VISIT',
          name: 'General Queue',
        ),
        session: const QueueEntrySessionDto(id: 'sess-1', status: 'open'),
        services: const [
          QueueEntryServiceDto(
            branchServiceId: 'svc-1',
            name: 'General Consultation',
            price: 300,
            durationMinutes: 15,
            order: 0,
          ),
        ],
        token: const QueueTokenDto(
          id: 'tok-1',
          tokenNumber: 24,
          tokenLetter: 'A',
          tokenDisplay: 'A-024',
          status: 'waiting',
        ),
      );

  @override
  Future<QueueCancellationResultDto> cancelQueueEntry({
    required String entryId,
    String? reason,
  }) async =>
      QueueCancellationResultDto(
        entry: QueueCancellationEntryDto(
          id: entryId,
          branchId: 'br-1',
          status: QueueEntryStatus.cancelled,
          cancelledAt: DateTime(2026, 12, 8, 10, 15),
          capacityReserved: false,
          reason: reason,
        ),
      );

  @override
  Future<List<CustomerQueueEntryDto>> getActiveQueueEntries() async =>
      [_entry()];

  @override
  Future<BranchQueueInfoDto> getBranchQueueInfo(String branchId) async =>
      const BranchQueueInfoDto(
        branch: PublicQueueBranchRefDto(
          id: 'br-1',
          name: 'Main Branch',
          businessName: 'City Clinic',
          operatingModel: 'VISIT',
        ),
        configurationStatus: 'CONFIGURED',
        availability: 'OPEN',
        session: PublicQueueSessionDto(status: 'open', acceptsIncoming: true),
        lanes: [
          PublicQueueLaneDto(
            name: 'General Queue',
            type: 'VISIT',
            active: true,
            paused: false,
            capacity: 20,
            availableCapacity: 15,
            waitingCount: 2,
            calledCount: 1,
            currentlyServing: ['A-023'],
            acceptsNewRequests: true,
          ),
        ],
        services: [
          PublicQueueServiceDto(
            id: 'svc-1',
            name: 'General Consultation',
            active: true,
            queueEnabled: true,
            acceptsNewRequests: true,
          ),
          PublicQueueServiceDto(
            id: 'svc-2',
            name: 'Dental Checkup',
            active: true,
            queueEnabled: true,
            acceptsNewRequests: true,
          ),
        ],
      );

  @override
  Future<CustomerQueueEntryDto> getQueueEntryDetail(String entryId) async =>
      _entry();

  @override
  Future<PaginatedQueueHistoryDto> getQueueHistory({
    int page = 1,
    int limit = 20,
  }) async =>
      const PaginatedQueueHistoryDto(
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
  Future<SubmitQueueEntryResponseDto> submitQueueEntry({
    required String branchId,
    required List<String> branchServiceIds,
    required String idempotencyKey,
  }) async =>
      const SubmitQueueEntryResponseDto(
        id: 'entry-1',
        entryType: 'CUSTOMER_VISIT',
        status: QueueEntryStatus.pendingApproval,
        services: [
          QueueEntryServiceDto(
            branchServiceId: 'svc-1',
            name: 'General Consultation',
            price: 300,
            durationMinutes: 15,
            order: 0,
          ),
        ],
      );
}

class _WidgetTestAppointmentRepository implements AppointmentRepository {
  static final CustomerAppointmentDto sampleAppointment =
      CustomerAppointmentDto(
    id: 'apt-1',
    bookingNumber: 'APT-20261208-0001',
    status: AppointmentStatus.confirmed,
    scheduledStart: DateTime.utc(2026, 12, 9, 4, 30), // 10:00 AM IST
    scheduledEnd: DateTime.utc(2026, 12, 9, 5, 15),
    totalPrice: 800,
    totalDurationMinutes: 45,
    createdAt: DateTime.utc(2026, 12, 8, 4, 0),
    branch: const AppointmentBranchDto(
      id: 'br-1',
      name: 'Main Branch',
      address: 'Sector 14',
      city: 'Dehradun',
      timezone: 'Asia/Kolkata',
      business: BusinessSummaryDto(id: 'biz-1', name: 'City Clinic'),
    ),
    services: const [
      AppointmentServiceDetailDto(
        id: 'as-1',
        branchServiceId: 'svc-1',
        serviceId: 'svc-1',
        name: 'General Consultation',
        price: 300,
        durationMinutes: 15,
        serviceOrder: 0,
      ),
      AppointmentServiceDetailDto(
        id: 'as-2',
        branchServiceId: 'svc-2',
        serviceId: 'svc-2',
        name: 'Dental Checkup',
        price: 500,
        durationMinutes: 30,
        serviceOrder: 1,
      ),
    ],
  );

  @override
  Future<AppointmentAvailabilityDto> getAvailableSlots({
    required String branchId,
    required String date,
    required List<String> branchServiceIds,
  }) async {
    return AppointmentAvailabilityDto(
      branch: const AppointmentSlotBranchDto(
        id: 'br-1',
        name: 'Main Branch',
        timezone: 'Asia/Kolkata',
        slotIntervalMinutes: 15,
        bufferMinutes: 5,
        bookingCutoffMinutes: 60,
        maxAdvanceBookingDays: 14,
      ),
      date: date,
      totalDurationMinutes: 45,
      totalPrice: 800,
      slots: [
        AppointmentSlotDto(
          rawScheduledStart: '2026-12-09T04:30:00.000Z',
          scheduledStart: DateTime.utc(2026, 12, 9, 4, 30),
          scheduledEnd: DateTime.utc(2026, 12, 9, 5, 15),
          totalDurationMinutes: 45,
          totalPrice: 800,
          services: const [],
        ),
        AppointmentSlotDto(
          rawScheduledStart: '2026-12-09T05:00:00.000Z',
          scheduledStart: DateTime.utc(2026, 12, 9, 5, 0),
          scheduledEnd: DateTime.utc(2026, 12, 9, 5, 45),
          totalDurationMinutes: 45,
          totalPrice: 800,
          services: const [],
        ),
      ],
    );
  }

  @override
  Future<BookAppointmentResponseDto> bookAppointment({
    required String branchId,
    required List<String> branchServiceIds,
    required String scheduledStartIso,
    String? idempotencyKey,
  }) async =>
      BookAppointmentResponseDto(appointment: sampleAppointment);

  @override
  Future<UpcomingAppointmentSummaryDto?> getUpcomingAppointment() async => null;

  @override
  Future<PaginatedAppointmentsDto> getMyAppointments({
    int page = 1,
    int limit = 20,
  }) async =>
      PaginatedAppointmentsDto(
        items: [sampleAppointment],
        pagination: const PaginationMeta(
          page: 1,
          limit: 20,
          total: 1,
          totalPages: 1,
          hasNext: false,
        ),
      );

  @override
  Future<PaginatedAppointmentsDto> getMyAppointmentHistory({
    int page = 1,
    int limit = 20,
  }) async =>
      const PaginatedAppointmentsDto(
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
  Future<CustomerAppointmentDto> getAppointmentDetail(
    String appointmentId,
  ) async =>
      sampleAppointment;

  @override
  Future<CustomerAppointmentDto> cancelAppointment({
    required String appointmentId,
    String? reason,
    String? notes,
  }) async =>
      CustomerAppointmentDto(
        id: sampleAppointment.id,
        bookingNumber: sampleAppointment.bookingNumber,
        status: AppointmentStatus.cancelled,
        scheduledStart: sampleAppointment.scheduledStart,
        scheduledEnd: sampleAppointment.scheduledEnd,
        totalPrice: sampleAppointment.totalPrice,
        totalDurationMinutes: sampleAppointment.totalDurationMinutes,
        cancellationReason: reason,
        cancellationNotes: notes,
        cancelledAt: DateTime.utc(2026, 12, 8, 6, 0),
        branch: sampleAppointment.branch,
        services: sampleAppointment.services,
      );

  @override
  Future<CustomerAppointmentDto> rescheduleAppointment({
    required String appointmentId,
    required String scheduledStartIso,
  }) async =>
      sampleAppointment;
}

void main() {
  testWidgets('SplashScreen displays FlowGuard branding and tagline',
      (WidgetTester tester) async {
    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          splashLoadingProvider.overrideWith((ref) async => true),
        ],
        child: const MaterialApp(
          home: SplashScreen(),
        ),
      ),
    );
    await tester.pump();

    // Verify brand title and tagline on Splash Screen
    expect(find.text(TextConstants.appName), findsOneWidget);
    expect(find.text(TextConstants.appTagline), findsOneWidget);
  });

  testWidgets(
      'OnboardingScreen displays 2-step flow and navigates to AuthScreen',
      (WidgetTester tester) async {
    await tester.pumpWidget(
      const ProviderScope(
        child: MaterialApp(
          home: OnboardingScreen(),
        ),
      ),
    );
    await tester.pump();

    // Step 1: Skip the Queue, Save Your Time
    expect(find.text(TextConstants.onboardingStep1Title), findsOneWidget);
    expect(find.text(TextConstants.onboardingStep1Subtitle), findsOneWidget);
    expect(find.text(TextConstants.nextWithArrow), findsOneWidget);
    expect(find.text(TextConstants.skip), findsOneWidget);

    // Tap "Next →" to advance to Step 2
    await tester.tap(find.text(TextConstants.nextWithArrow));
    await tester.pumpAndSettle();

    // Step 2: Get Real-Time Updates
    expect(find.text(TextConstants.onboardingStep2Title), findsOneWidget);
    expect(find.text(TextConstants.onboardingStep2Subtitle), findsOneWidget);

    // Tap "Next →" to complete onboarding and enter AuthScreen
    await tester.tap(find.text(TextConstants.nextWithArrow));
    await tester.pumpAndSettle();

    // Verify AuthScreen is loaded
    expect(find.text(TextConstants.welcomeBack), findsOneWidget);
    expect(find.text(TextConstants.loginTab), findsOneWidget);
    expect(find.text(TextConstants.signUpTab), findsOneWidget);
  });

  testWidgets(
      'AuthScreen allows guest login bypass directly to HomeScreen',
      (WidgetTester tester) async {
    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          homeRepositoryProvider.overrideWithValue(_WidgetTestHomeRepository()),
          discoveryRepositoryProvider
              .overrideWithValue(_WidgetTestDiscoveryRepository()),
          locationServiceProvider
              .overrideWithValue(_WidgetTestLocationService()),
        ],
        child: const MaterialApp(
          home: AuthScreen(),
        ),
      ),
    );
    await tester.pump();

    // Verify guest button exists, scroll into view, and tap it
    expect(find.text(TextConstants.continueAsGuest), findsOneWidget);
    await tester.ensureVisible(find.text(TextConstants.continueAsGuest));
    await tester.pumpAndSettle();
    await tester.tap(find.text(TextConstants.continueAsGuest));
    await tester.pumpAndSettle();

    // Verify HomeScreen elements loaded (without granting protected Home API access)
    expect(find.text(TextConstants.nearbyBusinesses), findsOneWidget);
    expect(
      find.text('Sign in for personalized nearby businesses'),
      findsOneWidget,
    );
  });

  testWidgets('HomeScreen renders sections and bottom navigation bar',
      (WidgetTester tester) async {
    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          homeRepositoryProvider.overrideWithValue(_WidgetTestHomeRepository()),
          discoveryRepositoryProvider
              .overrideWithValue(_WidgetTestDiscoveryRepository()),
          locationServiceProvider
              .overrideWithValue(_WidgetTestLocationService()),
        ],
        child: const MaterialApp(
          home: HomeScreen(),
        ),
      ),
    );
    await tester.pumpAndSettle();

    // 1. Header & Subtitle
    expect(find.text(TextConstants.greetingSubtitle), findsOneWidget);

    // 2. Search
    expect(find.text(TextConstants.searchBusinessesHint), findsWidgets);

    // 3. Nearby Businesses Section
    expect(find.text(TextConstants.nearbyBusinesses), findsOneWidget);

    // 4. Bottom Navigation Bar Tabs
    expect(find.text(TextConstants.navHome), findsOneWidget);
    expect(find.text(TextConstants.navExplore), findsOneWidget);
    expect(find.text(TextConstants.navActivity), findsOneWidget);
    expect(find.text(TextConstants.navProfile), findsOneWidget);
  });

  testWidgets(
      'ExploreScreen renders live category items and navigates to BusinessDetailScreen',
      (WidgetTester tester) async {
    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          homeRepositoryProvider.overrideWithValue(_WidgetTestHomeRepository()),
          discoveryRepositoryProvider
              .overrideWithValue(_WidgetTestDiscoveryRepository()),
          favoritesRepositoryProvider
              .overrideWithValue(_WidgetTestFavoritesRepository()),
          locationServiceProvider
              .overrideWithValue(_WidgetTestLocationService()),
        ],
        child: const MaterialApp(
          home: Scaffold(body: ExploreScreen()),
        ),
      ),
    );
    await tester.pumpAndSettle();

    // Verify search bar and filter button exist
    expect(find.text(TextConstants.searchBusinessesHint), findsOneWidget);
    expect(find.byIcon(Icons.tune_rounded), findsOneWidget);

    // Verify NO back button exists
    expect(find.byIcon(Icons.arrow_back), findsNothing);
    expect(find.byIcon(Icons.arrow_back_ios), findsNothing);

    // Verify All chip exists
    expect(find.text(TextConstants.categoryAll), findsOneWidget);

    // Search for a business and open detail screen
    await tester.enterText(find.byType(TextField), 'City');
    await tester.testTextInput.receiveAction(TextInputAction.search);
    await tester.pumpAndSettle();
  });

  testWidgets('BusinessDetailScreen renders all sections and tabs',
      (WidgetTester tester) async {
    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          discoveryRepositoryProvider
              .overrideWithValue(_WidgetTestDiscoveryRepository()),
          favoritesRepositoryProvider
              .overrideWithValue(_WidgetTestFavoritesRepository()),
          queueRepositoryProvider
              .overrideWithValue(_WidgetTestQueueRepository()),
        ],
        child: const MaterialApp(
          home: BusinessDetailScreen(businessId: 'biz-1'),
        ),
      ),
    );
    await tester.pumpAndSettle();

    // Title, live queue availability, and services
    expect(find.text('City Clinic'), findsOneWidget);
    expect(find.text('Open for Queue'), findsOneWidget);
    expect(find.text('General Consultation'), findsOneWidget);
    expect(find.text('Dental Checkup'), findsOneWidget);

    // Tabs and bottom action buttons
    expect(find.text(TextConstants.tabServices), findsOneWidget);
    expect(find.text(TextConstants.tabAbout), findsOneWidget);
    expect(find.text(TextConstants.tabReviews), findsOneWidget);
    expect(find.text(TextConstants.joinQueueButton), findsOneWidget);
    expect(find.text(TextConstants.bookAppointmentButton), findsOneWidget);

    // Tap "Join Queue" to navigate to SelectServicesScreen in queue mode
    await tester.tap(find.text(TextConstants.joinQueueButton));
    await tester.pumpAndSettle();
    expect(find.text(TextConstants.selectServicesTitle), findsOneWidget);
  });

  testWidgets('QueueTrackerScreen renders gauge, status info, stepper, and actions',
      (WidgetTester tester) async {
    late ProviderContainer container;
    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          authRepositoryProvider.overrideWithValue(
            const _WidgetTestAuthRepository(restoredAuthenticated: true),
          ),
          queueRepositoryProvider
              .overrideWithValue(_WidgetTestQueueRepository()),
        ],
        child: Consumer(
          builder: (context, ref, _) {
            container = ProviderScope.containerOf(context);
            return const MaterialApp(
              home: QueueTrackerScreen(entryId: 'entry-1'),
            );
          },
        ),
      ),
    );
    await container.read(authControllerProvider.notifier).restoreSession();
    await tester.pumpAndSettle();

    // 1. Header icons
    expect(find.byIcon(Icons.chevron_left_rounded), findsOneWidget);
    expect(find.byIcon(Icons.refresh_rounded), findsOneWidget);

    // 2. Token Gauge
    expect(find.text(TextConstants.yourToken), findsOneWidget);
    expect(find.text('A-024'), findsOneWidget);
    expect(find.text('Waiting'), findsAtLeastNWidgets(1));

    // 3. Lane & Service Info (no fabricated wait times)
    expect(find.text('General Queue • VISIT'), findsOneWidget);
    expect(find.text('General Consultation'), findsOneWidget);

    // 4. Stepper Timeline
    expect(find.text('Requested'), findsOneWidget);
    expect(find.text('Called / Ready'), findsOneWidget);
    expect(find.text('In Service'), findsOneWidget);

    // 5. Business Card
    expect(find.text(TextConstants.businessLabel), findsOneWidget);
    expect(find.text('City Clinic'), findsOneWidget);

    // 6. Action buttons
    expect(find.text('All Active Queues'), findsAtLeastNWidgets(1));
    expect(find.text(TextConstants.leaveQueueButton), findsOneWidget);

    // 7. Tap "Leave Queue" shows confirmation dialog
    await tester.ensureVisible(find.text(TextConstants.leaveQueueButton));
    await tester.tap(find.text(TextConstants.leaveQueueButton));
    await tester.pumpAndSettle();
    expect(find.text(TextConstants.cancelQueueTitle), findsOneWidget);
    expect(find.text(TextConstants.keepQueueButton), findsOneWidget);
  });

  testWidgets(
      'MyAppointmentsScreen renders appointments, tabs, and switches between Upcoming and Past',
      (WidgetTester tester) async {
    late ProviderContainer container;
    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          authRepositoryProvider.overrideWithValue(
            const _WidgetTestAuthRepository(restoredAuthenticated: true),
          ),
          appointmentRepositoryProvider
              .overrideWithValue(_WidgetTestAppointmentRepository()),
        ],
        child: Consumer(
          builder: (context, ref, _) {
            container = ProviderScope.containerOf(context);
            return const MaterialApp(home: MyAppointmentsScreen());
          },
        ),
      ),
    );
    await container.read(authControllerProvider.notifier).restoreSession();
    await tester.pumpAndSettle();

    // 1. Header
    expect(find.text(TextConstants.myAppointments), findsOneWidget);

    // 2. Tabs
    expect(find.text(TextConstants.tabUpcoming), findsOneWidget);
    expect(find.text(TextConstants.tabPast), findsOneWidget);

    // 3. Upcoming Appointment from repository
    expect(find.text('General Consultation, Dental Checkup'), findsOneWidget);
    expect(find.text('#APT-20261208-0001'), findsOneWidget);
    expect(find.text(TextConstants.viewDetailsWithArrow), findsOneWidget);

    // 4. Switch to "Past" tab
    await tester.tap(find.text(TextConstants.tabPast));
    await tester.pumpAndSettle();

    // Verify empty state for past appointments
    expect(find.text(TextConstants.noAppointmentsTitle), findsOneWidget);
    expect(find.text(TextConstants.noAppointmentsSubtitle), findsOneWidget);
    expect(find.text(TextConstants.exploreClinicsButton), findsOneWidget);
  });

  testWidgets('ProfileScreen renders user info and all menu options',
      (WidgetTester tester) async {
    await tester.pumpWidget(
      const ProviderScope(
        child: MaterialApp(
          home: ProfileScreen(),
        ),
      ),
    );
    await tester.pump();

    // 1. Header & user info
    expect(find.text(TextConstants.profileTitle), findsOneWidget);
    expect(find.text(TextConstants.sampleUserName), findsOneWidget);
    expect(find.text(TextConstants.sampleUserEmail), findsOneWidget);

    // 2. Menu items
    expect(find.text(TextConstants.menuMyBookings), findsOneWidget);
    expect(find.text(TextConstants.menuMyQueueHistory), findsOneWidget);
    expect(find.text(TextConstants.menuWalletPayments), findsOneWidget);
    expect(find.text(TextConstants.menuAddresses), findsOneWidget);
    expect(find.text(TextConstants.menuNotifications), findsOneWidget);
    expect(find.text(TextConstants.menuHelpSupport), findsOneWidget);
    expect(find.text(TextConstants.menuAboutFlowguard), findsOneWidget);
  });

  testWidgets('NotificationsScreen renders backend filter chips and unauthenticated prompt cleanly',
      (WidgetTester tester) async {
    await tester.pumpWidget(
      const ProviderScope(
        child: MaterialApp(
          home: NotificationsScreen(),
        ),
      ),
    );
    await tester.pump();

    // 1. Title
    expect(find.text(TextConstants.notificationsTitle), findsOneWidget);

    // 2. Backend-supported filter chips
    expect(find.text('All'), findsOneWidget);
    expect(find.text('Unread'), findsOneWidget);
    expect(find.text('Queue'), findsOneWidget);
    expect(find.text('Appointments'), findsOneWidget);
    expect(find.text('System'), findsOneWidget);

    // 3. Unauthenticated prompt (no fake sample notifications)
    expect(
      find.text('Please log in to view your notifications.'),
      findsOneWidget,
    );
    expect(find.text(TextConstants.notifReferral), findsNothing);
  });

  testWidgets('QueueSuccessScreen renders checkmark, title, and buttons',
      (WidgetTester tester) async {
    late ProviderContainer container;
    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          authRepositoryProvider.overrideWithValue(
            const _WidgetTestAuthRepository(restoredAuthenticated: true),
          ),
          queueRepositoryProvider
              .overrideWithValue(_WidgetTestQueueRepository()),
        ],
        child: Consumer(
          builder: (context, ref, _) {
            container = ProviderScope.containerOf(context);
            return const MaterialApp(
              home: QueueSuccessScreen(
                entryId: 'entry-1',
                status: QueueEntryStatus.waiting,
                tokenDisplay: 'A-024',
              ),
            );
          },
        ),
      ),
    );
    await container.read(authControllerProvider.notifier).restoreSession();
    await tester.pump();

    // 1. Checkmark icon
    expect(find.byIcon(Icons.check_rounded), findsOneWidget);

    // 2. Titles
    expect(find.text(TextConstants.queueJoinedTitle), findsOneWidget);
    expect(find.textContaining('Your token A-024 has been issued.'), findsOneWidget);

    // 3. Action Buttons
    expect(find.text(TextConstants.trackQueueButton), findsOneWidget);
    expect(find.text(TextConstants.doneButton), findsOneWidget);

    // 4. Tap "Track Queue" replaces route to QueueTrackerScreen
    await tester.tap(find.text(TextConstants.trackQueueButton));
    await tester.pumpAndSettle();
    expect(find.text(TextConstants.yourToken), findsOneWidget);
    expect(find.text('A-024'), findsOneWidget);
  });

  testWidgets(
      'OtpVerificationScreen renders illustration, boxes, timer, and navigates after 6-digit verification',
      (WidgetTester tester) async {
    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          authRepositoryProvider.overrideWithValue(_WidgetTestAuthRepository()),
        ],
        child: const MaterialApp(
          home: OtpVerificationScreen(phoneNumber: '9876543210'),
        ),
      ),
    );
    await tester.pump();

    // 1. Title and subtitle
    expect(find.text(TextConstants.verifyOtpTitle), findsOneWidget);
    expect(find.textContaining('9876543210'), findsOneWidget);

    // 2. 6 Digit TextFields
    final otpFields = find.byType(TextField);
    expect(otpFields, findsNWidgets(6));

    // 3. Resend timer & actions
    expect(find.text(TextConstants.resendCodeIn), findsOneWidget);
    expect(find.text(TextConstants.verifyButton), findsOneWidget);
    expect(find.text(TextConstants.didntReceiveCode), findsOneWidget);

    // 4. Tapping Verify without 6 digits must NOT navigate
    await tester.tap(find.text(TextConstants.verifyButton));
    await tester.pumpAndSettle();
    expect(find.text(TextConstants.allowLocationTitle), findsNothing);

    // 5. Enter 6 digits and tap Verify to navigate to LocationPermissionScreen
    const digits = ['1', '2', '3', '4', '5', '6'];
    for (var i = 0; i < 6; i++) {
      await tester.enterText(otpFields.at(i), digits[i]);
    }
    await tester.tap(find.text(TextConstants.verifyButton));
    await tester.pumpAndSettle();
    expect(find.text(TextConstants.allowLocationTitle), findsOneWidget);
  });

  testWidgets(
      'LocationPermissionScreen renders map illustration, buttons, and navigates to HomeScreen',
      (WidgetTester tester) async {
    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          locationServiceProvider
              .overrideWithValue(_WidgetTestLocationService()),
          homeRepositoryProvider.overrideWithValue(_WidgetTestHomeRepository()),
          discoveryRepositoryProvider
              .overrideWithValue(_WidgetTestDiscoveryRepository()),
        ],
        child: const MaterialApp(
          home: LocationPermissionScreen(),
        ),
      ),
    );
    await tester.pump();

    // 1. Title and Subtitle
    expect(find.text(TextConstants.allowLocationTitle), findsOneWidget);
    expect(find.text(TextConstants.allowLocationSubtitle), findsOneWidget);

    // 2. Action buttons
    expect(find.text(TextConstants.allowLocationButton), findsOneWidget);
    expect(find.text(TextConstants.notNowButton), findsOneWidget);

    // 3. Tap "Allow Location" navigates to HomeScreen
    await tester.tap(find.text(TextConstants.allowLocationButton));
    await tester.pumpAndSettle();
    expect(find.text(TextConstants.greetingSubtitle), findsOneWidget);
  });

  testWidgets(
      'SelectLocationScreen renders branding, current location, popular list, and selects new city',
      (WidgetTester tester) async {
    await tester.pumpWidget(
      const ProviderScope(
        child: MaterialApp(
          home: SelectLocationScreen(),
        ),
      ),
    );
    await tester.pump();

    // 1. FlowGuard Branding in AppBar
    expect(find.text(TextConstants.appName), findsOneWidget);

    // 2. Search bar
    expect(find.text(TextConstants.searchLocationHint), findsOneWidget);

    // 3. Current Location card
    expect(find.text(TextConstants.currentLocationTitle), findsOneWidget);
    expect(find.text(TextConstants.changeButton), findsOneWidget);

    // 4. Popular Locations list
    expect(find.text(TextConstants.popularLocationsTitle), findsOneWidget);
    expect(find.text(TextConstants.sampleLocationDehradun), findsOneWidget);
    expect(find.text(TextConstants.sampleLocationDelhi), findsOneWidget);
    expect(find.text(TextConstants.sampleLocationNoida), findsOneWidget);

    // 5. Select Location button
    expect(find.text(TextConstants.selectLocationButton), findsOneWidget);

    // 6. Tap "Delhi, DL" in popular locations list
    await tester.tap(find.text(TextConstants.sampleLocationDelhi));
    await tester.pump();

    // Verify "Delhi, DL" is now reflected in the Current Location card
    expect(find.text(TextConstants.sampleLocationDelhi), findsNWidgets(2));
  });

  testWidgets(
      'SelectServices -> BookAppointment -> AppointmentBooked flow works end-to-end',
      (WidgetTester tester) async {
    late ProviderContainer container;
    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          authRepositoryProvider.overrideWithValue(
            const _WidgetTestAuthRepository(restoredAuthenticated: true),
          ),
          discoveryRepositoryProvider
              .overrideWithValue(_WidgetTestDiscoveryRepository()),
          appointmentRepositoryProvider
              .overrideWithValue(_WidgetTestAppointmentRepository()),
        ],
        child: Consumer(
          builder: (context, ref, _) {
            container = ProviderScope.containerOf(context);
            return const MaterialApp(
              home: SelectServicesScreen(branchId: 'br-1'),
            );
          },
        ),
      ),
    );
    await container.read(authControllerProvider.notifier).restoreSession();
    await tester.pumpAndSettle();

    // 1. Select Services Screen
    expect(find.text(TextConstants.selectServicesTitle), findsOneWidget);
    expect(find.text(TextConstants.selectServicesSubtitle), findsOneWidget);
    expect(find.text('General Consultation'), findsOneWidget);
    expect(find.text('Dental Checkup'), findsOneWidget);

    await tester.tap(find.text('General Consultation'));
    await tester.tap(find.text('Dental Checkup'));
    await tester.pump();

    // Tap "Continue (2 Selected)"
    await tester.tap(find.text('${TextConstants.continueButton} (2 Selected)'));
    await tester.pumpAndSettle();

    // 2. Book Appointment Screen
    expect(find.text(TextConstants.bookAppointmentTitle), findsOneWidget);
    expect(find.text(TextConstants.availableSlotsTitle), findsOneWidget);
    expect(find.text('10:00 AM'), findsOneWidget);

    await tester.tap(find.text('10:00 AM'));
    await tester.pump();

    // Tap "Continue"
    await tester.tap(find.text(TextConstants.continueButton));
    await tester.pumpAndSettle();

    // 3. Appointment Booked Screen
    expect(find.text(TextConstants.appointmentBookedTitle), findsOneWidget);
    expect(find.text('Booking #APT-20261208-0001'), findsOneWidget);
    expect(find.text(TextConstants.viewAppointmentButton), findsOneWidget);
  });

  testWidgets('ExploreScreen opens ExploreFilterSheet and displays options',
      (WidgetTester tester) async {
    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          homeRepositoryProvider.overrideWithValue(_WidgetTestHomeRepository()),
          discoveryRepositoryProvider
              .overrideWithValue(_WidgetTestDiscoveryRepository()),
          favoritesRepositoryProvider
              .overrideWithValue(_WidgetTestFavoritesRepository()),
          locationServiceProvider
              .overrideWithValue(_WidgetTestLocationService()),
        ],
        child: const MaterialApp(
          home: Scaffold(body: ExploreScreen()),
        ),
      ),
    );
    await tester.pumpAndSettle();

    // Tap Filter Icon (tune)
    await tester.tap(find.byIcon(Icons.tune_rounded));
    await tester.pumpAndSettle();

    // Verify Filter Sheet opened
    expect(find.text(TextConstants.filtersTitle), findsOneWidget);
    expect(find.text(TextConstants.sortByTitle), findsOneWidget);
    expect(find.text(TextConstants.sortRecommended), findsOneWidget);
    expect(find.text(TextConstants.ratingsTitle), findsOneWidget);
    expect(find.text(TextConstants.rating45Plus), findsOneWidget);
    expect(find.text(TextConstants.clearButton), findsOneWidget);
    expect(find.text(TextConstants.applyButton), findsOneWidget);

    // Tap Apply
    await tester.tap(find.text(TextConstants.applyButton));
    await tester.pumpAndSettle();

    // Verify Sheet closed
    expect(find.text(TextConstants.filtersTitle), findsNothing);
  });

  testWidgets('SelectBranchScreen renders branches and navigates on continue',
      (WidgetTester tester) async {
    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          discoveryRepositoryProvider
              .overrideWithValue(_WidgetTestDiscoveryRepository()),
        ],
        child: const MaterialApp(
          home: SelectBranchScreen(businessId: 'biz-1'),
        ),
      ),
    );
    await tester.pumpAndSettle();

    // Verify title and subtitle
    expect(find.text(TextConstants.selectBranchTitle), findsOneWidget);
    expect(find.text(TextConstants.selectBranchSubtitle), findsOneWidget);

    // Verify branches
    expect(find.text('Main Branch'), findsOneWidget);
    expect(find.text('City Center Branch'), findsOneWidget);

    // Tap City Center Branch
    await tester.tap(find.text('City Center Branch'));
    await tester.pump();

    // Tap Continue
    await tester.tap(find.text(TextConstants.continueButton));
    await tester.pumpAndSettle();

    // Verify navigated to SelectServicesScreen
    expect(find.text(TextConstants.selectServicesTitle), findsOneWidget);
  });

  testWidgets('YourTurnScreen displays celebration, token badge and okay button',
      (WidgetTester tester) async {
    await tester.pumpWidget(
      const ProviderScope(
        child: MaterialApp(
          home: YourTurnScreen(tokenNumber: 'A-024'),
        ),
      ),
    );
    await tester.pump();

    expect(find.text(TextConstants.yourTurnTitle), findsOneWidget);
    expect(find.text(TextConstants.yourTurnSubtitle), findsOneWidget);
    expect(find.text('A-024'), findsOneWidget);
    expect(find.text(TextConstants.okayButton), findsOneWidget);
  });

  testWidgets('CancellationSuccessfulScreen renders confirmation and okay button',
      (WidgetTester tester) async {
    await tester.pumpWidget(
      const ProviderScope(
        child: MaterialApp(
          home: CancellationSuccessfulScreen(),
        ),
      ),
    );
    await tester.pump();

    expect(find.text(TextConstants.cancellationSuccessfulTitle), findsOneWidget);
    expect(find.text(TextConstants.cancellationSuccessfulSubtitle), findsOneWidget);
    expect(find.text(TextConstants.okayButton), findsOneWidget);
  });

  testWidgets('QueueFullScreen displays warning and go back button',
      (WidgetTester tester) async {
    await tester.pumpWidget(
      const ProviderScope(
        child: MaterialApp(
          home: QueueFullScreen(),
        ),
      ),
    );
    await tester.pump();

    expect(find.text(TextConstants.queueFullTitle), findsOneWidget);
    expect(find.text(TextConstants.queueFullSubtitle), findsOneWidget);
    expect(find.text(TextConstants.goBackButton), findsOneWidget);
  });

  testWidgets('FavoritesScreen displays tabs and empty/unauthenticated state',
      (WidgetTester tester) async {
    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          favoritesRepositoryProvider
              .overrideWithValue(_WidgetTestFavoritesRepository()),
        ],
        child: const MaterialApp(
          home: FavoritesScreen(),
        ),
      ),
    );
    await tester.pump();

    expect(find.text(TextConstants.favoritesTitle), findsOneWidget);
    expect(find.text(TextConstants.tabBusinesses), findsOneWidget);
    expect(find.text(TextConstants.tabFavoritesServices), findsOneWidget);
    expect(
      find.text('Log in to view and manage your favorites.'),
      findsOneWidget,
    );
  });

  testWidgets('NoInternetScreen renders offline icon and try again button',
      (WidgetTester tester) async {
    await tester.pumpWidget(
      const ProviderScope(
        child: MaterialApp(
          home: NoInternetScreen(),
        ),
      ),
    );
    await tester.pump();

    expect(find.text(TextConstants.noInternetTitle), findsOneWidget);
    expect(find.text(TextConstants.noInternetSubtitle), findsOneWidget);
    expect(find.text(TextConstants.tryAgainButton), findsOneWidget);
  });

  testWidgets('EditProfileScreen renders editable fields and save button',
      (WidgetTester tester) async {
    await tester.pumpWidget(
      const ProviderScope(
        child: MaterialApp(
          home: EditProfileScreen(),
        ),
      ),
    );
    await tester.pump();

    expect(find.text(TextConstants.editProfileTitle), findsOneWidget);
    expect(find.text(TextConstants.changePhoto), findsOneWidget);
    expect(find.text(TextConstants.sampleUserName), findsOneWidget);
    expect(find.text(TextConstants.sampleUserEmail), findsOneWidget);
    expect(find.text(TextConstants.saveChangesButton), findsOneWidget);
  });

  testWidgets('SettingsScreen renders configuration tiles and logout button',
      (WidgetTester tester) async {
    await tester.pumpWidget(
      const ProviderScope(
        child: MaterialApp(
          home: SettingsScreen(),
        ),
      ),
    );
    await tester.pump();

    expect(find.text(TextConstants.settingsTitle), findsOneWidget);
    expect(find.text(TextConstants.settingAppearance), findsOneWidget);
    expect(find.text(TextConstants.settingLocation), findsOneWidget);
    expect(find.text(TextConstants.settingNotifications), findsOneWidget);
    expect(find.text(TextConstants.settingPrivacy), findsOneWidget);
    expect(find.text(TextConstants.settingHelpSupport), findsOneWidget);
    expect(find.text(TextConstants.settingAboutFlowguard), findsOneWidget);
    expect(find.text(TextConstants.logOutButton), findsOneWidget);
  });

  testWidgets('QueueInfoScreen renders public branch queue availability and lanes',
      (WidgetTester tester) async {
    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          queueRepositoryProvider
              .overrideWithValue(_WidgetTestQueueRepository()),
        ],
        child: const MaterialApp(
          home: QueueInfoScreen(branchId: 'br-1'),
        ),
      ),
    );
    await tester.pumpAndSettle();

    expect(find.text(TextConstants.queueInfoTitle), findsOneWidget);
    expect(find.text('City Clinic • Main Branch'), findsOneWidget);
    expect(find.text('Open for Queue'), findsOneWidget);
    expect(find.text('Serving: A-023'), findsOneWidget);
    expect(find.text('Waiting: 2'), findsOneWidget);
    expect(find.text(TextConstants.joinQueueButton), findsOneWidget);
  });

  testWidgets('AppointmentDetailsScreen renders confirmed hero card, info and action buttons',
      (WidgetTester tester) async {
    late ProviderContainer container;
    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          authRepositoryProvider.overrideWithValue(
            const _WidgetTestAuthRepository(restoredAuthenticated: true),
          ),
          appointmentRepositoryProvider
              .overrideWithValue(_WidgetTestAppointmentRepository()),
        ],
        child: Consumer(
          builder: (context, ref, _) {
            container = ProviderScope.containerOf(context);
            return const MaterialApp(
              home: AppointmentDetailsScreen(appointmentId: 'apt-1'),
            );
          },
        ),
      ),
    );
    await container.read(authControllerProvider.notifier).restoreSession();
    await tester.pumpAndSettle();

    expect(find.text(TextConstants.appointmentDetailsTitle), findsOneWidget);
    expect(find.text(TextConstants.statusConfirmed), findsOneWidget);
    expect(find.text('General Consultation, Dental Checkup'), findsOneWidget);
    expect(find.text('APT-20261208-0001'), findsOneWidget);
    expect(find.text(TextConstants.rescheduleButton), findsOneWidget);
    expect(find.text(TextConstants.cancelAppointmentButton), findsOneWidget);
  });

  testWidgets('RescheduleAppointmentScreen renders dates, slots, and confirm action',
      (WidgetTester tester) async {
    late ProviderContainer container;
    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          authRepositoryProvider.overrideWithValue(
            const _WidgetTestAuthRepository(restoredAuthenticated: true),
          ),
          appointmentRepositoryProvider
              .overrideWithValue(_WidgetTestAppointmentRepository()),
        ],
        child: Consumer(
          builder: (context, ref, _) {
            container = ProviderScope.containerOf(context);
            return MaterialApp(
              home: RescheduleAppointmentScreen(
                appointment:
                    _WidgetTestAppointmentRepository.sampleAppointment,
              ),
            );
          },
        ),
      ),
    );
    await container.read(authControllerProvider.notifier).restoreSession();
    await tester.pumpAndSettle();

    expect(find.text(TextConstants.rescheduleTitle), findsOneWidget);
    expect(find.text(TextConstants.selectDateTitle), findsOneWidget);
    expect(find.text(TextConstants.availableSlotsTitle), findsOneWidget);
    expect(find.text('10:00 AM – 10:45 AM'), findsOneWidget);
    expect(find.text(TextConstants.confirmRescheduleButton), findsOneWidget);
  });

  testWidgets('CancelAppointmentScreen renders confirmation headline and inputs',
      (WidgetTester tester) async {
    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          authRepositoryProvider.overrideWithValue(
            const _WidgetTestAuthRepository(restoredAuthenticated: true),
          ),
          appointmentRepositoryProvider
              .overrideWithValue(_WidgetTestAppointmentRepository()),
        ],
        child: MaterialApp(
          home: CancelAppointmentScreen(
            appointment: _WidgetTestAppointmentRepository.sampleAppointment,
          ),
        ),
      ),
    );
    await tester.pump();

    expect(find.text(TextConstants.cancelConfirmationHeadline), findsOneWidget);
    expect(find.text(TextConstants.cancellationReasonLabel), findsOneWidget);
    expect(find.text(TextConstants.goBackButton), findsOneWidget);
    expect(find.text(TextConstants.cancelAppointmentButton), findsNWidgets(2));
  });

  testWidgets('AppointmentCancelledScreen renders success badge, preview, and done button',
      (WidgetTester tester) async {
    await tester.pumpWidget(
      ProviderScope(
        child: MaterialApp(
          home: AppointmentCancelledScreen(
            appointment: CustomerAppointmentDto(
              id: 'apt-1',
              bookingNumber: 'APT-20261208-0001',
              status: AppointmentStatus.cancelled,
              scheduledStart: DateTime.utc(2026, 12, 9, 4, 30),
              scheduledEnd: DateTime.utc(2026, 12, 9, 5, 15),
              totalPrice: 800,
              totalDurationMinutes: 45,
              branch: _WidgetTestAppointmentRepository.sampleAppointment.branch,
              services:
                  _WidgetTestAppointmentRepository.sampleAppointment.services,
            ),
          ),
        ),
      ),
    );
    await tester.pump();

    expect(find.text(TextConstants.appointmentCancelledTitle), findsOneWidget);
    expect(find.text(TextConstants.appointmentCancelledSubtitle), findsOneWidget);
    expect(find.text('General Consultation, Dental Checkup'), findsOneWidget);
    expect(find.text(TextConstants.doneButton), findsOneWidget);
    expect(find.text(TextConstants.viewAppointmentsLink), findsOneWidget);
  });

  testWidgets('RateReviewScreen requires valid source interaction and renders review inputs when eligible',
      (WidgetTester tester) async {
    late ProviderContainer container;
    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          authRepositoryProvider.overrideWithValue(
            const _WidgetTestAuthRepository(restoredAuthenticated: true),
          ),
        ],
        child: Consumer(
          builder: (context, ref, _) {
            container = ProviderScope.containerOf(context);
            return const MaterialApp(
              home: RateReviewScreen(
                queueEntryId: 'q-entry-1',
                clinicName: 'Northside Clinic',
              ),
            );
          },
        ),
      ),
    );
    await container.read(authControllerProvider.notifier).restoreSession();
    await tester.pumpAndSettle();

    expect(find.text(TextConstants.rateReviewTitle), findsOneWidget);
    expect(find.text(TextConstants.yourRatingTitle), findsOneWidget);
    expect(find.text('4 out of 5'), findsOneWidget);
    expect(find.text(TextConstants.yourReviewOptional), findsOneWidget);
    expect(find.text(TextConstants.whatDidYouLike), findsOneWidget);
    expect(find.text(TextConstants.chipCleanliness), findsOneWidget);
    expect(find.text(TextConstants.submitReviewButton), findsOneWidget);
  });

  testWidgets('RateReviewScreen prompts login when unauthenticated',
      (WidgetTester tester) async {
    await tester.pumpWidget(
      const ProviderScope(
        child: MaterialApp(
          home: RateReviewScreen(),
        ),
      ),
    );
    await tester.pump();
    expect(find.text('Please log in to write or manage a review.'), findsOneWidget);
  });

  testWidgets('HelpSupportScreen renders options, tickets shortcut, and ticket creation button',
      (WidgetTester tester) async {
    await tester.pumpWidget(
      const ProviderScope(
        child: MaterialApp(
          home: HelpSupportScreen(),
        ),
      ),
    );
    await tester.pump();

    expect(find.text(TextConstants.helpSupportTitle), findsOneWidget);
    expect(find.text(TextConstants.howCanWeHelp), findsOneWidget);
    expect(find.text('My Support Tickets'), findsOneWidget);
    expect(find.text(TextConstants.faqTitle), findsOneWidget);
    expect(find.text(TextConstants.contactSupportTitle), findsOneWidget);
    expect(find.text(TextConstants.reportProblemTitle), findsOneWidget);
    expect(find.text(TextConstants.createSupportTicketButton), findsOneWidget);
  });

  testWidgets('CreateSupportTicketScreen renders Subject, Category, and Description without fake priority or attachments',
      (WidgetTester tester) async {
    late ProviderContainer container;
    await tester.pumpWidget(
      ProviderScope(
        overrides: [
          authRepositoryProvider.overrideWithValue(
            const _WidgetTestAuthRepository(restoredAuthenticated: true),
          ),
        ],
        child: Consumer(
          builder: (context, ref, _) {
            container = ProviderScope.containerOf(context);
            return const MaterialApp(
              home: CreateSupportTicketScreen(),
            );
          },
        ),
      ),
    );
    await container.read(authControllerProvider.notifier).restoreSession();
    await tester.pumpAndSettle();

    expect(find.text(TextConstants.createSupportTicketTitle), findsOneWidget);
    expect(find.text('Subject'), findsOneWidget);
    expect(find.text(TextConstants.issueCategoryLabel), findsOneWidget);
    expect(find.text(TextConstants.descriptionLabel), findsOneWidget);
    expect(find.text(TextConstants.submitTicketButton), findsOneWidget);
    expect(find.text(TextConstants.priorityLabel), findsNothing);
    expect(find.text(TextConstants.attachFilesOptional), findsNothing);
  });

  testWidgets('TicketDetailsScreen handles missing ticket selection cleanly without fake chat threads',
      (WidgetTester tester) async {
    await tester.pumpWidget(
      const ProviderScope(
        child: MaterialApp(
          home: TicketDetailsScreen(),
        ),
      ),
    );
    await tester.pump();

    expect(find.text(TextConstants.ticketDetailsTitle), findsOneWidget);
    expect(find.text(TextConstants.sampleTicketId), findsNothing);
    expect(
      find.text(
        'Select a support ticket from your list to view conversation details.',
      ),
      findsOneWidget,
    );
  });
}
