import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../core/network/api_exception.dart';
import '../../../core/providers/core_providers.dart';
import '../../../data/models/activity_models.dart';
import '../../../data/models/home_models.dart';
import '../../auth_screens/providers/auth_provider.dart';

/// Top-level tabs on `ActivityScreen`, mapped cleanly to `/api/v1/activity?type=...`.
enum ActivityFeedTab {
  all,
  appointments,
  queue;

  bool get isAll => this == ActivityFeedTab.all;
  bool get isAppointments => this == ActivityFeedTab.appointments;
  bool get isQueue => this == ActivityFeedTab.queue;

  ActivityType? get apiType {
    switch (this) {
      case ActivityFeedTab.all:
        return null;
      case ActivityFeedTab.appointments:
        return ActivityType.appointment;
      case ActivityFeedTab.queue:
        return ActivityType.queue;
    }
  }
}

/// Separate tab enum for the dedicated `MyAppointmentsScreen` (`Upcoming` / `Past`).
enum MyAppointmentsTab {
  upcoming,
  past;

  bool get isUpcoming => this == MyAppointmentsTab.upcoming;
  bool get isPast => this == MyAppointmentsTab.past;
}

class MyAppointmentsTabNotifier extends Notifier<MyAppointmentsTab> {
  @override
  MyAppointmentsTab build() {
    ref.listen<AuthState>(authControllerProvider, (previous, next) {
      if (previous?.isAuthenticated == true && !next.isAuthenticated) {
        state = MyAppointmentsTab.upcoming;
      }
    });
    return MyAppointmentsTab.upcoming;
  }

  void selectTab(MyAppointmentsTab tab) {
    state = tab;
  }
}

final myAppointmentsTabProvider =
    NotifierProvider<MyAppointmentsTabNotifier, MyAppointmentsTab>(
  MyAppointmentsTabNotifier.new,
);

/// State for the unified customer activity feed (`GET /api/v1/activity`).
class ActivityFeedState {
  final List<CustomerActivityItemDto> items;
  final PaginationMeta? pagination;
  final ActivityFeedFilter filter;
  final bool isLoading;
  final bool isLoadingMore;
  final bool hasLoadedOnce;
  final String? errorMessage;
  final String? refreshWarning;

  const ActivityFeedState({
    this.items = const [],
    this.pagination,
    this.filter = const ActivityFeedFilter(),
    this.isLoading = false,
    this.isLoadingMore = false,
    this.hasLoadedOnce = false,
    this.errorMessage,
    this.refreshWarning,
  });

  bool get hasNext => pagination?.hasNext ?? false;

  ActivityFeedTab get activeTab {
    switch (filter.type) {
      case null:
        return ActivityFeedTab.all;
      case ActivityType.appointment:
        return ActivityFeedTab.appointments;
      case ActivityType.queue:
        return ActivityFeedTab.queue;
    }
  }

  ActivityFeedState copyWith({
    List<CustomerActivityItemDto>? items,
    PaginationMeta? pagination,
    bool clearPagination = false,
    ActivityFeedFilter? filter,
    bool? isLoading,
    bool? isLoadingMore,
    bool? hasLoadedOnce,
    String? errorMessage,
    bool clearError = false,
    String? refreshWarning,
    bool clearRefreshWarning = false,
  }) {
    return ActivityFeedState(
      items: items ?? this.items,
      pagination: clearPagination ? null : (pagination ?? this.pagination),
      filter: filter ?? this.filter,
      isLoading: isLoading ?? this.isLoading,
      isLoadingMore: isLoadingMore ?? this.isLoadingMore,
      hasLoadedOnce: hasLoadedOnce ?? this.hasLoadedOnce,
      errorMessage: clearError ? null : (errorMessage ?? this.errorMessage),
      refreshWarning:
          clearRefreshWarning ? null : (refreshWarning ?? this.refreshWarning),
    );
  }
}

/// Manages unified activity pagination, filters, refresh, and logout cleanup.
class ActivityController extends Notifier<ActivityFeedState> {
  Future<void>? _inFlightPage1;
  ActivityFeedFilter? _inFlightFilter;
  int _generation = 0;

  @override
  ActivityFeedState build() {
    ref.listen<AuthState>(authControllerProvider, (previous, next) {
      if (previous?.isAuthenticated == true && !next.isAuthenticated) {
        _generation++;
        _inFlightPage1 = null;
        _inFlightFilter = null;
        state = const ActivityFeedState();
      } else if (previous?.isAuthenticated != true &&
          next.isAuthenticated &&
          state.hasLoadedOnce) {
        load(forceRefresh: true);
      }
    });
    return const ActivityFeedState();
  }

  Future<void> ensureLoaded() {
    if (state.hasLoadedOnce || state.isLoading) {
      return _inFlightPage1 ?? Future.value();
    }
    return load();
  }

  Future<void> load({bool forceRefresh = false}) {
    final targetFilter = state.filter;
    if (_inFlightPage1 != null &&
        !forceRefresh &&
        _inFlightFilter == targetFilter) {
      return _inFlightPage1!;
    }

    final gen = ++_generation;
    final future = _executePage1(targetFilter, gen);
    _inFlightPage1 = future;
    _inFlightFilter = targetFilter;
    future.whenComplete(() {
      if (identical(_inFlightPage1, future)) {
        _inFlightPage1 = null;
        _inFlightFilter = null;
      }
    });
    return future;
  }

  Future<void> _executePage1(
    ActivityFeedFilter filterSnapshot,
    int gen,
  ) async {
    if (!ref.read(authControllerProvider).isAuthenticated) {
      state = ActivityFeedState(filter: filterSnapshot, hasLoadedOnce: true);
      return;
    }

    state = state.copyWith(
      isLoading: true,
      isLoadingMore: false,
      clearError: true,
      clearRefreshWarning: true,
    );

    try {
      final result = await ref.read(activityRepositoryProvider).getActivityFeed(
            page: 1,
            limit: 20,
            filter: filterSnapshot,
          );
      if (gen != _generation) return;

      state = ActivityFeedState(
        items: result.items,
        pagination: result.pagination,
        filter: filterSnapshot,
        isLoading: false,
        isLoadingMore: false,
        hasLoadedOnce: true,
      );
    } on ApiException catch (error) {
      if (gen != _generation) return;
      state = state.copyWith(
        isLoading: false,
        hasLoadedOnce: true,
        errorMessage: state.items.isEmpty ? error.message : null,
        refreshWarning: state.items.isNotEmpty ? error.message : null,
      );
    } catch (_) {
      if (gen != _generation) return;
      const fallback = 'Unable to load activity right now. Please try again.';
      state = state.copyWith(
        isLoading: false,
        hasLoadedOnce: true,
        errorMessage: state.items.isEmpty ? fallback : null,
        refreshWarning: state.items.isNotEmpty ? fallback : null,
      );
    }
  }

  Future<void> loadMore() async {
    if (!ref.read(authControllerProvider).isAuthenticated) return;
    if (state.isLoading || state.isLoadingMore || !state.hasNext) return;

    final gen = _generation;
    final filterSnapshot = state.filter;
    final nextPage = (state.pagination?.page ?? 1) + 1;
    final pageSize = state.pagination?.limit ?? 20;

    state = state.copyWith(
      isLoadingMore: true,
      clearRefreshWarning: true,
    );

    try {
      final result = await ref.read(activityRepositoryProvider).getActivityFeed(
            page: nextPage,
            limit: pageSize,
            filter: filterSnapshot,
          );
      if (gen != _generation) return;

      final existingIds = state.items.map((item) => item.activityId).toSet();
      final merged = <CustomerActivityItemDto>[
        ...state.items,
        ...result.items.where((item) => !existingIds.contains(item.activityId)),
      ];

      state = state.copyWith(
        items: merged,
        pagination: result.pagination,
        isLoadingMore: false,
      );
    } on ApiException catch (error) {
      if (gen != _generation) return;
      state = state.copyWith(
        isLoadingMore: false,
        refreshWarning: error.message,
      );
    } catch (_) {
      if (gen != _generation) return;
      state = state.copyWith(
        isLoadingMore: false,
        refreshWarning: 'Unable to load more activity items.',
      );
    }
  }

  Future<void> selectTab(ActivityFeedTab tab) {
    final targetType = tab.apiType;
    final currentStatus = state.filter.status;
    final keepStatus =
        currentStatus != null && currentStatus.supportsType(targetType);

    final nextFilter = state.filter.copyWith(
      type: targetType,
      clearType: targetType == null,
      status: keepStatus ? currentStatus : null,
      clearStatus: !keepStatus,
    );

    return _applyFilter(nextFilter);
  }

  Future<void> selectStatus(ActivityStatusFilter? status) {
    if (status != null && !status.supportsType(state.filter.type)) {
      return Future.value();
    }
    final nextFilter = state.filter.copyWith(
      status: status,
      clearStatus: status == null,
    );
    return _applyFilter(nextFilter);
  }

  Future<void> setDateRange({
    String? fromDate,
    String? toDate,
  }) {
    final normalizedFrom =
        (fromDate != null && fromDate.trim().isNotEmpty) ? fromDate.trim() : null;
    final normalizedTo =
        (toDate != null && toDate.trim().isNotEmpty) ? toDate.trim() : null;

    if (!ActivityFeedFilter.isValidDateRange(normalizedFrom, normalizedTo)) {
      state = state.copyWith(
        refreshWarning: 'Start date must be on or before end date.',
      );
      return Future.value();
    }

    final nextFilter = state.filter.copyWith(
      fromDate: normalizedFrom,
      clearFromDate: normalizedFrom == null,
      toDate: normalizedTo,
      clearToDate: normalizedTo == null,
    );
    return _applyFilter(nextFilter);
  }

  Future<void> clearFilters({bool keepTypeTab = false}) {
    final nextFilter = keepTypeTab
        ? ActivityFeedFilter(type: state.filter.type)
        : const ActivityFeedFilter();
    return _applyFilter(nextFilter);
  }

  void clearWarning() {
    if (state.refreshWarning != null) {
      state = state.copyWith(clearRefreshWarning: true);
    }
  }

  Future<void> _applyFilter(ActivityFeedFilter nextFilter) {
    if (state.filter == nextFilter && state.hasLoadedOnce) {
      return Future.value();
    }

    _generation++;
    _inFlightPage1 = null;
    _inFlightFilter = null;

    state = ActivityFeedState(
      items: const [],
      pagination: null,
      filter: nextFilter,
      isLoading: ref.read(authControllerProvider).isAuthenticated,
      isLoadingMore: false,
      hasLoadedOnce: state.hasLoadedOnce,
      errorMessage: null,
      refreshWarning: null,
    );

    return load(forceRefresh: true);
  }
}

final activityControllerProvider =
    NotifierProvider<ActivityController, ActivityFeedState>(
  ActivityController.new,
);

/// Resolves an authenticated customer activity detail payload by typed `activityId`.
final activityDetailProvider = FutureProvider.autoDispose
    .family<CustomerActivityDetailDto, String>((ref, activityId) {
  final isAuthenticated = ref.watch(
    authControllerProvider.select((s) => s.isAuthenticated),
  );
  if (!isAuthenticated) {
    throw const ApiException(
      statusCode: 401,
      code: 'UNAUTHORIZED',
      message: 'Authentication required. Please log in.',
    );
  }
  return ref.read(activityRepositoryProvider).getActivityDetail(activityId);
});
