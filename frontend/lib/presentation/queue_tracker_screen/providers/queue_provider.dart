import 'dart:async';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:uuid/uuid.dart';
import '../../../core/network/api_exception.dart';
import '../../../core/providers/core_providers.dart';
import '../../../data/models/home_models.dart';
import '../../../data/models/queue_models.dart';
import '../../activity_screen/providers/activity_provider.dart';
import '../../auth_screens/providers/auth_provider.dart';
import '../../home_screen/providers/home_provider.dart';

/// Configurable polling interval for active queue entry tracking.
final queuePollingIntervalProvider = Provider<Duration>(
  (ref) => const Duration(seconds: 7),
);

/// Configurable UUID generator for queue submission idempotency keys.
final queueUuidGeneratorProvider = Provider<String Function()>(
  (ref) => const Uuid().v4,
);

/// Entity-isolated public branch queue state keyed by branchId.
final branchQueueInfoProvider =
    FutureProvider.autoDispose.family<BranchQueueInfoDto, String>(
  (ref, branchId) {
    return ref.read(queueRepositoryProvider).getBranchQueueInfo(branchId);
  },
);

/// Active customer queue entries state (`GET /api/v1/queues/me/active`).
class ActiveQueuesState {
  final List<CustomerQueueEntryDto> items;
  final bool isLoading;
  final bool hasLoadedOnce;
  final String? errorMessage;

  const ActiveQueuesState({
    this.items = const [],
    this.isLoading = false,
    this.hasLoadedOnce = false,
    this.errorMessage,
  });

  ActiveQueuesState copyWith({
    List<CustomerQueueEntryDto>? items,
    bool? isLoading,
    bool? hasLoadedOnce,
    String? errorMessage,
    bool clearError = false,
  }) {
    return ActiveQueuesState(
      items: items ?? this.items,
      isLoading: isLoading ?? this.isLoading,
      hasLoadedOnce: hasLoadedOnce ?? this.hasLoadedOnce,
      errorMessage: clearError ? null : (errorMessage ?? this.errorMessage),
    );
  }
}

class ActiveQueuesController extends Notifier<ActiveQueuesState> {
  Future<void>? _inFlightLoad;
  int _generation = 0;

  @override
  ActiveQueuesState build() {
    ref.listen<AuthState>(authControllerProvider, (previous, next) {
      if (previous?.isAuthenticated == true && !next.isAuthenticated) {
        _generation++;
        _inFlightLoad = null;
        state = const ActiveQueuesState();
      }
    });
    return const ActiveQueuesState();
  }

  Future<void> ensureLoaded() {
    if (state.hasLoadedOnce || state.isLoading) {
      return _inFlightLoad ?? Future.value();
    }
    return loadActiveQueues();
  }

  Future<void> loadActiveQueues({bool forceRefresh = false}) {
    if (_inFlightLoad != null && !forceRefresh) {
      return _inFlightLoad!;
    }
    final gen = ++_generation;
    final future = _executeLoad(gen);
    _inFlightLoad = future;
    future.whenComplete(() {
      if (identical(_inFlightLoad, future)) {
        _inFlightLoad = null;
      }
    });
    return future;
  }

  Future<void> _executeLoad(int gen) async {
    if (!ref.read(authControllerProvider).isAuthenticated) {
      state = const ActiveQueuesState(hasLoadedOnce: true);
      return;
    }

    state = state.copyWith(isLoading: true, clearError: true);

    try {
      final items =
          await ref.read(queueRepositoryProvider).getActiveQueueEntries();
      if (gen != _generation) return;
      state = ActiveQueuesState(
        items: items,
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
        errorMessage: 'Unable to load active queue entries. Please try again.',
      );
    }
  }
}

final activeQueuesControllerProvider =
    NotifierProvider<ActiveQueuesController, ActiveQueuesState>(
  ActiveQueuesController.new,
);

/// Paginated customer queue history state (`GET /api/v1/queues/me/history`).
class QueueHistoryState {
  final List<CustomerQueueEntryDto> items;
  final PaginationMeta? pagination;
  final bool isLoading;
  final bool isLoadingMore;
  final bool hasLoadedOnce;
  final String? errorMessage;

  const QueueHistoryState({
    this.items = const [],
    this.pagination,
    this.isLoading = false,
    this.isLoadingMore = false,
    this.hasLoadedOnce = false,
    this.errorMessage,
  });

  bool get hasNext => pagination?.hasNext ?? false;

  QueueHistoryState copyWith({
    List<CustomerQueueEntryDto>? items,
    PaginationMeta? pagination,
    bool clearPagination = false,
    bool? isLoading,
    bool? isLoadingMore,
    bool? hasLoadedOnce,
    String? errorMessage,
    bool clearError = false,
  }) {
    return QueueHistoryState(
      items: items ?? this.items,
      pagination: clearPagination ? null : (pagination ?? this.pagination),
      isLoading: isLoading ?? this.isLoading,
      isLoadingMore: isLoadingMore ?? this.isLoadingMore,
      hasLoadedOnce: hasLoadedOnce ?? this.hasLoadedOnce,
      errorMessage: clearError ? null : (errorMessage ?? this.errorMessage),
    );
  }
}

class QueueHistoryController extends Notifier<QueueHistoryState> {
  Future<void>? _inFlightLoad;
  int _generation = 0;

  @override
  QueueHistoryState build() {
    ref.listen<AuthState>(authControllerProvider, (previous, next) {
      if (previous?.isAuthenticated == true && !next.isAuthenticated) {
        _generation++;
        _inFlightLoad = null;
        state = const QueueHistoryState();
      }
    });
    return const QueueHistoryState();
  }

  Future<void> ensureLoaded() {
    if (state.hasLoadedOnce || state.isLoading) {
      return _inFlightLoad ?? Future.value();
    }
    return loadHistory();
  }

  Future<void> loadHistory({bool forceRefresh = false}) {
    if (_inFlightLoad != null && !forceRefresh) {
      return _inFlightLoad!;
    }
    final gen = ++_generation;
    final future = _executeLoadPage1(gen);
    _inFlightLoad = future;
    future.whenComplete(() {
      if (identical(_inFlightLoad, future)) {
        _inFlightLoad = null;
      }
    });
    return future;
  }

  Future<void> _executeLoadPage1(int gen) async {
    if (!ref.read(authControllerProvider).isAuthenticated) {
      state = const QueueHistoryState(hasLoadedOnce: true);
      return;
    }

    state = state.copyWith(isLoading: true, clearError: true);

    try {
      final result = await ref
          .read(queueRepositoryProvider)
          .getQueueHistory(page: 1, limit: 20);
      if (gen != _generation) return;
      state = QueueHistoryState(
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
        errorMessage: 'Unable to load queue history. Please try again.',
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
      final result = await ref
          .read(queueRepositoryProvider)
          .getQueueHistory(page: nextPage, limit: state.pagination?.limit ?? 20);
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
        errorMessage: 'Unable to load more queue history.',
      );
    }
  }
}

final queueHistoryControllerProvider =
    NotifierProvider<QueueHistoryController, QueueHistoryState>(
  QueueHistoryController.new,
);

/// Entity-isolated queue entry detail, polling, and cancellation state.
class QueueEntryDetailState {
  final CustomerQueueEntryDto? entry;
  final bool isLoading;
  final bool isRefreshing;
  final bool isCancelling;
  final String? errorMessage;
  final String? refreshWarning;
  final String? cancelError;

  const QueueEntryDetailState({
    this.entry,
    this.isLoading = false,
    this.isRefreshing = false,
    this.isCancelling = false,
    this.errorMessage,
    this.refreshWarning,
    this.cancelError,
  });

  QueueEntryDetailState copyWith({
    CustomerQueueEntryDto? entry,
    bool clearEntry = false,
    bool? isLoading,
    bool? isRefreshing,
    bool? isCancelling,
    String? errorMessage,
    bool clearError = false,
    String? refreshWarning,
    bool clearRefreshWarning = false,
    String? cancelError,
    bool clearCancelError = false,
  }) {
    return QueueEntryDetailState(
      entry: clearEntry ? null : (entry ?? this.entry),
      isLoading: isLoading ?? this.isLoading,
      isRefreshing: isRefreshing ?? this.isRefreshing,
      isCancelling: isCancelling ?? this.isCancelling,
      errorMessage: clearError ? null : (errorMessage ?? this.errorMessage),
      refreshWarning:
          clearRefreshWarning ? null : (refreshWarning ?? this.refreshWarning),
      cancelError: clearCancelError ? null : (cancelError ?? this.cancelError),
    );
  }
}

class QueueEntryDetailController
    extends AutoDisposeFamilyNotifier<QueueEntryDetailState, String> {
  Timer? _pollingTimer;
  Future<void>? _inFlightFetch;
  bool _isDisposed = false;
  bool _isForeground = true;

  @override
  QueueEntryDetailState build(String arg) {
    _isDisposed = false;
    _isForeground = true;

    ref.listen<AuthState>(authControllerProvider, (previous, next) {
      if (previous?.isAuthenticated == true && !next.isAuthenticated) {
        _stopPolling();
        _inFlightFetch = null;
        if (!_isDisposed) {
          state = const QueueEntryDetailState();
        }
      } else if (previous?.isAuthenticated != true && next.isAuthenticated) {
        refresh();
      }
    });

    ref.onDispose(() {
      _isDisposed = true;
      _stopPolling();
    });

    Future.microtask(() {
      if (!_isDisposed && ref.read(authControllerProvider).isAuthenticated) {
        loadEntry();
      }
    });

    return const QueueEntryDetailState();
  }

  bool get isPollingActive => _pollingTimer?.isActive ?? false;

  void setForegroundActive(bool active) {
    if (_isDisposed) return;
    _isForeground = active;
    if (!active) {
      _stopPolling();
      return;
    }

    final current = state.entry;
    if (current == null || !current.status.isTerminal) {
      refresh(isPoll: current != null);
    }
  }

  Future<void> loadEntry() {
    return _fetch(isInitial: state.entry == null);
  }

  Future<void> refresh({bool isPoll = false}) {
    return _fetch(isInitial: state.entry == null, isPoll: isPoll);
  }

  Future<void> _fetch({required bool isInitial, bool isPoll = false}) {
    if (_isDisposed) return Future.value();
    if (!ref.read(authControllerProvider).isAuthenticated) {
      _stopPolling();
      return Future.value();
    }
    if (_inFlightFetch != null) {
      return _inFlightFetch!;
    }

    final future = _executeFetch(isInitial: isInitial, isPoll: isPoll);
    _inFlightFetch = future;
    future.whenComplete(() {
      if (identical(_inFlightFetch, future)) {
        _inFlightFetch = null;
      }
    });
    return future;
  }

  Future<void> _executeFetch({
    required bool isInitial,
    required bool isPoll,
  }) async {
    if (_isDisposed) return;

    if (state.entry == null) {
      state = state.copyWith(isLoading: true, clearError: true);
    } else if (!isPoll) {
      state = state.copyWith(isRefreshing: true, clearRefreshWarning: true);
    }

    try {
      final entry =
          await ref.read(queueRepositoryProvider).getQueueEntryDetail(arg);
      if (_isDisposed) return;

      state = QueueEntryDetailState(
        entry: entry,
        isLoading: false,
        isRefreshing: false,
        isCancelling: state.isCancelling,
      );

      if (entry.status.isTerminal) {
        _stopPolling();
      } else {
        _ensurePolling();
      }
    } on ApiException catch (error) {
      if (_isDisposed) return;
      if (state.entry == null) {
        state = state.copyWith(
          isLoading: false,
          isRefreshing: false,
          errorMessage: error.message,
        );
      } else {
        // Keep last valid entry data visible on transient refresh failures.
        state = state.copyWith(
          isLoading: false,
          isRefreshing: false,
          refreshWarning: error.message,
        );
      }
    } catch (_) {
      if (_isDisposed) return;
      if (state.entry == null) {
        state = state.copyWith(
          isLoading: false,
          isRefreshing: false,
          errorMessage: 'Unable to load queue entry details.',
        );
      } else {
        state = state.copyWith(
          isLoading: false,
          isRefreshing: false,
          refreshWarning: 'Could not refresh queue status right now.',
        );
      }
    }
  }

  void _ensurePolling() {
    if (_isDisposed || !_isForeground) return;
    if (!ref.read(authControllerProvider).isAuthenticated) return;
    if (state.entry?.status.isTerminal == true) {
      _stopPolling();
      return;
    }
    if (_pollingTimer != null && _pollingTimer!.isActive) return;

    final interval = ref.read(queuePollingIntervalProvider);
    _pollingTimer = Timer.periodic(interval, (_) {
      if (_isDisposed || !_isForeground) {
        _stopPolling();
        return;
      }
      if (state.entry?.status.isTerminal == true) {
        _stopPolling();
        return;
      }
      refresh(isPoll: true);
    });
  }

  void _stopPolling() {
    _pollingTimer?.cancel();
    _pollingTimer = null;
  }

  Future<QueueCancellationResultDto?> cancelEntry({String? reason}) async {
    if (_isDisposed || state.isCancelling) return null;
    final current = state.entry;
    if (current == null || !current.isCustomerCancellable) {
      return null;
    }

    state = state.copyWith(isCancelling: true, clearCancelError: true);

    try {
      final result = await ref
          .read(queueRepositoryProvider)
          .cancelQueueEntry(entryId: arg, reason: reason);
      if (_isDisposed) return result;

      _stopPolling();
      state = state.copyWith(isCancelling: false, clearCancelError: true);

      // Sync detail, active queues, history (if loaded), and Home dashboard.
      await Future.wait([
        refresh(),
        ref
            .read(activeQueuesControllerProvider.notifier)
            .loadActiveQueues(forceRefresh: true),
        if (ref.read(queueHistoryControllerProvider).hasLoadedOnce)
          ref
              .read(queueHistoryControllerProvider.notifier)
              .loadHistory(forceRefresh: true),
        if (ref.read(homeControllerProvider).hasLoadedOnce)
          ref
              .read(homeControllerProvider.notifier)
              .loadHome(forceRefresh: true, skipLocationCheck: true),
        if (ref.read(activityControllerProvider).hasLoadedOnce)
          ref.read(activityControllerProvider.notifier).load(forceRefresh: true),
      ]);

      return result;
    } on ApiException catch (error) {
      if (_isDisposed) return null;
      state = state.copyWith(
        isCancelling: false,
        cancelError: error.message,
      );
      if (error.code == 'INVALID_STATE_TRANSITION') {
        unawaited(refresh());
      }
      return null;
    } catch (_) {
      if (_isDisposed) return null;
      state = state.copyWith(
        isCancelling: false,
        cancelError: 'Unable to cancel queue entry. Please try again.',
      );
      return null;
    }
  }
}

final queueEntryDetailProvider = AutoDisposeNotifierProviderFamily<
    QueueEntryDetailController, QueueEntryDetailState, String>(
  QueueEntryDetailController.new,
);

/// Entity-isolated queue submission state keyed by branchId.
class QueueSubmissionState {
  final List<String> selectedServiceIds;
  final String? pendingIdempotencyKey;
  final String? pendingFingerprint;
  final bool isSubmitting;
  final String? errorMessage;
  final SubmitQueueEntryResponseDto? lastResult;

  const QueueSubmissionState({
    this.selectedServiceIds = const [],
    this.pendingIdempotencyKey,
    this.pendingFingerprint,
    this.isSubmitting = false,
    this.errorMessage,
    this.lastResult,
  });

  QueueSubmissionState copyWith({
    List<String>? selectedServiceIds,
    String? pendingIdempotencyKey,
    bool clearPendingIdempotencyKey = false,
    String? pendingFingerprint,
    bool clearPendingFingerprint = false,
    bool? isSubmitting,
    String? errorMessage,
    bool clearError = false,
    SubmitQueueEntryResponseDto? lastResult,
  }) {
    return QueueSubmissionState(
      selectedServiceIds: selectedServiceIds ?? this.selectedServiceIds,
      pendingIdempotencyKey: clearPendingIdempotencyKey
          ? null
          : (pendingIdempotencyKey ?? this.pendingIdempotencyKey),
      pendingFingerprint: clearPendingFingerprint
          ? null
          : (pendingFingerprint ?? this.pendingFingerprint),
      isSubmitting: isSubmitting ?? this.isSubmitting,
      errorMessage: clearError ? null : (errorMessage ?? this.errorMessage),
      lastResult: lastResult ?? this.lastResult,
    );
  }
}

class QueueSubmissionController
    extends AutoDisposeFamilyNotifier<QueueSubmissionState, String> {
  bool _isDisposed = false;

  @override
  QueueSubmissionState build(String arg) {
    _isDisposed = false;
    ref.listen<AuthState>(authControllerProvider, (previous, next) {
      if (previous?.isAuthenticated == true && !next.isAuthenticated) {
        if (!_isDisposed) {
          state = const QueueSubmissionState();
        }
      }
    });
    ref.onDispose(() {
      _isDisposed = true;
    });
    return const QueueSubmissionState();
  }

  void toggleService(String branchServiceId, {required bool isTaskModel}) {
    if (state.isSubmitting) return;

    final next = List<String>.from(state.selectedServiceIds);
    if (isTaskModel) {
      if (next.length == 1 && next.first == branchServiceId) {
        next.clear();
      } else {
        next
          ..clear()
          ..add(branchServiceId);
      }
    } else {
      if (next.contains(branchServiceId)) {
        next.remove(branchServiceId);
      } else {
        next.add(branchServiceId);
      }
    }

    // Payload changed -> clear any previous idempotency key for a genuinely new submission.
    state = state.copyWith(
      selectedServiceIds: List.unmodifiable(next),
      clearPendingIdempotencyKey: true,
      clearPendingFingerprint: true,
      clearError: true,
    );
  }

  void clearError() {
    if (state.errorMessage != null) {
      state = state.copyWith(clearError: true);
    }
  }

  Future<SubmitQueueEntryResponseDto?> submit({
    required bool isTaskModel,
  }) async {
    if (_isDisposed || state.isSubmitting) return null;

    if (!ref.read(authControllerProvider).isAuthenticated) {
      state = state.copyWith(
        errorMessage: 'Please log in to join the queue.',
      );
      return null;
    }

    final selected = state.selectedServiceIds;
    if (selected.isEmpty) {
      state = state.copyWith(
        errorMessage: 'Please select at least one service to join the queue.',
      );
      return null;
    }

    if (isTaskModel && selected.length != 1) {
      state = state.copyWith(
        errorMessage:
            'This branch accepts only one service per queue request.',
      );
      return null;
    }

    final fingerprint = '$arg:${selected.join(',')}';
    final shouldReuseKey =
        state.pendingFingerprint == fingerprint &&
            state.pendingIdempotencyKey != null;
    final idempotencyKey = shouldReuseKey
        ? state.pendingIdempotencyKey!
        : ref.read(queueUuidGeneratorProvider)();

    state = state.copyWith(
      isSubmitting: true,
      pendingIdempotencyKey: idempotencyKey,
      pendingFingerprint: fingerprint,
      clearError: true,
    );

    try {
      final result = await ref.read(queueRepositoryProvider).submitQueueEntry(
            branchId: arg,
            branchServiceIds: selected,
            idempotencyKey: idempotencyKey,
          );
      if (_isDisposed) return result;

      state = state.copyWith(
        isSubmitting: false,
        lastResult: result,
        clearPendingIdempotencyKey: true,
        clearPendingFingerprint: true,
        clearError: true,
      );

      // Refresh active queue list, branch queue info, and Home dashboard after submission.
      ref.invalidate(branchQueueInfoProvider(arg));
      await Future.wait([
        ref
            .read(activeQueuesControllerProvider.notifier)
            .loadActiveQueues(forceRefresh: true),
        if (ref.read(homeControllerProvider).hasLoadedOnce)
          ref
              .read(homeControllerProvider.notifier)
              .loadHome(forceRefresh: true, skipLocationCheck: true),
        if (ref.read(activityControllerProvider).hasLoadedOnce)
          ref.read(activityControllerProvider.notifier).load(forceRefresh: true),
      ]);

      return result;
    } on ApiException catch (error) {
      if (_isDisposed) return null;

      // Preserve the same idempotency key for uncertain outcomes (timeout / network / 5xx)
      // so retrying replays safely without creating duplicate entries.
      final keepKeyForRetry = error.isUncertainOutcome;
      state = state.copyWith(
        isSubmitting: false,
        errorMessage: error.message,
        clearPendingIdempotencyKey: !keepKeyForRetry,
        clearPendingFingerprint: !keepKeyForRetry,
      );

      if (!keepKeyForRetry) {
        ref.invalidate(branchQueueInfoProvider(arg));
      }
      return null;
    } catch (_) {
      if (_isDisposed) return null;
      state = state.copyWith(
        isSubmitting: false,
        errorMessage: 'Unable to submit queue request. Please try again.',
        clearPendingIdempotencyKey: true,
        clearPendingFingerprint: true,
      );
      return null;
    }
  }
}

final queueSubmissionControllerProvider = AutoDisposeNotifierProviderFamily<
    QueueSubmissionController, QueueSubmissionState, String>(
  QueueSubmissionController.new,
);
