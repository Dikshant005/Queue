import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../core/network/api_exception.dart';
import '../../../core/providers/core_providers.dart';
import '../../../data/models/favorite_models.dart';
import '../../auth_screens/providers/auth_provider.dart';

class FavoritesState {
  final List<FavoriteItemDto> businessFavorites;
  final List<FavoriteItemDto> serviceFavorites;
  final Map<String, String> businessFavoriteIds;
  final Map<String, String> serviceFavoriteIds;
  final Set<String> optimisticAddedKeys;
  final Set<String> pendingKeys;
  final int businessPage;
  final bool businessHasNext;
  final int servicePage;
  final bool serviceHasNext;
  final bool isLoadingBusinesses;
  final bool isLoadingServices;
  final bool isLoadingMoreBusinesses;
  final bool isLoadingMoreServices;
  final bool hasLoadedBusinesses;
  final bool hasLoadedServices;
  final String? errorMessage;

  const FavoritesState({
    this.businessFavorites = const [],
    this.serviceFavorites = const [],
    this.businessFavoriteIds = const {},
    this.serviceFavoriteIds = const {},
    this.optimisticAddedKeys = const {},
    this.pendingKeys = const {},
    this.businessPage = 1,
    this.businessHasNext = false,
    this.servicePage = 1,
    this.serviceHasNext = false,
    this.isLoadingBusinesses = false,
    this.isLoadingServices = false,
    this.isLoadingMoreBusinesses = false,
    this.isLoadingMoreServices = false,
    this.hasLoadedBusinesses = false,
    this.hasLoadedServices = false,
    this.errorMessage,
  });

  static String targetKey(FavoriteType type, String targetId) =>
      '${type.apiValue}:$targetId';

  bool isFavorited(FavoriteType type, String targetId) {
    final key = targetKey(type, targetId);
    if (optimisticAddedKeys.contains(key)) return true;
    return type == FavoriteType.business
        ? businessFavoriteIds.containsKey(targetId)
        : serviceFavoriteIds.containsKey(targetId);
  }

  bool isPending(FavoriteType type, String targetId) =>
      pendingKeys.contains(targetKey(type, targetId));

  FavoritesState copyWith({
    List<FavoriteItemDto>? businessFavorites,
    List<FavoriteItemDto>? serviceFavorites,
    Map<String, String>? businessFavoriteIds,
    Map<String, String>? serviceFavoriteIds,
    Set<String>? optimisticAddedKeys,
    Set<String>? pendingKeys,
    int? businessPage,
    bool? businessHasNext,
    int? servicePage,
    bool? serviceHasNext,
    bool? isLoadingBusinesses,
    bool? isLoadingServices,
    bool? isLoadingMoreBusinesses,
    bool? isLoadingMoreServices,
    bool? hasLoadedBusinesses,
    bool? hasLoadedServices,
    String? errorMessage,
    bool clearError = false,
  }) {
    return FavoritesState(
      businessFavorites: businessFavorites ?? this.businessFavorites,
      serviceFavorites: serviceFavorites ?? this.serviceFavorites,
      businessFavoriteIds: businessFavoriteIds ?? this.businessFavoriteIds,
      serviceFavoriteIds: serviceFavoriteIds ?? this.serviceFavoriteIds,
      optimisticAddedKeys: optimisticAddedKeys ?? this.optimisticAddedKeys,
      pendingKeys: pendingKeys ?? this.pendingKeys,
      businessPage: businessPage ?? this.businessPage,
      businessHasNext: businessHasNext ?? this.businessHasNext,
      servicePage: servicePage ?? this.servicePage,
      serviceHasNext: serviceHasNext ?? this.serviceHasNext,
      isLoadingBusinesses: isLoadingBusinesses ?? this.isLoadingBusinesses,
      isLoadingServices: isLoadingServices ?? this.isLoadingServices,
      isLoadingMoreBusinesses:
          isLoadingMoreBusinesses ?? this.isLoadingMoreBusinesses,
      isLoadingMoreServices:
          isLoadingMoreServices ?? this.isLoadingMoreServices,
      hasLoadedBusinesses: hasLoadedBusinesses ?? this.hasLoadedBusinesses,
      hasLoadedServices: hasLoadedServices ?? this.hasLoadedServices,
      errorMessage: clearError ? null : (errorMessage ?? this.errorMessage),
    );
  }
}

class FavoritesController extends Notifier<FavoritesState> {
  int _generation = 0;

  @override
  FavoritesState build() {
    ref.listen<AuthState>(authControllerProvider, (previous, next) {
      if (previous?.isAuthenticated == true && !next.isAuthenticated) {
        _generation++;
        state = const FavoritesState();
      }
    });
    return const FavoritesState();
  }

  void clearError() {
    if (state.errorMessage != null) {
      state = state.copyWith(clearError: true);
    }
  }

  Future<void> loadFavorites(
    FavoriteType type, {
    bool forceRefresh = false,
  }) async {
    if (!ref.read(authControllerProvider).isAuthenticated) return;

    final isBusiness = type == FavoriteType.business;
    if (!forceRefresh) {
      final alreadyLoaded =
          isBusiness ? state.hasLoadedBusinesses : state.hasLoadedServices;
      final isLoading =
          isBusiness ? state.isLoadingBusinesses : state.isLoadingServices;
      if (alreadyLoaded || isLoading) return;
    }

    final gen = _generation;
    state = state.copyWith(
      isLoadingBusinesses: isBusiness ? true : null,
      isLoadingServices: isBusiness ? null : true,
      clearError: true,
    );

    try {
      final page = await ref
          .read(favoritesRepositoryProvider)
          .listFavorites(type: type, page: 1);
      if (gen != _generation) return;

      _applyPageResult(type: type, pageResult: page, append: false);
    } on ApiException catch (error) {
      if (gen != _generation) return;
      state = state.copyWith(
        isLoadingBusinesses: isBusiness ? false : null,
        isLoadingServices: isBusiness ? null : false,
        errorMessage: error.message,
      );
    } catch (_) {
      if (gen != _generation) return;
      state = state.copyWith(
        isLoadingBusinesses: isBusiness ? false : null,
        isLoadingServices: isBusiness ? null : false,
        errorMessage: 'Unable to load favorites. Please try again.',
      );
    }
  }

  Future<void> loadMore(FavoriteType type) async {
    if (!ref.read(authControllerProvider).isAuthenticated) return;
    final isBusiness = type == FavoriteType.business;
    final hasNext = isBusiness ? state.businessHasNext : state.serviceHasNext;
    final isLoadingMore = isBusiness
        ? state.isLoadingMoreBusinesses
        : state.isLoadingMoreServices;
    if (!hasNext || isLoadingMore) return;

    final gen = _generation;
    state = state.copyWith(
      isLoadingMoreBusinesses: isBusiness ? true : null,
      isLoadingMoreServices: isBusiness ? null : true,
    );

    try {
      final nextPage =
          (isBusiness ? state.businessPage : state.servicePage) + 1;
      final page = await ref
          .read(favoritesRepositoryProvider)
          .listFavorites(type: type, page: nextPage);
      if (gen != _generation) return;
      _applyPageResult(type: type, pageResult: page, append: true);
    } catch (_) {
      if (gen != _generation) return;
      state = state.copyWith(
        isLoadingMoreBusinesses: isBusiness ? false : null,
        isLoadingMoreServices: isBusiness ? null : false,
      );
    }
  }

  void _applyPageResult({
    required FavoriteType type,
    required PaginatedFavoritesDto pageResult,
    required bool append,
  }) {
    final isBusiness = type == FavoriteType.business;
    final existingItems =
        isBusiness ? state.businessFavorites : state.serviceFavorites;
    final merged = append ? [...existingItems, ...pageResult.items] : pageResult.items;

    final updatedIds = Map<String, String>.from(
      isBusiness ? state.businessFavoriteIds : state.serviceFavoriteIds,
    );
    if (!append) updatedIds.clear();
    for (final item in merged) {
      if (item.targetId.isNotEmpty && item.id.isNotEmpty) {
        updatedIds[item.targetId] = item.id;
      }
    }

    state = state.copyWith(
      businessFavorites: isBusiness ? merged : null,
      serviceFavorites: isBusiness ? null : merged,
      businessFavoriteIds: isBusiness ? updatedIds : null,
      serviceFavoriteIds: isBusiness ? null : updatedIds,
      businessPage: isBusiness ? pageResult.pagination.page : null,
      businessHasNext: isBusiness ? pageResult.pagination.hasNext : null,
      servicePage: isBusiness ? null : pageResult.pagination.page,
      serviceHasNext: isBusiness ? null : pageResult.pagination.hasNext,
      isLoadingBusinesses: isBusiness ? false : null,
      isLoadingServices: isBusiness ? null : false,
      isLoadingMoreBusinesses: isBusiness ? false : null,
      isLoadingMoreServices: isBusiness ? null : false,
      hasLoadedBusinesses: isBusiness ? true : null,
      hasLoadedServices: isBusiness ? null : true,
      clearError: true,
    );
  }

  /// Syncs favorite state & record ID when opening a target not yet cached locally.
  Future<void> ensureChecked(FavoriteType type, String targetId) async {
    if (!ref.read(authControllerProvider).isAuthenticated) return;
    final map = type == FavoriteType.business
        ? state.businessFavoriteIds
        : state.serviceFavoriteIds;
    if (map.containsKey(targetId)) return;

    final gen = _generation;
    try {
      final repo = ref.read(favoritesRepositoryProvider);
      final isFav = await repo.checkFavorite(type: type, targetId: targetId);
      if (!isFav || gen != _generation) return;

      // Resolve the favorite record ID so deletion has the server favoriteId.
      final favoriteId = await _findFavoriteId(type, targetId);
      if (gen != _generation) return;
      if (favoriteId != null) {
        final nextIds = Map<String, String>.from(
          type == FavoriteType.business
              ? state.businessFavoriteIds
              : state.serviceFavoriteIds,
        )..[targetId] = favoriteId;
        state = state.copyWith(
          businessFavoriteIds: type == FavoriteType.business ? nextIds : null,
          serviceFavoriteIds: type == FavoriteType.service ? nextIds : null,
        );
      }
    } catch (_) {
      // Non-fatal check failure.
    }
  }

  Future<String?> _findFavoriteId(FavoriteType type, String targetId) async {
    final repo = ref.read(favoritesRepositoryProvider);
    var page = 1;
    while (true) {
      final result = await repo.listFavorites(type: type, page: page, limit: 50);
      for (final item in result.items) {
        if (item.targetId == targetId) {
          return item.id;
        }
      }
      if (!result.pagination.hasNext) return null;
      page++;
    }
  }

  /// Optimistically toggles favorite state and rolls back if the request fails.
  Future<bool> toggleFavorite({
    required FavoriteType type,
    required String targetId,
  }) async {
    if (!ref.read(authControllerProvider).isAuthenticated) {
      state = state.copyWith(
        errorMessage: 'Please log in to manage favorites.',
      );
      return false;
    }

    final key = FavoritesState.targetKey(type, targetId);
    if (state.pendingKeys.contains(key)) {
      return false;
    }

    final repo = ref.read(favoritesRepositoryProvider);
    final isBusiness = type == FavoriteType.business;
    final idMap =
        isBusiness ? state.businessFavoriteIds : state.serviceFavoriteIds;
    var existingFavoriteId = idMap[targetId];
    final wasOptimistic = state.optimisticAddedKeys.contains(key);
    final currentlyFavorited = existingFavoriteId != null || wasOptimistic;

    final gen = _generation;
    final snapshot = state;
    final nextPending = {...state.pendingKeys, key};

    if (currentlyFavorited) {
      final nextIds = Map<String, String>.from(idMap)..remove(targetId);
      final nextOptimistic = Set<String>.from(state.optimisticAddedKeys)
        ..remove(key);
      final nextItems = (isBusiness
              ? state.businessFavorites
              : state.serviceFavorites)
          .where((item) => item.targetId != targetId)
          .toList();

      state = state.copyWith(
        pendingKeys: nextPending,
        optimisticAddedKeys: nextOptimistic,
        businessFavoriteIds: isBusiness ? nextIds : null,
        serviceFavoriteIds: isBusiness ? null : nextIds,
        businessFavorites: isBusiness ? nextItems : null,
        serviceFavorites: isBusiness ? null : nextItems,
        clearError: true,
      );

      try {
        existingFavoriteId ??= await _findFavoriteId(type, targetId);
        if (gen != _generation) return false;
        if (existingFavoriteId != null) {
          await repo.deleteFavorite(existingFavoriteId);
        }
        if (gen != _generation) return false;
        _removePending(key);
        return true;
      } on ApiException catch (error) {
        if (gen != _generation) return false;
        if (error.statusCode == 404) {
          _removePending(key);
          return true;
        }
        state = snapshot.copyWith(
          pendingKeys: _withoutKey(state.pendingKeys, key),
          errorMessage: error.message,
        );
        return false;
      } catch (_) {
        if (gen != _generation) return false;
        state = snapshot.copyWith(
          pendingKeys: _withoutKey(state.pendingKeys, key),
          errorMessage: 'Failed to remove favorite. Changes reverted.',
        );
        return false;
      }
    }

    // Optimistic add
    final nextOptimistic = {...state.optimisticAddedKeys, key};
    state = state.copyWith(
      pendingKeys: nextPending,
      optimisticAddedKeys: nextOptimistic,
      clearError: true,
    );

    try {
      final created = await repo.addFavorite(type: type, targetId: targetId);
      if (gen != _generation) return false;
      final nextIds = Map<String, String>.from(
        isBusiness ? state.businessFavoriteIds : state.serviceFavoriteIds,
      )..[targetId] = created.id;
      final existingList =
          isBusiness ? state.businessFavorites : state.serviceFavorites;
      final updatedList = [
        created,
        ...existingList.where((item) => item.id != created.id),
      ];

      state = state.copyWith(
        pendingKeys: _withoutKey(state.pendingKeys, key),
        optimisticAddedKeys: _withoutKey(state.optimisticAddedKeys, key),
        businessFavoriteIds: isBusiness ? nextIds : null,
        serviceFavoriteIds: isBusiness ? null : nextIds,
        businessFavorites: isBusiness ? updatedList : null,
        serviceFavorites: isBusiness ? null : updatedList,
      );
      return true;
    } on ApiException catch (error) {
      if (gen != _generation) return false;
      if (error.code == 'FAVORITE_ALREADY_EXISTS') {
        final foundId = await _findFavoriteId(type, targetId);
        if (gen != _generation) return false;
        final nextIds = Map<String, String>.from(
          isBusiness ? state.businessFavoriteIds : state.serviceFavoriteIds,
        );
        if (foundId != null) {
          nextIds[targetId] = foundId;
        }
        state = state.copyWith(
          pendingKeys: _withoutKey(state.pendingKeys, key),
          optimisticAddedKeys: _withoutKey(state.optimisticAddedKeys, key),
          businessFavoriteIds: isBusiness ? nextIds : null,
          serviceFavoriteIds: isBusiness ? null : nextIds,
        );
        return true;
      }
      state = snapshot.copyWith(
        pendingKeys: _withoutKey(state.pendingKeys, key),
        errorMessage: error.message,
      );
      return false;
    } catch (_) {
      if (gen != _generation) return false;
      state = snapshot.copyWith(
        pendingKeys: _withoutKey(state.pendingKeys, key),
        errorMessage: 'Failed to save favorite. Please try again.',
      );
      return false;
    }
  }

  void _removePending(String key) {
    state = state.copyWith(pendingKeys: _withoutKey(state.pendingKeys, key));
  }

  Set<String> _withoutKey(Set<String> source, String key) {
    return Set<String>.from(source)..remove(key);
  }
}

final favoritesControllerProvider =
    NotifierProvider<FavoritesController, FavoritesState>(
  FavoritesController.new,
);

final isBusinessFavoritedProvider = Provider.family<bool, String>(
  (ref, businessId) => ref
      .watch(favoritesControllerProvider)
      .isFavorited(FavoriteType.business, businessId),
);

final isServiceFavoritedProvider = Provider.family<bool, String>(
  (ref, serviceId) => ref
      .watch(favoritesControllerProvider)
      .isFavorited(FavoriteType.service, serviceId),
);
