import 'dart:async';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../core/network/api_exception.dart';
import '../../../core/providers/core_providers.dart';
import '../../../data/models/discovery_models.dart';
import '../../../data/models/home_models.dart';
import '../../auth_screens/providers/auth_provider.dart';
import '../../home_screen/providers/home_provider.dart';
import '../../select_location_screen/providers/location_provider.dart';

/// Unified business card view model rendered by Explore results.
class ExploreBusinessItem {
  final String businessId;
  final String? branchId;
  final String name;
  final String? subtitle;
  final String? ratingLabel;
  final String locationLabel;
  final String? queueStatusLabel;
  final String? logoUrl;

  const ExploreBusinessItem({
    required this.businessId,
    this.branchId,
    required this.name,
    this.subtitle,
    this.ratingLabel,
    required this.locationLabel,
    this.queueStatusLabel,
    this.logoUrl,
  });

  factory ExploreBusinessItem.fromNearby(NearbyBusinessDto dto) {
    return ExploreBusinessItem(
      businessId: dto.business.id,
      branchId: dto.branch.id,
      name: dto.business.name,
      subtitle: dto.business.description,
      ratingLabel: dto.rating.formatDisplay(),
      locationLabel: dto.branch.formatDistanceLocation(),
      queueStatusLabel: dto.hasOpenQueueSession
          ? '${dto.activeQueueSessions.length} active queue'
          : null,
      logoUrl: dto.business.logo,
    );
  }

  factory ExploreBusinessItem.fromCategory(CategoryBusinessItemDto dto) {
    final primaryBranch = dto.branches.isNotEmpty ? dto.branches.first : null;
    return ExploreBusinessItem(
      businessId: dto.id,
      branchId: primaryBranch?.id,
      name: dto.name,
      subtitle: dto.description,
      ratingLabel: dto.rating.formatDisplay(),
      locationLabel: primaryBranch?.formatLocation() ?? 'Multiple branches',
      logoUrl: dto.logo,
    );
  }

  factory ExploreBusinessItem.fromSearch(SearchBusinessItemDto dto) {
    final nearest = dto.nearestBranch;
    final locationLabel = nearest == null
        ? (dto.categories.isNotEmpty
            ? dto.categories.map((c) => c.name).join(' • ')
            : 'View branches')
        : '${nearest.distanceKm.toStringAsFixed(1)} km • ${nearest.city ?? nearest.name}';
    return ExploreBusinessItem(
      businessId: dto.id,
      branchId: nearest?.id,
      name: dto.name,
      subtitle: dto.description,
      locationLabel: locationLabel,
      logoUrl: dto.logo,
    );
  }
}

class ExploreState {
  final List<CategoryDto> categories;
  final String? selectedCategoryId;
  final String searchQuery;
  final List<ExploreBusinessItem> businesses;
  final List<SearchServiceItemDto> matchingServices;
  final PaginationMeta? pagination;
  final bool isLoading;
  final bool isLoadingMore;
  final bool hasLoadedOnce;
  final bool needsSearchOrLocation;
  final String? errorMessage;

  const ExploreState({
    this.categories = const [],
    this.selectedCategoryId,
    this.searchQuery = '',
    this.businesses = const [],
    this.matchingServices = const [],
    this.pagination,
    this.isLoading = false,
    this.isLoadingMore = false,
    this.hasLoadedOnce = false,
    this.needsSearchOrLocation = false,
    this.errorMessage,
  });

  bool get isSearchMode => searchQuery.trim().isNotEmpty;
  bool get hasNextPage => pagination?.hasNext == true;

  ExploreState copyWith({
    List<CategoryDto>? categories,
    String? selectedCategoryId,
    bool clearSelectedCategory = false,
    String? searchQuery,
    List<ExploreBusinessItem>? businesses,
    List<SearchServiceItemDto>? matchingServices,
    PaginationMeta? pagination,
    bool clearPagination = false,
    bool? isLoading,
    bool? isLoadingMore,
    bool? hasLoadedOnce,
    bool? needsSearchOrLocation,
    String? errorMessage,
    bool clearError = false,
  }) {
    return ExploreState(
      categories: categories ?? this.categories,
      selectedCategoryId: clearSelectedCategory
          ? null
          : (selectedCategoryId ?? this.selectedCategoryId),
      searchQuery: searchQuery ?? this.searchQuery,
      businesses: businesses ?? this.businesses,
      matchingServices: matchingServices ?? this.matchingServices,
      pagination: clearPagination ? null : (pagination ?? this.pagination),
      isLoading: isLoading ?? this.isLoading,
      isLoadingMore: isLoadingMore ?? this.isLoadingMore,
      hasLoadedOnce: hasLoadedOnce ?? this.hasLoadedOnce,
      needsSearchOrLocation:
          needsSearchOrLocation ?? this.needsSearchOrLocation,
      errorMessage: clearError ? null : (errorMessage ?? this.errorMessage),
    );
  }
}

class ExploreController extends Notifier<ExploreState> {
  Timer? _searchDebounce;
  int _requestGeneration = 0;
  int _authGeneration = 0;

  @override
  ExploreState build() {
    ref.onDispose(() {
      _searchDebounce?.cancel();
    });

    ref.listen<AuthState>(authControllerProvider, (previous, next) {
      if (previous?.isAuthenticated == true && !next.isAuthenticated) {
        _searchDebounce?.cancel();
        _requestGeneration++;
        _authGeneration++;
        state = const ExploreState();
      } else if (previous?.isAuthenticated != true &&
          next.isAuthenticated &&
          state.hasLoadedOnce) {
        refresh();
      }
    });

    ref.listen<HomeState>(homeControllerProvider, (previous, next) {
      final homeCategories = next.dashboard?.categories;
      if (homeCategories != null &&
          homeCategories.isNotEmpty &&
          state.categories.isEmpty) {
        state = state.copyWith(categories: homeCategories);
      }
      if (!state.isSearchMode &&
          state.selectedCategoryId == null &&
          previous?.dashboard?.nearbyBusinesses !=
              next.dashboard?.nearbyBusinesses &&
          next.dashboard != null) {
        state = state.copyWith(
          businesses: next.dashboard!.nearbyBusinesses.items
              .map(ExploreBusinessItem.fromNearby)
              .toList(),
          pagination: next.dashboard!.nearbyBusinesses.pagination,
          needsSearchOrLocation: false,
          hasLoadedOnce: true,
        );
      }
    });

    return const ExploreState();
  }

  /// Ensures initial categories & discovery results load once without duplicate calls.
  Future<void> ensureLoaded() async {
    if (state.hasLoadedOnce || state.isLoading) return;
    await refresh();
  }

  Future<void> _loadCategoriesIfNeeded() async {
    if (state.categories.isNotEmpty) return;

    final homeCategories = ref.read(homeControllerProvider).dashboard?.categories;
    if (homeCategories != null && homeCategories.isNotEmpty) {
      state = state.copyWith(categories: homeCategories);
      return;
    }

    if (!ref.read(authControllerProvider).isAuthenticated) return;
    final authGen = _authGeneration;

    try {
      final categories = await ref.read(homeRepositoryProvider).getCategories();
      if (authGen != _authGeneration ||
          !ref.read(authControllerProvider).isAuthenticated) {
        return;
      }
      state = state.copyWith(categories: categories);
    } catch (_) {
      // Categories failure should not block search/discovery.
    }
  }

  void onSearchChanged(String rawQuery) {
    state = state.copyWith(searchQuery: rawQuery);
    _searchDebounce?.cancel();
    _searchDebounce = Timer(const Duration(milliseconds: 350), () {
      _fetchResults(page: 1, append: false);
    });
  }

  Future<void> submitSearch(String rawQuery) {
    _searchDebounce?.cancel();
    state = state.copyWith(searchQuery: rawQuery);
    return _fetchResults(page: 1, append: false);
  }

  Future<void> selectCategory(String? categoryId) {
    if (categoryId == state.selectedCategoryId) return Future.value();
    if (categoryId == null) {
      state = state.copyWith(clearSelectedCategory: true);
    } else {
      state = state.copyWith(selectedCategoryId: categoryId);
    }
    return _fetchResults(page: 1, append: false);
  }

  Future<void> refresh() async {
    await _loadCategoriesIfNeeded();
    await _fetchResults(page: 1, append: false);
  }

  Future<void> loadMore() async {
    if (state.isLoading || state.isLoadingMore || !state.hasNextPage) return;
    final nextPage = (state.pagination?.page ?? 1) + 1;
    await _fetchResults(page: nextPage, append: true);
  }

  Future<void> _fetchResults({
    required int page,
    required bool append,
  }) async {
    final generation = ++_requestGeneration;
    if (append) {
      state = state.copyWith(isLoadingMore: true, clearError: true);
    } else {
      state = state.copyWith(
        isLoading: true,
        needsSearchOrLocation: false,
        clearError: true,
      );
    }

    try {
      final coords = ref.read(locationControllerProvider).coordinates;
      final trimmedQuery = state.searchQuery.trim();
      final selectedCategoryId = state.selectedCategoryId;
      final discoveryRepo = ref.read(discoveryRepositoryProvider);

      if (trimmedQuery.isNotEmpty) {
        final searchResults = await discoveryRepo.search(
          query: trimmedQuery,
          categoryId: selectedCategoryId,
          latitude: coords?.latitude,
          longitude: coords?.longitude,
          page: page,
        );
        if (generation != _requestGeneration) return;

        final newBusinesses = searchResults.businesses
            .map(ExploreBusinessItem.fromSearch)
            .toList();

        state = state.copyWith(
          isLoading: false,
          isLoadingMore: false,
          hasLoadedOnce: true,
          needsSearchOrLocation: false,
          businesses:
              append ? [...state.businesses, ...newBusinesses] : newBusinesses,
          matchingServices: append
              ? [...state.matchingServices, ...searchResults.services]
              : searchResults.services,
          pagination: searchResults.businessesPagination,
          clearError: true,
        );
        return;
      }

      if (selectedCategoryId != null && selectedCategoryId.isNotEmpty) {
        final categoryPage = await discoveryRepo.getCategoryBusinesses(
          categoryId: selectedCategoryId,
          page: page,
        );
        if (generation != _requestGeneration) return;

        final newBusinesses =
            categoryPage.items.map(ExploreBusinessItem.fromCategory).toList();
        state = state.copyWith(
          isLoading: false,
          isLoadingMore: false,
          hasLoadedOnce: true,
          needsSearchOrLocation: false,
          businesses:
              append ? [...state.businesses, ...newBusinesses] : newBusinesses,
          matchingServices: const [],
          pagination: categoryPage.pagination,
          clearError: true,
        );
        return;
      }

      final isAuthenticated = ref.read(authControllerProvider).isAuthenticated;
      if (isAuthenticated && coords != null) {
        final nearbyPage =
            await ref.read(homeRepositoryProvider).getNearbyBusinesses(
                  latitude: coords.latitude,
                  longitude: coords.longitude,
                  page: page,
                );
        if (generation != _requestGeneration) return;

        final newBusinesses =
            nearbyPage.items.map(ExploreBusinessItem.fromNearby).toList();
        state = state.copyWith(
          isLoading: false,
          isLoadingMore: false,
          hasLoadedOnce: true,
          needsSearchOrLocation: false,
          businesses:
              append ? [...state.businesses, ...newBusinesses] : newBusinesses,
          matchingServices: const [],
          pagination: nearbyPage.pagination,
          clearError: true,
        );
        return;
      }

      if (generation != _requestGeneration) return;
      state = state.copyWith(
        isLoading: false,
        isLoadingMore: false,
        hasLoadedOnce: true,
        needsSearchOrLocation: true,
        businesses: const [],
        matchingServices: const [],
        clearPagination: true,
        clearError: true,
      );
    } on ApiException catch (error) {
      if (generation != _requestGeneration) return;
      state = state.copyWith(
        isLoading: false,
        isLoadingMore: false,
        hasLoadedOnce: true,
        errorMessage: error.message,
      );
    } catch (_) {
      if (generation != _requestGeneration) return;
      state = state.copyWith(
        isLoading: false,
        isLoadingMore: false,
        hasLoadedOnce: true,
        errorMessage: 'Unable to load businesses. Please try again.',
      );
    }
  }
}

final exploreControllerProvider =
    NotifierProvider<ExploreController, ExploreState>(
  ExploreController.new,
);
