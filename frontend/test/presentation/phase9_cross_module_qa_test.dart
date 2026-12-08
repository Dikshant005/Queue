import 'dart:async';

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
import 'package:flowguard/presentation/activity_screen/providers/activity_provider.dart';
import 'package:flowguard/presentation/auth_screens/providers/auth_provider.dart';
import 'package:flowguard/presentation/book_appointment_screen/providers/appointment_provider.dart';
import 'package:flowguard/presentation/explore_screen/providers/explore_provider.dart';
import 'package:flowguard/presentation/favorites_screen/providers/favorites_provider.dart';
import 'package:flowguard/presentation/home_screen/providers/home_nav_provider.dart';
import 'package:flowguard/presentation/home_screen/providers/home_provider.dart';
import 'package:flowguard/presentation/queue_tracker_screen/providers/queue_provider.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';

class _QaAuthRepository implements AuthRepository {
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
  Future<AuthTokens> refreshSession(String refreshToken) =>
      throw UnimplementedError();

  @override
  Future<AuthUser?> restoreSession() async => user;

  @override
  Future<OtpSendResponse> sendLoginOtp({required String phone}) =>
      throw UnimplementedError();

  @override
  Future<OtpSendResponse> sendSignupOtp({
    required String fullName,
    required String phone,
  }) =>
      throw UnimplementedError();

  @override
  Future<VerifyOtpResponse> verifyOtp({
    required String phone,
    required String otp,
  }) =>
      throw UnimplementedError();
}

class _QaLocationService implements LocationService {
  @override
  Future<LocationFetchResult> getCurrentLocationIfPermitted() async =>
      const LocationFetchResult(
        permission: AppLocationPermission.granted,
        coordinates: Coordinates(latitude: 29.96, longitude: 77.54),
      );

  @override
  Future<bool> openAppSettings() async => true;

  @override
  Future<bool> openLocationSettings() async => true;

  @override
  Future<LocationFetchResult> requestAndGetLocation() =>
      getCurrentLocationIfPermitted();
}

class _QaHomeRepository implements HomeRepository {
  Completer<HomeDashboardDto>? pendingGetHome;
  int getHomeCalls = 0;
  int getNearbyCalls = 0;

  HomeDashboardDto sampleDashboard() => const HomeDashboardDto(
        customer: HomeCustomerDto(
          id: 'user-1',
          fullName: 'Aarav Sharma',
          firstName: 'Aarav',
        ),
        categories: [
          CategoryDto(id: 'cat-1', name: 'Clinics'),
        ],
        nearbyBusinesses: PaginatedNearbyBusinesses(
          items: [
            NearbyBusinessDto(
              business: BusinessSummaryDto(id: 'biz-1', name: 'Sunrise Clinic'),
              branch: NearbyBranchDto(
                id: 'br-1',
                name: 'Main',
                address: '101 Health Rd',
                latitude: 29.96,
                longitude: 77.54,
                distanceKm: 1.2,
              ),
              rating: RatingSummaryDto(average: 4.8, reviewCount: 12),
              services: [],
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
        activeQueue: null,
        upcomingAppointment: null,
        unreadNotificationCount: 2,
      );

  @override
  Future<List<CategoryDto>> getCategories() async => const [
        CategoryDto(id: 'cat-1', name: 'Clinics'),
      ];

  @override
  Future<HomeDashboardDto> getHome({
    double? latitude,
    double? longitude,
    double radiusKm = 10,
    int page = 1,
    int limit = 20,
  }) {
    getHomeCalls++;
    if (pendingGetHome != null) {
      return pendingGetHome!.future;
    }
    return Future.value(sampleDashboard());
  }

  @override
  Future<PaginatedNearbyBusinesses> getNearbyBusinesses({
    required double latitude,
    required double longitude,
    double radiusKm = 10,
    int page = 1,
    int limit = 20,
  }) async {
    getNearbyCalls++;
    return sampleDashboard().nearbyBusinesses;
  }
}

class _QaDiscoveryRepository implements DiscoveryRepository {
  int searchCalls = 0;

  @override
  Future<BranchDetailsDto> getBranchDetails(String branchId) =>
      throw UnimplementedError();

  @override
  Future<PaginatedBranchServices> getBranchServices({
    required String branchId,
    int page = 1,
    int limit = 20,
  }) =>
      throw UnimplementedError();

  @override
  Future<PaginatedBusinessBranches> getBusinessBranches({
    required String businessId,
    int page = 1,
    int limit = 20,
  }) =>
      throw UnimplementedError();

  @override
  Future<BusinessDetailsDto> getBusinessDetails(String businessId) =>
      throw UnimplementedError();

  @override
  Future<BusinessReviewsPageDto> getBusinessReviews({
    required String businessId,
    int page = 1,
    int limit = 20,
  }) =>
      throw UnimplementedError();

  @override
  Future<PaginatedCategoryBusinesses> getCategoryBusinesses({
    required String categoryId,
    int page = 1,
    int limit = 20,
  }) =>
      throw UnimplementedError();

  @override
  Future<SearchResultsDto> search({
    required String query,
    String? categoryId,
    double? latitude,
    double? longitude,
    double radiusKm = 10,
    int page = 1,
    int limit = 20,
  }) async {
    searchCalls++;
    return const SearchResultsDto(
      businesses: [
        SearchBusinessItemDto(
          id: 'biz-public',
          name: 'Public Search Clinic',
          categories: [],
        ),
      ],
      businessesPagination: PaginationMeta(
        page: 1,
        limit: 20,
        total: 1,
        totalPages: 1,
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
}

class _QaFavoritesRepository implements FavoritesRepository {
  Completer<PaginatedFavoritesDto>? pendingList;
  Completer<FavoriteItemDto>? pendingAdd;
  int listCalls = 0;
  int addCalls = 0;
  String? lastDeletedFavoriteId;

  @override
  Future<FavoriteItemDto> addFavorite({
    required FavoriteType type,
    required String targetId,
  }) {
    addCalls++;
    if (pendingAdd != null) return pendingAdd!.future;
    return Future.value(
      FavoriteItemDto(id: 'fav-100', type: type, targetId: targetId),
    );
  }

  @override
  Future<bool> checkFavorite({
    required FavoriteType type,
    required String targetId,
  }) async =>
      false;

  @override
  Future<void> deleteFavorite(String favoriteId) async {
    lastDeletedFavoriteId = favoriteId;
  }

  @override
  Future<PaginatedFavoritesDto> listFavorites({
    FavoriteType? type,
    int page = 1,
    int limit = 20,
  }) {
    listCalls++;
    if (pendingList != null) return pendingList!.future;
    return Future.value(
      const PaginatedFavoritesDto(
        items: [
          FavoriteItemDto(
            id: 'fav-rec-1',
            type: FavoriteType.business,
            targetId: 'biz-1',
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
    );
  }
}

CustomerQueueEntryDto _buildQueueEntry(String id) {
  return CustomerQueueEntryDto.fromJson({
    'id': id,
    'entryType': 'WALK_IN',
    'status': 'WAITING',
    'branch': {
      'id': 'br-1',
      'name': 'Main',
      'address': '101 Health Rd',
      'business': {'id': 'biz-1', 'name': 'Sunrise Clinic'},
    },
    'lane': {'id': 'ln-1', 'kind': 'WALK_IN', 'name': 'Lane 1'},
    'session': {'id': 'sess-1', 'status': 'OPEN'},
    'services': const [],
  });
}

class _QaQueueRepository implements QueueRepository {
  Completer<List<CustomerQueueEntryDto>>? pendingActive;
  int submitCalls = 0;
  int activeCalls = 0;

  @override
  Future<QueueCancellationResultDto> cancelQueueEntry({
    required String entryId,
    String? reason,
  }) =>
      throw UnimplementedError();

  @override
  Future<List<CustomerQueueEntryDto>> getActiveQueueEntries() {
    activeCalls++;
    if (pendingActive != null) return pendingActive!.future;
    return Future.value([_buildQueueEntry('qe-1')]);
  }

  @override
  Future<BranchQueueInfoDto> getBranchQueueInfo(String branchId) =>
      throw UnimplementedError();

  @override
  Future<CustomerQueueEntryDto> getQueueEntryDetail(String entryId) =>
      throw UnimplementedError();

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
  }) async {
    submitCalls++;
    throw UnimplementedError();
  }
}

class _QaAppointmentRepository implements AppointmentRepository {
  Completer<PaginatedAppointmentsDto>? pendingList;
  int bookCalls = 0;
  int listCalls = 0;

  @override
  Future<BookAppointmentResponseDto> bookAppointment({
    required String branchId,
    required List<String> branchServiceIds,
    required String scheduledStartIso,
    String? idempotencyKey,
  }) async {
    bookCalls++;
    throw UnimplementedError();
  }

  @override
  Future<CustomerAppointmentDto> cancelAppointment({
    required String appointmentId,
    String? reason,
    String? notes,
  }) =>
      throw UnimplementedError();

  @override
  Future<CustomerAppointmentDto> getAppointmentDetail(String appointmentId) =>
      throw UnimplementedError();

  @override
  Future<AppointmentAvailabilityDto> getAvailableSlots({
    required String branchId,
    required String date,
    required List<String> branchServiceIds,
  }) =>
      throw UnimplementedError();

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
  Future<PaginatedAppointmentsDto> getMyAppointments({
    int page = 1,
    int limit = 20,
  }) {
    listCalls++;
    if (pendingList != null) return pendingList!.future;
    return Future.value(
      PaginatedAppointmentsDto(
        items: [
          CustomerAppointmentDto(
            id: 'appt-1',
            bookingNumber: 'APT-001',
            status: AppointmentStatus.confirmed,
            scheduledStart: DateTime.utc(2026, 12, 9, 10, 0),
            scheduledEnd: DateTime.utc(2026, 12, 9, 10, 30),
            totalPrice: 300,
            totalDurationMinutes: 30,
            branch: const AppointmentBranchDto(
              id: 'br-1',
              name: 'Main',
              address: '101 Health Rd',
              business: BusinessSummaryDto(id: 'biz-1', name: 'Sunrise Clinic'),
            ),
            services: const [],
          ),
        ],
        pagination: const PaginationMeta(
          page: 1,
          limit: 20,
          total: 1,
          totalPages: 1,
          hasNext: false,
        ),
      ),
    );
  }

  @override
  Future<UpcomingAppointmentSummaryDto?> getUpcomingAppointment() async => null;

  @override
  Future<CustomerAppointmentDto> rescheduleAppointment({
    required String appointmentId,
    required String scheduledStartIso,
  }) =>
      throw UnimplementedError();
}

void main() {
  group('Phase 9 Cross-Module QA', () {
    test(
      'Logout and session expiration reset Explore, navigation tabs, and drop in-flight responses',
      () async {
        final authRepo = _QaAuthRepository();
        final homeRepo = _QaHomeRepository();
        final discoveryRepo = _QaDiscoveryRepository();
        final favoritesRepo = _QaFavoritesRepository();
        final queueRepo = _QaQueueRepository();
        final apptRepo = _QaAppointmentRepository();

        final container = ProviderContainer(
          overrides: [
            authRepositoryProvider.overrideWithValue(authRepo),
            locationServiceProvider.overrideWithValue(_QaLocationService()),
            homeRepositoryProvider.overrideWithValue(homeRepo),
            discoveryRepositoryProvider.overrideWithValue(discoveryRepo),
            favoritesRepositoryProvider.overrideWithValue(favoritesRepo),
            queueRepositoryProvider.overrideWithValue(queueRepo),
            appointmentRepositoryProvider.overrideWithValue(apptRepo),
          ],
        );
        addTearDown(container.dispose);

        // Keep auto-resetting providers active like the live widget tree.
        container.listen(exploreControllerProvider, (_, _) {});
        container.listen(homeNavProvider, (_, _) {});
        container.listen(myAppointmentsTabProvider, (_, _) {});

        final restored =
            await container.read(authControllerProvider.notifier).restoreSession();
        expect(restored, isTrue);

        // Populate Home -> Explore sync + navigation tab state.
        await container.read(homeControllerProvider.notifier).loadHome();
        expect(
          container.read(exploreControllerProvider).businesses.length,
          1,
        );
        container.read(homeNavProvider.notifier).selectTab(HomeNavTab.profile);
        container
            .read(myAppointmentsTabProvider.notifier)
            .selectTab(MyAppointmentsTab.past);

        // Start in-flight calls across Home, Favorites, Queues, and Appointments.
        homeRepo.pendingGetHome = Completer<HomeDashboardDto>();
        favoritesRepo.pendingList = Completer<PaginatedFavoritesDto>();
        queueRepo.pendingActive = Completer<List<CustomerQueueEntryDto>>();
        apptRepo.pendingList = Completer<PaginatedAppointmentsDto>();

        final fHome = container
            .read(homeControllerProvider.notifier)
            .loadHome(forceRefresh: true, skipLocationCheck: true);
        final fFav = container
            .read(favoritesControllerProvider.notifier)
            .loadFavorites(FavoriteType.business, forceRefresh: true);
        final fQueue = container
            .read(activeQueuesControllerProvider.notifier)
            .loadActiveQueues(forceRefresh: true);
        final fAppt = container
            .read(myAppointmentsControllerProvider.notifier)
            .load(forceRefresh: true);

        // Expire session while those 4 calls are still in flight.
        container.read(authControllerProvider.notifier).handleSessionExpired();

        expect(container.read(homeNavProvider), HomeNavTab.home);
        expect(
          container.read(myAppointmentsTabProvider),
          MyAppointmentsTab.upcoming,
        );
        expect(container.read(exploreControllerProvider).businesses, isEmpty);
        expect(container.read(exploreControllerProvider).hasLoadedOnce, isFalse);
        expect(container.read(homeControllerProvider).dashboard, isNull);

        // Complete the stale pre-logout network responses.
        homeRepo.pendingGetHome!.complete(homeRepo.sampleDashboard());
        favoritesRepo.pendingList!.complete(
          const PaginatedFavoritesDto(
            items: [
              FavoriteItemDto(
                id: 'fav-rec-stale',
                type: FavoriteType.business,
                targetId: 'biz-1',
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
        );
        queueRepo.pendingActive!.complete([_buildQueueEntry('qe-stale')]);
        apptRepo.pendingList!.complete(
          PaginatedAppointmentsDto(
            items: [
              CustomerAppointmentDto(
                id: 'appt-stale',
                bookingNumber: 'APT-STALE',
                status: AppointmentStatus.confirmed,
                scheduledStart: DateTime.utc(2026, 12, 9, 10, 0),
                scheduledEnd: DateTime.utc(2026, 12, 9, 10, 30),
                totalPrice: 300,
                totalDurationMinutes: 30,
                branch: const AppointmentBranchDto(
                  id: 'br-1',
                  name: 'Main',
                  address: '101 Health Rd',
                  business:
                      BusinessSummaryDto(id: 'biz-1', name: 'Sunrise Clinic'),
                ),
                services: const [],
              ),
            ],
            pagination: const PaginationMeta(
              page: 1,
              limit: 20,
              total: 1,
              totalPages: 1,
              hasNext: false,
            ),
          ),
        );

        await Future.wait([fHome, fFav, fQueue, fAppt]);

        // Logged-out state must remain completely empty (no stale overwrite).
        expect(container.read(homeControllerProvider).dashboard, isNull);
        expect(
          container.read(favoritesControllerProvider).businessFavorites,
          isEmpty,
        );
        expect(container.read(activeQueuesControllerProvider).items, isEmpty);
        expect(container.read(myAppointmentsControllerProvider).items, isEmpty);
      },
    );

    test(
      'Guest mode permits public search while blocking protected customer actions without network calls',
      () async {
        final homeRepo = _QaHomeRepository();
        final discoveryRepo = _QaDiscoveryRepository();
        final favoritesRepo = _QaFavoritesRepository();
        final queueRepo = _QaQueueRepository();
        final apptRepo = _QaAppointmentRepository();

        final container = ProviderContainer(
          overrides: [
            homeRepositoryProvider.overrideWithValue(homeRepo),
            discoveryRepositoryProvider.overrideWithValue(discoveryRepo),
            favoritesRepositoryProvider.overrideWithValue(favoritesRepo),
            queueRepositoryProvider.overrideWithValue(queueRepo),
            appointmentRepositoryProvider.overrideWithValue(apptRepo),
          ],
        );
        addTearDown(container.dispose);

        container.read(authControllerProvider.notifier).enterGuestMode();
        expect(container.read(authControllerProvider).isGuest, isTrue);

        // Public search works in guest mode.
        await container
            .read(exploreControllerProvider.notifier)
            .submitSearch('Clinic');
        expect(discoveryRepo.searchCalls, 1);
        expect(
          container.read(exploreControllerProvider).businesses.single.name,
          'Public Search Clinic',
        );

        // Protected actions fail gracefully with zero protected HTTP calls.
        await container.read(homeControllerProvider.notifier).loadHome();
        expect(homeRepo.getHomeCalls, 0);
        expect(
          container.read(homeControllerProvider).requiresAuthentication,
          isTrue,
        );

        final favOk = await container
            .read(favoritesControllerProvider.notifier)
            .toggleFavorite(type: FavoriteType.business, targetId: 'biz-public');
        expect(favOk, isFalse);
        expect(favoritesRepo.addCalls, 0);

        final queueSub = await container
            .read(queueSubmissionControllerProvider('br-1').notifier)
            .submit(isTaskModel: false);
        expect(queueSub, isNull);
        expect(queueRepo.submitCalls, 0);

        final apptBook = await container
            .read(appointmentBookingControllerProvider('br-1').notifier)
            .book(
              orderedBranchServiceIds: const ['bs-1'],
              scheduledStartUtc: DateTime.utc(2026, 12, 9, 10, 0),
              branchTimezone: 'Asia/Kolkata',
            );
        expect(apptBook, isNull);
        expect(apptRepo.bookCalls, 0);
      },
    );

    test(
      'Favorites deletion sends favoriteId (not targetId) cleanly',
      () async {
        final authRepo = _QaAuthRepository();
        final favoritesRepo = _QaFavoritesRepository();

        final container = ProviderContainer(
          overrides: [
            authRepositoryProvider.overrideWithValue(authRepo),
            favoritesRepositoryProvider.overrideWithValue(favoritesRepo),
          ],
        );
        addTearDown(container.dispose);

        await container.read(authControllerProvider.notifier).restoreSession();
        await container
            .read(favoritesControllerProvider.notifier)
            .loadFavorites(FavoriteType.business);

        final removed = await container
            .read(favoritesControllerProvider.notifier)
            .toggleFavorite(type: FavoriteType.business, targetId: 'biz-1');
        expect(removed, isTrue);
        expect(favoritesRepo.lastDeletedFavoriteId, 'fav-rec-1');
      },
    );
  });
}
