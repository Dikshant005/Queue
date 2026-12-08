import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../core/network/api_exception.dart';
import '../../../core/providers/core_providers.dart';
import '../../../data/models/home_models.dart';
import '../../auth_screens/providers/auth_provider.dart';
import '../../select_location_screen/providers/location_provider.dart';

class HomeState {
  final HomeDashboardDto? dashboard;
  final bool isLoading;
  final bool isLoadingMoreNearby;
  final bool hasLoadedOnce;
  final bool requiresAuthentication;
  final String? errorMessage;

  const HomeState({
    this.dashboard,
    this.isLoading = false,
    this.isLoadingMoreNearby = false,
    this.hasLoadedOnce = false,
    this.requiresAuthentication = false,
    this.errorMessage,
  });

  HomeState copyWith({
    HomeDashboardDto? dashboard,
    bool clearDashboard = false,
    bool? isLoading,
    bool? isLoadingMoreNearby,
    bool? hasLoadedOnce,
    bool? requiresAuthentication,
    String? errorMessage,
    bool clearError = false,
  }) {
    return HomeState(
      dashboard: clearDashboard ? null : (dashboard ?? this.dashboard),
      isLoading: isLoading ?? this.isLoading,
      isLoadingMoreNearby: isLoadingMoreNearby ?? this.isLoadingMoreNearby,
      hasLoadedOnce: hasLoadedOnce ?? this.hasLoadedOnce,
      requiresAuthentication:
          requiresAuthentication ?? this.requiresAuthentication,
      errorMessage: clearError ? null : (errorMessage ?? this.errorMessage),
    );
  }
}

class HomeController extends Notifier<HomeState> {
  Future<void>? _inFlightLoad;
  int _generation = 0;
  bool _isCheckingLocationInLoad = false;

  @override
  HomeState build() {
    ref.listen<AuthState>(authControllerProvider, (previous, next) {
      if (previous?.isAuthenticated == true && !next.isAuthenticated) {
        _generation++;
        _inFlightLoad = null;
        _isCheckingLocationInLoad = false;
        state = const HomeState();
      } else if (previous?.isAuthenticated != true && next.isAuthenticated) {
        loadHome(forceRefresh: true);
      }
    });

    ref.listen<LocationState>(locationControllerProvider, (previous, next) {
      if (!_isCheckingLocationInLoad &&
          previous?.coordinates != next.coordinates &&
          next.hasCoordinates &&
          ref.read(authControllerProvider).isAuthenticated) {
        loadHome(forceRefresh: true, skipLocationCheck: true);
      }
    });

    return const HomeState();
  }

  /// Ensures Home loads once when mounted, avoiding duplicate tab-switch calls.
  Future<void> ensureLoaded() {
    if (state.hasLoadedOnce || state.isLoading) {
      return _inFlightLoad ?? Future.value();
    }
    return loadHome();
  }

  Future<void> loadHome({
    bool forceRefresh = false,
    bool skipLocationCheck = false,
  }) {
    if (_inFlightLoad != null && !forceRefresh) {
      return _inFlightLoad!;
    }

    final gen = ++_generation;
    final future = _executeLoadHome(
      skipLocationCheck: skipLocationCheck,
      gen: gen,
    );
    _inFlightLoad = future;
    future.whenComplete(() {
      if (identical(_inFlightLoad, future)) {
        _inFlightLoad = null;
      }
    });
    return future;
  }

  Future<void> _executeLoadHome({
    required bool skipLocationCheck,
    required int gen,
  }) async {
    final authState = ref.read(authControllerProvider);
    if (!authState.isAuthenticated) {
      state = state.copyWith(
        isLoading: false,
        hasLoadedOnce: true,
        requiresAuthentication: true,
        clearDashboard: true,
        clearError: true,
      );
      return;
    }

    state = state.copyWith(
      isLoading: true,
      requiresAuthentication: false,
      clearError: true,
    );

    try {
      var locationState = ref.read(locationControllerProvider);
      if (!skipLocationCheck && !locationState.hasCoordinates) {
        _isCheckingLocationInLoad = true;
        try {
          locationState = await ref
              .read(locationControllerProvider.notifier)
              .checkCurrentLocation();
        } finally {
          _isCheckingLocationInLoad = false;
        }
        if (gen != _generation || !ref.read(authControllerProvider).isAuthenticated) {
          return;
        }
      }

      final coords = locationState.coordinates;
      final dashboard = await ref.read(homeRepositoryProvider).getHome(
            latitude: coords?.latitude,
            longitude: coords?.longitude,
          );
      if (gen != _generation || !ref.read(authControllerProvider).isAuthenticated) {
        return;
      }

      state = state.copyWith(
        dashboard: dashboard,
        isLoading: false,
        hasLoadedOnce: true,
        requiresAuthentication: false,
        clearError: true,
      );
    } on ApiException catch (error) {
      if (gen != _generation || !ref.read(authControllerProvider).isAuthenticated) {
        return;
      }
      state = state.copyWith(
        isLoading: false,
        hasLoadedOnce: true,
        errorMessage: error.message,
      );
    } catch (_) {
      if (gen != _generation || !ref.read(authControllerProvider).isAuthenticated) {
        return;
      }
      state = state.copyWith(
        isLoading: false,
        hasLoadedOnce: true,
        errorMessage: 'Unable to load home dashboard. Please try again.',
      );
    }
  }

  /// Loads the next page of nearby businesses when coordinates are available.
  Future<void> loadMoreNearby() async {
    final current = state.dashboard;
    final coords = ref.read(locationControllerProvider).coordinates;
    if (!ref.read(authControllerProvider).isAuthenticated ||
        current == null ||
        coords == null ||
        state.isLoadingMoreNearby ||
        !current.nearbyBusinesses.pagination.hasNext) {
      return;
    }

    final gen = _generation;
    state = state.copyWith(isLoadingMoreNearby: true);
    try {
      final nextPage = current.nearbyBusinesses.pagination.page + 1;
      final pageResult =
          await ref.read(homeRepositoryProvider).getNearbyBusinesses(
                latitude: coords.latitude,
                longitude: coords.longitude,
                page: nextPage,
              );
      if (gen != _generation || !ref.read(authControllerProvider).isAuthenticated) {
        return;
      }

      final merged = PaginatedNearbyBusinesses(
        items: [
          ...current.nearbyBusinesses.items,
          ...pageResult.items,
        ],
        pagination: pageResult.pagination,
      );

      state = state.copyWith(
        isLoadingMoreNearby: false,
        dashboard: HomeDashboardDto(
          customer: current.customer,
          categories: current.categories,
          nearbyBusinesses: merged,
          activeQueue: current.activeQueue,
          upcomingAppointment: current.upcomingAppointment,
          unreadNotificationCount: current.unreadNotificationCount,
        ),
      );
    } catch (_) {
      if (gen != _generation || !ref.read(authControllerProvider).isAuthenticated) {
        return;
      }
      state = state.copyWith(isLoadingMoreNearby: false);
    }
  }
}

final homeControllerProvider = NotifierProvider<HomeController, HomeState>(
  HomeController.new,
);
