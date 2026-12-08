import 'package:flutter/foundation.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:uuid/uuid.dart';
import '../../../core/network/api_exception.dart';
import '../../../core/providers/core_providers.dart';
import '../../../core/utils/branch_time.dart';
import '../../../data/models/appointment_models.dart';
import '../../../data/models/home_models.dart';
import '../../activity_screen/providers/activity_provider.dart';
import '../../auth_screens/providers/auth_provider.dart';
import '../../home_screen/providers/home_provider.dart';

/// Configurable UUID generator for appointment booking idempotency keys.
final appointmentUuidGeneratorProvider = Provider<String Function()>(
  (ref) => const Uuid().v4,
);

/// Order-preserving, entity-isolated key for public slot queries.
@immutable
class SlotQueryKey {
  final String branchId;
  final String date; // YYYY-MM-DD in branch timezone
  final List<String> branchServiceIds;

  SlotQueryKey({
    required this.branchId,
    required this.date,
    required List<String> branchServiceIds,
  }) : branchServiceIds = List.unmodifiable(branchServiceIds);

  @override
  bool operator ==(Object other) {
    if (identical(this, other)) return true;
    if (other is! SlotQueryKey) return false;
    return other.branchId == branchId &&
        other.date == date &&
        listEquals(other.branchServiceIds, branchServiceIds);
  }

  @override
  int get hashCode =>
      Object.hash(branchId, date, Object.hashAll(branchServiceIds));
}

/// Public appointment slots isolated by branchId + branch-local date + ordered services.
final appointmentSlotsProvider =
    FutureProvider.autoDispose.family<AppointmentAvailabilityDto, SlotQueryKey>(
  (ref, key) {
    return ref.read(appointmentRepositoryProvider).getAvailableSlots(
          branchId: key.branchId,
          date: key.date,
          branchServiceIds: key.branchServiceIds,
        );
  },
);

/// Standalone customer upcoming appointment (`GET /api/v1/appointments/me/upcoming`).
class UpcomingAppointmentController
    extends AsyncNotifier<UpcomingAppointmentSummaryDto?> {
  @override
  Future<UpcomingAppointmentSummaryDto?> build() async {
    ref.listen<AuthState>(authControllerProvider, (previous, next) {
      if (previous?.isAuthenticated == true && !next.isAuthenticated) {
        state = const AsyncData(null);
      } else if (previous?.isAuthenticated != true && next.isAuthenticated) {
        refresh();
      }
    });

    if (!ref.read(authControllerProvider).isAuthenticated) {
      return null;
    }
    return ref.read(appointmentRepositoryProvider).getUpcomingAppointment();
  }

  Future<void> refresh() async {
    if (!ref.read(authControllerProvider).isAuthenticated) {
      state = const AsyncData(null);
      return;
    }
    state = const AsyncLoading();
    state = await AsyncValue.guard(
      () => ref.read(appointmentRepositoryProvider).getUpcomingAppointment(),
    );
  }
}

final upcomingAppointmentControllerProvider = AsyncNotifierProvider<
    UpcomingAppointmentController, UpcomingAppointmentSummaryDto?>(
  UpcomingAppointmentController.new,
);

/// Shared pagination state for customer upcoming list and history lists.
class AppointmentListState {
  final List<CustomerAppointmentDto> items;
  final PaginationMeta? pagination;
  final bool isLoading;
  final bool isLoadingMore;
  final bool hasLoadedOnce;
  final String? errorMessage;

  const AppointmentListState({
    this.items = const [],
    this.pagination,
    this.isLoading = false,
    this.isLoadingMore = false,
    this.hasLoadedOnce = false,
    this.errorMessage,
  });

  bool get hasNext => pagination?.hasNext ?? false;

  AppointmentListState copyWith({
    List<CustomerAppointmentDto>? items,
    PaginationMeta? pagination,
    bool clearPagination = false,
    bool? isLoading,
    bool? isLoadingMore,
    bool? hasLoadedOnce,
    String? errorMessage,
    bool clearError = false,
  }) {
    return AppointmentListState(
      items: items ?? this.items,
      pagination: clearPagination ? null : (pagination ?? this.pagination),
      isLoading: isLoading ?? this.isLoading,
      isLoadingMore: isLoadingMore ?? this.isLoadingMore,
      hasLoadedOnce: hasLoadedOnce ?? this.hasLoadedOnce,
      errorMessage: clearError ? null : (errorMessage ?? this.errorMessage),
    );
  }
}

abstract class _BaseAppointmentListController
    extends Notifier<AppointmentListState> {
  Future<void>? _inFlightLoad;
  int _generation = 0;

  Future<PaginatedAppointmentsDto> fetchPage(int page, int limit);

  @override
  AppointmentListState build() {
    ref.listen<AuthState>(authControllerProvider, (previous, next) {
      if (previous?.isAuthenticated == true && !next.isAuthenticated) {
        _generation++;
        _inFlightLoad = null;
        state = const AppointmentListState();
      } else if (previous?.isAuthenticated != true &&
          next.isAuthenticated &&
          state.hasLoadedOnce) {
        load(forceRefresh: true);
      }
    });
    return const AppointmentListState();
  }

  Future<void> ensureLoaded() {
    if (state.hasLoadedOnce || state.isLoading) {
      return _inFlightLoad ?? Future.value();
    }
    return load();
  }

  Future<void> load({bool forceRefresh = false}) {
    if (_inFlightLoad != null && !forceRefresh) {
      return _inFlightLoad!;
    }
    final gen = ++_generation;
    final future = _executePage1(gen);
    _inFlightLoad = future;
    future.whenComplete(() {
      if (identical(_inFlightLoad, future)) {
        _inFlightLoad = null;
      }
    });
    return future;
  }

  Future<void> _executePage1(int gen) async {
    if (!ref.read(authControllerProvider).isAuthenticated) {
      state = const AppointmentListState(hasLoadedOnce: true);
      return;
    }

    state = state.copyWith(isLoading: true, clearError: true);

    try {
      final result = await fetchPage(1, 20);
      if (gen != _generation) return;
      state = AppointmentListState(
        items: result.items,
        pagination: result.pagination,
        isLoading: false,
        hasLoadedOnce: true,
      );
    } on ApiException catch (error) {
      if (gen != _generation) return;
      state = state.copyWith(
        isLoading: false,
        hasLoadedOnce: true,
        errorMessage: error.message,
      );
    } catch (_) {
      if (gen != _generation) return;
      state = state.copyWith(
        isLoading: false,
        hasLoadedOnce: true,
        errorMessage: 'Unable to load appointments. Please try again.',
      );
    }
  }

  Future<void> loadMore() async {
    if (!ref.read(authControllerProvider).isAuthenticated) return;
    if (state.isLoading || state.isLoadingMore || !state.hasNext) return;

    final gen = _generation;
    final nextPage = (state.pagination?.page ?? 1) + 1;
    state = state.copyWith(isLoadingMore: true, clearError: true);

    try {
      final result = await fetchPage(nextPage, state.pagination?.limit ?? 20);
      if (gen != _generation) return;
      state = state.copyWith(
        items: [...state.items, ...result.items],
        pagination: result.pagination,
        isLoadingMore: false,
      );
    } on ApiException catch (error) {
      if (gen != _generation) return;
      state = state.copyWith(
        isLoadingMore: false,
        errorMessage: error.message,
      );
    } catch (_) {
      if (gen != _generation) return;
      state = state.copyWith(
        isLoadingMore: false,
        errorMessage: 'Unable to load more appointments.',
      );
    }
  }
}

class MyAppointmentsController extends _BaseAppointmentListController {
  @override
  Future<PaginatedAppointmentsDto> fetchPage(int page, int limit) {
    return ref
        .read(appointmentRepositoryProvider)
        .getMyAppointments(page: page, limit: limit);
  }
}

final myAppointmentsControllerProvider =
    NotifierProvider<MyAppointmentsController, AppointmentListState>(
  MyAppointmentsController.new,
);

class AppointmentHistoryController extends _BaseAppointmentListController {
  @override
  Future<PaginatedAppointmentsDto> fetchPage(int page, int limit) {
    return ref
        .read(appointmentRepositoryProvider)
        .getMyAppointmentHistory(page: page, limit: limit);
  }
}

final appointmentHistoryControllerProvider =
    NotifierProvider<AppointmentHistoryController, AppointmentListState>(
  AppointmentHistoryController.new,
);

Future<void> _refreshCustomerAppointmentViews(Ref ref) async {
  final futures = <Future<void>>[];

  if (ref.read(myAppointmentsControllerProvider).hasLoadedOnce) {
    futures.add(
      ref.read(myAppointmentsControllerProvider.notifier).load(forceRefresh: true),
    );
  }
  if (ref.read(appointmentHistoryControllerProvider).hasLoadedOnce) {
    futures.add(
      ref
          .read(appointmentHistoryControllerProvider.notifier)
          .load(forceRefresh: true),
    );
  }
  if (ref.read(upcomingAppointmentControllerProvider).hasValue) {
    futures.add(ref.read(upcomingAppointmentControllerProvider.notifier).refresh());
  }
  if (ref.read(homeControllerProvider).hasLoadedOnce) {
    futures.add(
      ref
          .read(homeControllerProvider.notifier)
          .loadHome(forceRefresh: true, skipLocationCheck: true),
    );
  }
  if (ref.read(activityControllerProvider).hasLoadedOnce) {
    futures.add(
      ref.read(activityControllerProvider.notifier).load(forceRefresh: true),
    );
  }

  await Future.wait(futures);
}

/// Entity-isolated appointment booking state keyed by branchId.
class AppointmentBookingState {
  final bool isBooking;
  final String? pendingIdempotencyKey;
  final String? pendingFingerprint;
  final String? errorMessage;
  final BookAppointmentResponseDto? bookedResponse;

  const AppointmentBookingState({
    this.isBooking = false,
    this.pendingIdempotencyKey,
    this.pendingFingerprint,
    this.errorMessage,
    this.bookedResponse,
  });

  AppointmentBookingState copyWith({
    bool? isBooking,
    String? pendingIdempotencyKey,
    bool clearPendingIdempotencyKey = false,
    String? pendingFingerprint,
    bool clearPendingFingerprint = false,
    String? errorMessage,
    bool clearError = false,
    BookAppointmentResponseDto? bookedResponse,
  }) {
    return AppointmentBookingState(
      isBooking: isBooking ?? this.isBooking,
      pendingIdempotencyKey: clearPendingIdempotencyKey
          ? null
          : (pendingIdempotencyKey ?? this.pendingIdempotencyKey),
      pendingFingerprint: clearPendingFingerprint
          ? null
          : (pendingFingerprint ?? this.pendingFingerprint),
      errorMessage: clearError ? null : (errorMessage ?? this.errorMessage),
      bookedResponse: bookedResponse ?? this.bookedResponse,
    );
  }
}

class AppointmentBookingController
    extends AutoDisposeFamilyNotifier<AppointmentBookingState, String> {
  bool _isDisposed = false;

  @override
  AppointmentBookingState build(String arg) {
    _isDisposed = false;
    ref.listen<AuthState>(authControllerProvider, (previous, next) {
      if (previous?.isAuthenticated == true && !next.isAuthenticated) {
        if (!_isDisposed) {
          state = const AppointmentBookingState();
        }
      }
    });
    ref.onDispose(() => _isDisposed = true);
    return const AppointmentBookingState();
  }

  void clearError() {
    if (state.errorMessage != null) {
      state = state.copyWith(clearError: true);
    }
  }

  void invalidatePendingKey() {
    if (state.pendingIdempotencyKey != null || state.pendingFingerprint != null) {
      state = state.copyWith(
        clearPendingIdempotencyKey: true,
        clearPendingFingerprint: true,
      );
    }
  }

  Future<BookAppointmentResponseDto?> book({
    required List<String> orderedBranchServiceIds,
    required DateTime scheduledStartUtc,
    required String? branchTimezone,
  }) async {
    if (_isDisposed || state.isBooking) return null;

    if (!ref.read(authControllerProvider).isAuthenticated) {
      state = state.copyWith(
        errorMessage: 'Please log in to book an appointment.',
      );
      return null;
    }

    if (orderedBranchServiceIds.isEmpty) {
      state = state.copyWith(
        errorMessage: 'Please select at least one service.',
      );
      return null;
    }

    final scheduledStartIso = BranchTimeHelper.formatIsoWithOffset(
      scheduledStartUtc,
      branchTimezone,
    );
    final fingerprint =
        '$arg:${orderedBranchServiceIds.join(',')}:$scheduledStartIso';
    final reuseKey = state.pendingFingerprint == fingerprint &&
        state.pendingIdempotencyKey != null;
    final idempotencyKey = reuseKey
        ? state.pendingIdempotencyKey!
        : ref.read(appointmentUuidGeneratorProvider)();

    state = state.copyWith(
      isBooking: true,
      pendingIdempotencyKey: idempotencyKey,
      pendingFingerprint: fingerprint,
      clearError: true,
    );

    try {
      final result = await ref.read(appointmentRepositoryProvider).bookAppointment(
            branchId: arg,
            branchServiceIds: orderedBranchServiceIds,
            scheduledStartIso: scheduledStartIso,
            idempotencyKey: idempotencyKey,
          );
      if (_isDisposed) return result;

      state = state.copyWith(
        isBooking: false,
        bookedResponse: result,
        clearPendingIdempotencyKey: true,
        clearPendingFingerprint: true,
        clearError: true,
      );

      final dateStr = BranchTimeHelper.toCalendarDate(
        scheduledStartUtc,
        branchTimezone,
      );
      ref.invalidate(
        appointmentSlotsProvider(
          SlotQueryKey(
            branchId: arg,
            date: dateStr,
            branchServiceIds: orderedBranchServiceIds,
          ),
        ),
      );
      await _refreshCustomerAppointmentViews(ref);
      return result;
    } on ApiException catch (error) {
      if (_isDisposed) return null;
      final keepKey = error.isUncertainOutcome;
      state = state.copyWith(
        isBooking: false,
        errorMessage: error.message,
        clearPendingIdempotencyKey: !keepKey,
        clearPendingFingerprint: !keepKey,
      );
      return null;
    } catch (_) {
      if (_isDisposed) return null;
      state = state.copyWith(
        isBooking: false,
        errorMessage: 'Unable to complete booking. Please try again.',
        clearPendingIdempotencyKey: true,
        clearPendingFingerprint: true,
      );
      return null;
    }
  }
}

final appointmentBookingControllerProvider = AutoDisposeNotifierProviderFamily<
    AppointmentBookingController, AppointmentBookingState, String>(
  AppointmentBookingController.new,
);

/// Entity-isolated appointment detail, cancellation, and rescheduling controller.
class AppointmentDetailState {
  final CustomerAppointmentDto? appointment;
  final bool isLoading;
  final bool isMutating;
  final String? errorMessage;
  final String? mutationError;

  const AppointmentDetailState({
    this.appointment,
    this.isLoading = false,
    this.isMutating = false,
    this.errorMessage,
    this.mutationError,
  });

  AppointmentDetailState copyWith({
    CustomerAppointmentDto? appointment,
    bool clearAppointment = false,
    bool? isLoading,
    bool? isMutating,
    String? errorMessage,
    bool clearError = false,
    String? mutationError,
    bool clearMutationError = false,
  }) {
    return AppointmentDetailState(
      appointment:
          clearAppointment ? null : (appointment ?? this.appointment),
      isLoading: isLoading ?? this.isLoading,
      isMutating: isMutating ?? this.isMutating,
      errorMessage: clearError ? null : (errorMessage ?? this.errorMessage),
      mutationError:
          clearMutationError ? null : (mutationError ?? this.mutationError),
    );
  }
}

class AppointmentDetailController
    extends AutoDisposeFamilyNotifier<AppointmentDetailState, String> {
  Future<void>? _inFlightFetch;
  bool _isDisposed = false;

  @override
  AppointmentDetailState build(String arg) {
    _isDisposed = false;

    ref.listen<AuthState>(authControllerProvider, (previous, next) {
      if (previous?.isAuthenticated == true && !next.isAuthenticated) {
        _inFlightFetch = null;
        if (!_isDisposed) {
          state = const AppointmentDetailState();
        }
      } else if (previous?.isAuthenticated != true && next.isAuthenticated) {
        loadDetail();
      }
    });

    ref.onDispose(() {
      _isDisposed = true;
    });

    Future.microtask(() {
      if (!_isDisposed && ref.read(authControllerProvider).isAuthenticated) {
        loadDetail();
      }
    });

    return const AppointmentDetailState();
  }

  Future<void> loadDetail({bool forceRefresh = false}) {
    if (_isDisposed) return Future.value();
    if (!ref.read(authControllerProvider).isAuthenticated) {
      return Future.value();
    }
    if (_inFlightFetch != null && !forceRefresh) {
      return _inFlightFetch!;
    }
    final future = _executeFetch();
    _inFlightFetch = future;
    future.whenComplete(() {
      if (identical(_inFlightFetch, future)) {
        _inFlightFetch = null;
      }
    });
    return future;
  }

  Future<void> _executeFetch() async {
    if (_isDisposed) return;
    if (state.appointment == null) {
      state = state.copyWith(isLoading: true, clearError: true);
    }

    try {
      final detail = await ref
          .read(appointmentRepositoryProvider)
          .getAppointmentDetail(arg);
      if (_isDisposed) return;
      state = AppointmentDetailState(
        appointment: detail,
        isLoading: false,
        isMutating: state.isMutating,
      );
    } on ApiException catch (error) {
      if (_isDisposed) return;
      state = state.copyWith(
        isLoading: false,
        errorMessage: error.message,
      );
    } catch (_) {
      if (_isDisposed) return;
      state = state.copyWith(
        isLoading: false,
        errorMessage: 'Unable to load appointment details.',
      );
    }
  }

  Future<CustomerAppointmentDto?> cancel({
    String? reason,
    String? notes,
  }) async {
    if (_isDisposed || state.isMutating) return null;

    state = state.copyWith(isMutating: true, clearMutationError: true);
    try {
      final updated = await ref
          .read(appointmentRepositoryProvider)
          .cancelAppointment(
            appointmentId: arg,
            reason: reason,
            notes: notes,
          );
      if (_isDisposed) return updated;

      state = AppointmentDetailState(
        appointment: updated,
        isLoading: false,
        isMutating: false,
      );
      await _refreshCustomerAppointmentViews(ref);
      return updated;
    } on ApiException catch (error) {
      if (_isDisposed) return null;
      state = state.copyWith(
        isMutating: false,
        mutationError: error.message,
      );
      return null;
    } catch (_) {
      if (_isDisposed) return null;
      state = state.copyWith(
        isMutating: false,
        mutationError: 'Unable to cancel appointment. Please try again.',
      );
      return null;
    }
  }

  Future<CustomerAppointmentDto?> reschedule({
    required DateTime scheduledStartUtc,
    required String? branchTimezone,
  }) async {
    if (_isDisposed || state.isMutating) return null;

    state = state.copyWith(isMutating: true, clearMutationError: true);
    final scheduledStartIso = BranchTimeHelper.formatIsoWithOffset(
      scheduledStartUtc,
      branchTimezone,
    );

    try {
      final updated = await ref
          .read(appointmentRepositoryProvider)
          .rescheduleAppointment(
            appointmentId: arg,
            scheduledStartIso: scheduledStartIso,
          );
      if (_isDisposed) return updated;

      state = AppointmentDetailState(
        appointment: updated,
        isLoading: false,
        isMutating: false,
      );
      final dateStr = BranchTimeHelper.toCalendarDate(
        scheduledStartUtc,
        branchTimezone,
      );
      ref.invalidate(
        appointmentSlotsProvider(
          SlotQueryKey(
            branchId: updated.branch.id,
            date: dateStr,
            branchServiceIds: updated.orderedBranchServiceIds,
          ),
        ),
      );
      await _refreshCustomerAppointmentViews(ref);
      return updated;
    } on ApiException catch (error) {
      if (_isDisposed) return null;
      state = state.copyWith(
        isMutating: false,
        mutationError: error.message,
      );
      return null;
    } catch (_) {
      if (_isDisposed) return null;
      state = state.copyWith(
        isMutating: false,
        mutationError: 'Unable to reschedule appointment. Please try again.',
      );
      return null;
    }
  }
}

final appointmentDetailProvider = AutoDisposeNotifierProviderFamily<
    AppointmentDetailController, AppointmentDetailState, String>(
  AppointmentDetailController.new,
);
