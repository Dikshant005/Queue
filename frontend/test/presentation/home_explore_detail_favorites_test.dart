import 'dart:async';
import 'package:flowguard/constant/text_constants.dart';
import 'package:flowguard/core/location/location_service.dart';
import 'package:flowguard/core/network/api_exception.dart';
import 'package:flowguard/core/providers/core_providers.dart';
import 'package:flowguard/core/storage/token_storage.dart';
import 'package:flowguard/data/models/auth_models.dart';
import 'package:flowguard/data/models/discovery_models.dart';
import 'package:flowguard/data/models/favorite_models.dart';
import 'package:flowguard/data/models/home_models.dart';
import 'package:flowguard/data/models/queue_models.dart';
import 'package:flowguard/data/repositories/auth_repository.dart';
import 'package:flowguard/data/repositories/discovery_repository.dart';
import 'package:flowguard/data/repositories/favorites_repository.dart';
import 'package:flowguard/data/repositories/home_repository.dart';
import 'package:flowguard/data/repositories/queue_repository.dart';
import 'package:flowguard/presentation/auth_screens/providers/auth_provider.dart';
import 'package:flowguard/presentation/business_detail_screen/business_detail_screen.dart';
import 'package:flowguard/presentation/explore_screen/explore_screen.dart';
import 'package:flowguard/presentation/explore_screen/providers/explore_provider.dart';
import 'package:flowguard/presentation/favorites_screen/favorites_screen.dart';
import 'package:flowguard/presentation/favorites_screen/providers/favorites_provider.dart';
import 'package:flowguard/presentation/home_screen/home_screen.dart';
import 'package:flowguard/presentation/select_location_screen/providers/location_provider.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';

class _TestAuthRepository implements AuthRepository {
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

class _TestQueueRepository implements QueueRepository {
  @override
  Future<QueueCancellationResultDto> cancelQueueEntry({
    required String entryId,
    String? reason,
  }) =>
      throw UnimplementedError();

  @override
  Future<List<CustomerQueueEntryDto>> getActiveQueueEntries() async => const [];

  @override
  Future<BranchQueueInfoDto> getBranchQueueInfo(String branchId) async =>
      BranchQueueInfoDto(
        branch: PublicQueueBranchRefDto(
          id: branchId,
          name: 'Main Branch',
          businessName: 'Sunrise Clinic',
          operatingModel: 'VISIT',
        ),
        configurationStatus: 'CONFIGURED',
        availability: 'OPEN',
        session: const PublicQueueSessionDto(
          status: 'open',
          acceptsIncoming: true,
        ),
        lanes: const [],
        services: const [],
      );

  @override
  Future<CustomerQueueEntryDto> getQueueEntryDetail(String entryId) =>
      throw UnimplementedError();

  @override
  Future<PaginatedQueueHistoryDto> getQueueHistory({
    int page = 1,
    int limit = 20,
  }) =>
      throw UnimplementedError();

  @override
  Future<SubmitQueueEntryResponseDto> submitQueueEntry({
    required String branchId,
    required List<String> branchServiceIds,
    required String idempotencyKey,
  }) =>
      throw UnimplementedError();
}

class _TestLocationService implements LocationService {
  LocationFetchResult currentResult = const LocationFetchResult(
    permission: AppLocationPermission.denied,
    message: 'Permission denied.',
  );

  @override
  Future<LocationFetchResult> getCurrentLocationIfPermitted() async =>
      currentResult;

  @override
  Future<LocationFetchResult> requestAndGetLocation() async => currentResult;

  @override
  Future<bool> openAppSettings() async => true;

  @override
  Future<bool> openLocationSettings() async => true;
}

class _TestHomeRepository implements HomeRepository {
  int getHomeCalls = 0;
  int nearbyCalls = 0;
  ApiException? homeError;
  bool includeActiveQueue = false;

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
  }) async {
    getHomeCalls++;
    if (homeError != null) throw homeError!;

    final hasCoords = latitude != null && longitude != null;
    return HomeDashboardDto(
      customer: const HomeCustomerDto(
        id: 'user-1',
        fullName: 'Aarav Sharma',
        firstName: 'Aarav',
      ),
      categories: const [
        CategoryDto(id: 'cat-1', name: 'Clinics', icon: 'medical'),
        CategoryDto(id: 'cat-2', name: 'Salons', icon: 'salon'),
      ],
      nearbyBusinesses: PaginatedNearbyBusinesses(
        items: hasCoords
            ? const [
                NearbyBusinessDto(
                  business: BusinessSummaryDto(
                    id: 'biz-a',
                    name: 'Sunrise Clinic',
                  ),
                  branch: NearbyBranchDto(
                    id: 'br-a1',
                    name: 'Main Branch',
                    address: '1 Park Rd',
                    city: 'Dehradun',
                    latitude: 30.31,
                    longitude: 78.03,
                    distanceKm: 1.1,
                  ),
                  rating: RatingSummaryDto(average: 4.9, reviewCount: 25),
                  services: [
                    BranchServiceDto(
                      id: 'svc-1',
                      name: 'Consultation',
                      price: 300,
                      durationMinutes: 15,
                      queueEnabled: true,
                      appointmentEnabled: true,
                    ),
                  ],
                  activeQueueSessions: [],
                ),
              ]
            : const [],
        pagination: PaginationMeta(
          page: 1,
          limit: 20,
          radiusKm: 10,
          total: hasCoords ? 2 : 0,
          totalPages: hasCoords ? 2 : 0,
          hasNext: hasCoords,
        ),
      ),
      activeQueue: includeActiveQueue
          ? const ActiveQueueSummaryDto(
              id: 'qe-1',
              entryType: 'WALK_IN',
              status: 'WAITING',
              tokenDisplay: 'B-012',
              branchId: 'br-a1',
              branchName: 'Main Branch',
              businessId: 'biz-a',
              businessName: 'Sunrise Clinic',
              laneName: 'Desk 1',
              services: [],
            )
          : null,
      upcomingAppointment: null,
      unreadNotificationCount: 2,
    );
  }

  @override
  Future<PaginatedNearbyBusinesses> getNearbyBusinesses({
    required double latitude,
    required double longitude,
    double radiusKm = 10,
    int page = 1,
    int limit = 20,
  }) async {
    nearbyCalls++;
    return PaginatedNearbyBusinesses(
      items: [
        NearbyBusinessDto(
          business: BusinessSummaryDto(
            id: page == 1 ? 'biz-a' : 'biz-b',
            name: page == 1 ? 'Sunrise Clinic' : 'Glow Salon',
          ),
          branch: NearbyBranchDto(
            id: page == 1 ? 'br-a1' : 'br-b1',
            name: 'Main Branch',
            address: '2 Mall Rd',
            city: 'Dehradun',
            latitude: 30.31,
            longitude: 78.03,
            distanceKm: page == 1 ? 1.1 : 2.5,
          ),
          rating: const RatingSummaryDto(average: 4.7, reviewCount: 10),
          services: const [],
          activeQueueSessions: const [],
        ),
      ],
      pagination: PaginationMeta(
        page: page,
        limit: limit,
        radiusKm: radiusKm,
        total: 2,
        totalPages: 2,
        hasNext: page == 1,
      ),
    );
  }
}

class _TestDiscoveryRepository implements DiscoveryRepository {
  int searchCalls = 0;
  int categoryCalls = 0;
  String? lastSearchQuery;
  String? lastCategoryId;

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
    lastSearchQuery = query;
    return const SearchResultsDto(
      businesses: [
        SearchBusinessItemDto(
          id: 'biz-a',
          name: 'Sunrise Clinic',
          categories: [],
          nearestBranch: SearchNearestBranchDto(
            id: 'br-a1',
            name: 'Main',
            city: 'Dehradun',
            distanceKm: 1.1,
          ),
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

  @override
  Future<PaginatedCategoryBusinesses> getCategoryBusinesses({
    required String categoryId,
    int page = 1,
    int limit = 20,
  }) async {
    categoryCalls++;
    lastCategoryId = categoryId;
    return const PaginatedCategoryBusinesses(
      items: [
        CategoryBusinessItemDto(
          id: 'biz-b',
          name: 'Glow Salon',
          categories: [],
          rating: RatingSummaryDto(average: 4.6, reviewCount: 14),
          branches: [
            BranchDto(
              id: 'br-b1',
              name: 'Main',
              address: '5 Rajpur Rd',
              latitude: 30.32,
              longitude: 78.04,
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
  }

  @override
  Future<BusinessDetailsDto> getBusinessDetails(String businessId) async {
    if (businessId == 'biz-a') {
      return const BusinessDetailsDto(
        id: 'biz-a',
        name: 'Sunrise Clinic',
        description: 'Clinic A',
        categories: [],
        rating: RatingSummaryDto(average: 4.9, reviewCount: 25),
        branches: [
          BranchDto(
            id: 'br-a1',
            name: 'North Branch',
            address: '1 Park Rd',
            latitude: 30.31,
            longitude: 78.03,
          ),
          BranchDto(
            id: 'br-a2',
            name: 'South Branch',
            address: '2 River Rd',
            latitude: 30.30,
            longitude: 78.02,
          ),
        ],
      );
    }
    return const BusinessDetailsDto(
      id: 'biz-b',
      name: 'Glow Salon',
      description: 'Salon B',
      categories: [],
      rating: RatingSummaryDto(average: 4.6, reviewCount: 14),
      branches: [
        BranchDto(
          id: 'br-b1',
          name: 'Salon Main',
          address: '5 Rajpur Rd',
          latitude: 30.32,
          longitude: 78.04,
        ),
      ],
    );
  }

  @override
  Future<PaginatedBranchServices> getBranchServices({
    required String branchId,
    int page = 1,
    int limit = 20,
  }) async {
    if (branchId == 'br-a2') {
      return const PaginatedBranchServices(
        items: [
          BranchServiceDto(
            id: 'svc-a2',
            name: 'South Physiotherapy',
            price: 700,
            durationMinutes: 45,
            queueEnabled: true,
            appointmentEnabled: true,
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
    }
    if (branchId == 'br-b1') {
      return const PaginatedBranchServices(
        items: [
          BranchServiceDto(
            id: 'svc-b1',
            name: 'Haircut & Styling',
            price: 450,
            durationMinutes: 30,
            queueEnabled: true,
            appointmentEnabled: true,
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
    }
    return const PaginatedBranchServices(
      items: [
        BranchServiceDto(
          id: 'svc-a1',
          name: 'North Consultation',
          price: 300,
          durationMinutes: 15,
          queueEnabled: true,
          appointmentEnabled: true,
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
  }

  @override
  Future<BranchDetailsDto> getBranchDetails(String branchId) async =>
      throw UnimplementedError();

  @override
  Future<PaginatedBusinessBranches> getBusinessBranches({
    required String businessId,
    int page = 1,
    int limit = 20,
  }) async =>
      const PaginatedBusinessBranches(
        businessId: 'biz-a',
        businessName: 'Sunrise Clinic',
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
  }) async =>
      const BusinessReviewsPageDto(
        summary: ReviewSummaryAggregateDto(
          average: 4.9,
          reviewCount: 1,
          distribution: {1: 0, 2: 0, 3: 0, 4: 0, 5: 1},
        ),
        items: [
          PublicReviewDto(
            id: 'rev-1',
            rating: 5,
            comment: 'Very helpful staff',
            tags: ['Staff Behavior'],
            customerName: 'Neha',
            branchId: 'br-a1',
            branchName: 'North Branch',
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
}

class _TestFavoritesRepository implements FavoritesRepository {
  int addCalls = 0;
  int deleteCalls = 0;
  String? lastDeletedFavoriteId;
  bool shouldFailAdd = false;
  bool shouldFailDelete = false;
  Completer<void>? addGate;

  final List<FavoriteItemDto> _businessItems = [
    const FavoriteItemDto(
      id: 'fav-record-1',
      type: FavoriteType.business,
      targetId: 'biz-a',
      business: FavoriteBusinessDto(
        id: 'biz-a',
        name: 'Sunrise Clinic',
        branches: [
          FavoriteBranchRefDto(
            id: 'br-a1',
            name: 'North Branch',
            address: '1 Park Rd',
            city: 'Dehradun',
          ),
        ],
      ),
    ),
  ];

  final List<FavoriteItemDto> _serviceItems = [
    const FavoriteItemDto(
      id: 'fav-svc-rec-1',
      type: FavoriteType.service,
      targetId: 'svc-a1',
      service: FavoriteServiceDto(
        id: 'svc-a1',
        name: 'North Consultation',
        business: BusinessSummaryDto(id: 'biz-a', name: 'Sunrise Clinic'),
        branches: [
          FavoriteServiceBranchDto(
            id: 'br-a1',
            name: 'North Branch',
            address: '1 Park Rd',
            price: 300,
            durationMinutes: 15,
            queueEnabled: true,
            appointmentEnabled: true,
          ),
        ],
      ),
    ),
  ];

  @override
  Future<PaginatedFavoritesDto> listFavorites({
    FavoriteType? type,
    int page = 1,
    int limit = 20,
  }) async {
    final source =
        type == FavoriteType.service ? _serviceItems : _businessItems;
    return PaginatedFavoritesDto(
      items: List.of(source),
      pagination: PaginationMeta(
        page: page,
        limit: limit,
        total: source.length,
        totalPages: 1,
        hasNext: false,
      ),
    );
  }

  @override
  Future<FavoriteItemDto> addFavorite({
    required FavoriteType type,
    required String targetId,
  }) async {
    addCalls++;
    if (addGate != null) {
      await addGate!.future;
    }
    if (shouldFailAdd) {
      throw const ApiException(
        statusCode: 500,
        code: 'INTERNAL_SERVER_ERROR',
        message: 'Failed to add favorite',
      );
    }
    final created = FavoriteItemDto(
      id: 'fav-new-$targetId',
      type: type,
      targetId: targetId,
      business: type == FavoriteType.business
          ? FavoriteBusinessDto(
              id: targetId,
              name: targetId == 'biz-b' ? 'Glow Salon' : 'Sunrise Clinic',
              branches: const [],
            )
          : null,
    );
    if (type == FavoriteType.business) {
      _businessItems.insert(0, created);
    } else {
      _serviceItems.insert(0, created);
    }
    return created;
  }

  @override
  Future<bool> checkFavorite({
    required FavoriteType type,
    required String targetId,
  }) async {
    final source =
        type == FavoriteType.service ? _serviceItems : _businessItems;
    return source.any((e) => e.targetId == targetId);
  }

  @override
  Future<void> deleteFavorite(String favoriteId) async {
    deleteCalls++;
    lastDeletedFavoriteId = favoriteId;
    if (shouldFailDelete) {
      throw const ApiException(
        statusCode: 500,
        code: 'INTERNAL_SERVER_ERROR',
        message: 'Failed to delete favorite',
      );
    }
    _businessItems.removeWhere((e) => e.id == favoriteId);
    _serviceItems.removeWhere((e) => e.id == favoriteId);
  }
}

void main() {
  group('Phase 3 Integration', () {
    testWidgets(
        'HomeScreen loads without blocking when location denied and refreshes on retry',
        (tester) async {
      final homeRepo = _TestHomeRepository();
      final locService = _TestLocationService();

      late ProviderContainer container;
      await tester.pumpWidget(
        ProviderScope(
          overrides: [
            authRepositoryProvider.overrideWithValue(_TestAuthRepository()),
            homeRepositoryProvider.overrideWithValue(homeRepo),
            discoveryRepositoryProvider
                .overrideWithValue(_TestDiscoveryRepository()),
            locationServiceProvider.overrideWithValue(locService),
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

      expect(find.textContaining('Aarav'), findsOneWidget);
      expect(find.text('Clinics'), findsOneWidget);
      expect(find.text('Location unavailable'), findsOneWidget);
      expect(find.text(TextConstants.yourActiveToken), findsNothing);
      expect(find.text(TextConstants.upcomingAppointment), findsNothing);

      // Now grant GPS coordinates and enable location.
      locService.currentResult = const LocationFetchResult(
        permission: AppLocationPermission.granted,
        coordinates: Coordinates(latitude: 30.3165, longitude: 78.0322),
      );
      homeRepo.includeActiveQueue = true;

      await container
          .read(locationControllerProvider.notifier)
          .requestPermissionAndFetch();
      await tester.pumpAndSettle();

      expect(find.text('Sunrise Clinic'), findsWidgets);
      expect(find.text('B-012'), findsOneWidget);
    });

    testWidgets('HomeScreen shows error state and retries on failure',
        (tester) async {
      final homeRepo = _TestHomeRepository()
        ..homeError = const ApiException(
          statusCode: 503,
          code: 'SERVICE_UNAVAILABLE',
          message: 'Backend unavailable',
        );

      late ProviderContainer container;
      await tester.pumpWidget(
        ProviderScope(
          overrides: [
            authRepositoryProvider.overrideWithValue(_TestAuthRepository()),
            homeRepositoryProvider.overrideWithValue(homeRepo),
            discoveryRepositoryProvider
                .overrideWithValue(_TestDiscoveryRepository()),
            locationServiceProvider
                .overrideWithValue(_TestLocationService()),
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

      expect(find.text('Could not load nearby businesses'), findsOneWidget);
      expect(find.text('Backend unavailable'), findsOneWidget);

      homeRepo.homeError = null;
      await tester.tap(find.text('Retry'));
      await tester.pumpAndSettle();

      expect(find.text('Clinics'), findsOneWidget);
    });

    testWidgets('ExploreScreen debounces search, loads categories, and avoids duplicate loads',
        (tester) async {
      final homeRepo = _TestHomeRepository();
      final discoveryRepo = _TestDiscoveryRepository();
      final favRepo = _TestFavoritesRepository();

      late ProviderContainer container;
      await tester.pumpWidget(
        ProviderScope(
          overrides: [
            authRepositoryProvider.overrideWithValue(_TestAuthRepository()),
            homeRepositoryProvider.overrideWithValue(homeRepo),
            discoveryRepositoryProvider.overrideWithValue(discoveryRepo),
            favoritesRepositoryProvider.overrideWithValue(favRepo),
            locationServiceProvider
                .overrideWithValue(_TestLocationService()),
          ],
          child: Consumer(
            builder: (context, ref, _) {
              container = ProviderScope.containerOf(context);
              return const MaterialApp(home: Scaffold(body: ExploreScreen()));
            },
          ),
        ),
      );

      await container.read(authControllerProvider.notifier).restoreSession();
      await tester.pumpAndSettle();

      // Re-calling ensureLoaded does not trigger duplicate calls.
      await container.read(exploreControllerProvider.notifier).ensureLoaded();
      expect(discoveryRepo.searchCalls, 0);

      // Typing triggers 350ms debounced search once.
      await tester.enterText(find.byType(TextField), 'Sun');
      await tester.pump(const Duration(milliseconds: 100));
      await tester.enterText(find.byType(TextField), 'Sunrise');
      await tester.pump(const Duration(milliseconds: 400));
      await tester.pumpAndSettle();

      expect(discoveryRepo.searchCalls, 1);
      expect(discoveryRepo.lastSearchQuery, 'Sunrise');
      expect(find.text('Sunrise Clinic'), findsOneWidget);
    });

    testWidgets(
        'BusinessDetailScreen isolates provider state per businessId and switches branches',
        (tester) async {
      final discoveryRepo = _TestDiscoveryRepository();
      final favRepo = _TestFavoritesRepository();
      final queueRepo = _TestQueueRepository();

      await tester.pumpWidget(
        ProviderScope(
          overrides: [
            authRepositoryProvider.overrideWithValue(_TestAuthRepository()),
            discoveryRepositoryProvider.overrideWithValue(discoveryRepo),
            favoritesRepositoryProvider.overrideWithValue(favRepo),
            queueRepositoryProvider.overrideWithValue(queueRepo),
          ],
          child: const MaterialApp(
            home: BusinessDetailScreen(businessId: 'biz-a'),
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.text('Sunrise Clinic'), findsOneWidget);
      expect(find.text('North Consultation'), findsOneWidget);

      // Switch to South Branch on biz-a.
      await tester.tap(find.text('South Branch'));
      await tester.pumpAndSettle();
      expect(find.text('South Physiotherapy'), findsOneWidget);

      // Switch tab to Reviews on biz-a.
      await tester.ensureVisible(find.text(TextConstants.tabReviews));
      await tester.tap(find.text(TextConstants.tabReviews));
      await tester.pumpAndSettle();
      expect(find.text('Very helpful staff'), findsOneWidget);

      // Open biz-b in a new route: its tab starts on Services and shows Salon B data.
      final navigator = tester.state<NavigatorState>(find.byType(Navigator));
      navigator.push(
        MaterialPageRoute(
          builder: (_) => const BusinessDetailScreen(businessId: 'biz-b'),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.text('Glow Salon'), findsOneWidget);
      expect(find.text('Haircut & Styling'), findsOneWidget);
    });

    test('FavoritesController syncs state, uses favoriteId for delete, guards duplicates, and rolls back on failure',
        () async {
      final favRepo = _TestFavoritesRepository();
      final container = ProviderContainer(
        overrides: [
          authRepositoryProvider.overrideWithValue(_TestAuthRepository()),
          favoritesRepositoryProvider.overrideWithValue(favRepo),
        ],
      );
      addTearDown(container.dispose);

      await container.read(authControllerProvider.notifier).restoreSession();
      final notifier = container.read(favoritesControllerProvider.notifier);

      await notifier.loadFavorites(FavoriteType.business);
      await notifier.loadFavorites(FavoriteType.service);

      expect(container.read(isBusinessFavoritedProvider('biz-a')), isTrue);
      expect(container.read(isServiceFavoritedProvider('svc-a1')), isTrue);

      // Delete uses favorite record ID ('fav-record-1'), not targetId ('biz-a').
      final removed = await notifier.toggleFavorite(
        type: FavoriteType.business,
        targetId: 'biz-a',
      );
      expect(removed, isTrue);
      expect(favRepo.lastDeletedFavoriteId, 'fav-record-1');
      expect(container.read(isBusinessFavoritedProvider('biz-a')), isFalse);

      // Rollback on add failure.
      favRepo.shouldFailAdd = true;
      final failedAdd = await notifier.toggleFavorite(
        type: FavoriteType.business,
        targetId: 'biz-b',
      );
      expect(failedAdd, isFalse);
      expect(container.read(isBusinessFavoritedProvider('biz-b')), isFalse);
      expect(
        container.read(favoritesControllerProvider).errorMessage,
        'Failed to add favorite',
      );

      // Duplicate submission guard while in-flight.
      favRepo.shouldFailAdd = false;
      favRepo.addGate = Completer<void>();
      final firstCall = notifier.toggleFavorite(
        type: FavoriteType.business,
        targetId: 'biz-b',
      );
      final duplicateCall = await notifier.toggleFavorite(
        type: FavoriteType.business,
        targetId: 'biz-b',
      );
      expect(duplicateCall, isFalse);
      favRepo.addGate!.complete();
      expect(await firstCall, isTrue);
      expect(favRepo.addCalls, 2); // 1 failed + 1 succeeded; duplicate skipped
      expect(container.read(isBusinessFavoritedProvider('biz-b')), isTrue);
    });

    testWidgets('FavoritesScreen renders business & service favorites and removes using favoriteId',
        (tester) async {
      final favRepo = _TestFavoritesRepository();

      late ProviderContainer container;
      await tester.pumpWidget(
        ProviderScope(
          overrides: [
            authRepositoryProvider.overrideWithValue(_TestAuthRepository()),
            favoritesRepositoryProvider.overrideWithValue(favRepo),
          ],
          child: Consumer(
            builder: (context, ref, _) {
              container = ProviderScope.containerOf(context);
              return const MaterialApp(home: FavoritesScreen());
            },
          ),
        ),
      );

      await container.read(authControllerProvider.notifier).restoreSession();
      await tester.pumpAndSettle();

      expect(find.text('Sunrise Clinic'), findsOneWidget);

      await tester.tap(find.text(TextConstants.tabFavoritesServices));
      await tester.pumpAndSettle();
      expect(find.text('North Consultation'), findsOneWidget);

      await tester.tap(find.byIcon(Icons.favorite_rounded));
      await tester.pumpAndSettle();
      expect(favRepo.lastDeletedFavoriteId, 'fav-svc-rec-1');
      expect(find.text('No favorite services yet.'), findsOneWidget);
    });
  });
}
