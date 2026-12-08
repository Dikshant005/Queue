import 'dart:async';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../core/network/api_exception.dart';
import '../../../core/notifications/push_token_provider.dart';
import '../../../core/providers/core_providers.dart';
import '../../../data/models/home_models.dart';
import '../../../data/models/notification_models.dart';
import '../../auth_screens/providers/auth_provider.dart';
import '../../home_screen/providers/home_provider.dart';

/// Backend-backed category & unread filter chips for `NotificationsScreen`.
enum NotifFilter {
  all,
  unread,
  queue,
  appointments,
  system;

  String get label {
    switch (this) {
      case NotifFilter.all:
        return 'All';
      case NotifFilter.unread:
        return 'Unread';
      case NotifFilter.queue:
        return 'Queue';
      case NotifFilter.appointments:
        return 'Appointments';
      case NotifFilter.system:
        return 'System';
    }
  }

  NotificationInboxFilter toInboxFilter() {
    switch (this) {
      case NotifFilter.all:
        return const NotificationInboxFilter();
      case NotifFilter.unread:
        return const NotificationInboxFilter(unreadOnly: true);
      case NotifFilter.queue:
        return const NotificationInboxFilter(
          category: NotificationCategory.queue,
        );
      case NotifFilter.appointments:
        return const NotificationInboxFilter(
          category: NotificationCategory.appointment,
        );
      case NotifFilter.system:
        return const NotificationInboxFilter(
          category: NotificationCategory.system,
        );
    }
  }

  static NotifFilter fromInboxFilter(NotificationInboxFilter filter) {
    if (filter.unreadOnly) return NotifFilter.unread;
    switch (filter.category) {
      case null:
        return NotifFilter.all;
      case NotificationCategory.queue:
        return NotifFilter.queue;
      case NotificationCategory.appointment:
        return NotifFilter.appointments;
      case NotificationCategory.system:
        return NotifFilter.system;
    }
  }
}

/// Shared authoritative customer unread notification count synchronized with
/// Home dashboard responses, Inbox loads, read mutations, and explicit refreshes.
class UnreadNotificationCountController extends Notifier<int> {
  Future<void>? _inFlightRefresh;
  int _generation = 0;

  @override
  int build() {
    ref.listen<AuthState>(authControllerProvider, (previous, next) {
      if (previous?.isAuthenticated == true && !next.isAuthenticated) {
        _generation++;
        _inFlightRefresh = null;
        state = 0;
      }
    });

    ref.listen<HomeState>(homeControllerProvider, (previous, next) {
      if (!ref.read(authControllerProvider).isAuthenticated) return;
      final nextCount = next.dashboard?.unreadNotificationCount;
      if (nextCount != null &&
          previous?.dashboard?.unreadNotificationCount != nextCount) {
        setCount(nextCount);
      }
    });

    if (!ref.read(authControllerProvider).isAuthenticated) {
      return 0;
    }
    return ref.read(homeControllerProvider).dashboard?.unreadNotificationCount ??
        0;
  }

  void setCount(int count) {
    state = count < 0 ? 0 : count;
  }

  void decrementBy(int delta) {
    if (delta <= 0) return;
    final next = state - delta;
    state = next < 0 ? 0 : next;
  }

  Future<void> refresh({bool force = false}) {
    if (!ref.read(authControllerProvider).isAuthenticated) {
      state = 0;
      return Future.value();
    }
    if (_inFlightRefresh != null && !force) {
      return _inFlightRefresh!;
    }

    final gen = _generation;
    final future = _executeRefresh(gen);
    _inFlightRefresh = future;
    future.whenComplete(() {
      if (identical(_inFlightRefresh, future)) {
        _inFlightRefresh = null;
      }
    });
    return future;
  }

  Future<void> _executeRefresh(int gen) async {
    try {
      final count = await ref.read(notificationRepositoryProvider).getUnreadCount();
      if (gen != _generation) return;
      if (!ref.read(authControllerProvider).isAuthenticated) {
        state = 0;
        return;
      }
      setCount(count);
    } catch (_) {
      // Preserve last known badge count on transient refresh failures.
    }
  }
}

final unreadNotificationCountProvider =
    NotifierProvider<UnreadNotificationCountController, int>(
  UnreadNotificationCountController.new,
);

/// State for the paginated notification inbox (`GET /api/v1/notifications`).
class NotificationsInboxState {
  final List<CustomerNotificationDto> items;
  final PaginationMeta? pagination;
  final NotificationInboxFilter filter;
  final bool isLoading;
  final bool isLoadingMore;
  final bool isMarkingAllRead;
  final Set<String> markingIds;
  final bool hasLoadedOnce;
  final String? errorMessage;
  final String? actionError;

  const NotificationsInboxState({
    this.items = const [],
    this.pagination,
    this.filter = const NotificationInboxFilter(),
    this.isLoading = false,
    this.isLoadingMore = false,
    this.isMarkingAllRead = false,
    this.markingIds = const {},
    this.hasLoadedOnce = false,
    this.errorMessage,
    this.actionError,
  });

  bool get hasNext => pagination?.hasNext ?? false;
  NotifFilter get activeChip => NotifFilter.fromInboxFilter(filter);

  NotificationsInboxState copyWith({
    List<CustomerNotificationDto>? items,
    PaginationMeta? pagination,
    bool clearPagination = false,
    NotificationInboxFilter? filter,
    bool? isLoading,
    bool? isLoadingMore,
    bool? isMarkingAllRead,
    Set<String>? markingIds,
    bool? hasLoadedOnce,
    String? errorMessage,
    bool clearError = false,
    String? actionError,
    bool clearActionError = false,
  }) {
    return NotificationsInboxState(
      items: items ?? this.items,
      pagination: clearPagination ? null : (pagination ?? this.pagination),
      filter: filter ?? this.filter,
      isLoading: isLoading ?? this.isLoading,
      isLoadingMore: isLoadingMore ?? this.isLoadingMore,
      isMarkingAllRead: isMarkingAllRead ?? this.isMarkingAllRead,
      markingIds: markingIds ?? this.markingIds,
      hasLoadedOnce: hasLoadedOnce ?? this.hasLoadedOnce,
      errorMessage: clearError ? null : (errorMessage ?? this.errorMessage),
      actionError: clearActionError ? null : (actionError ?? this.actionError),
    );
  }
}

class NotificationsInboxController extends Notifier<NotificationsInboxState> {
  Future<void>? _inFlightPage1;
  NotificationInboxFilter? _inFlightFilter;
  final Map<String, Future<bool>> _inFlightMarkRead = {};
  Future<bool>? _inFlightMarkAllRead;
  int _generation = 0;

  @override
  NotificationsInboxState build() {
    ref.listen<AuthState>(authControllerProvider, (previous, next) {
      if (previous?.isAuthenticated == true && !next.isAuthenticated) {
        _generation++;
        _inFlightPage1 = null;
        _inFlightFilter = null;
        _inFlightMarkRead.clear();
        _inFlightMarkAllRead = null;
        state = const NotificationsInboxState();
      } else if (previous?.isAuthenticated != true &&
          next.isAuthenticated &&
          state.hasLoadedOnce) {
        load(forceRefresh: true);
      }
    });
    return const NotificationsInboxState();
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
    NotificationInboxFilter filterSnapshot,
    int gen,
  ) async {
    if (!ref.read(authControllerProvider).isAuthenticated) {
      state = NotificationsInboxState(
        filter: filterSnapshot,
        hasLoadedOnce: true,
      );
      return;
    }

    state = state.copyWith(
      isLoading: true,
      isLoadingMore: false,
      clearError: true,
      clearActionError: true,
    );

    try {
      final result =
          await ref.read(notificationRepositoryProvider).getNotifications(
                page: 1,
                limit: 20,
                filter: filterSnapshot,
              );
      if (gen != _generation) return;

      ref
          .read(unreadNotificationCountProvider.notifier)
          .setCount(result.unreadCount);

      state = NotificationsInboxState(
        items: result.items,
        pagination: result.pagination,
        filter: filterSnapshot,
        isLoading: false,
        hasLoadedOnce: true,
      );
    } on ApiException catch (error) {
      if (gen != _generation) return;
      state = state.copyWith(
        isLoading: false,
        hasLoadedOnce: true,
        errorMessage: state.items.isEmpty ? error.message : null,
        actionError: state.items.isNotEmpty ? error.message : null,
      );
    } catch (_) {
      if (gen != _generation) return;
      const fallback = 'Unable to load notifications right now.';
      state = state.copyWith(
        isLoading: false,
        hasLoadedOnce: true,
        errorMessage: state.items.isEmpty ? fallback : null,
        actionError: state.items.isNotEmpty ? fallback : null,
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

    state = state.copyWith(isLoadingMore: true, clearActionError: true);

    try {
      final result =
          await ref.read(notificationRepositoryProvider).getNotifications(
                page: nextPage,
                limit: pageSize,
                filter: filterSnapshot,
              );
      if (gen != _generation) return;

      ref
          .read(unreadNotificationCountProvider.notifier)
          .setCount(result.unreadCount);

      final seenIds = state.items.map((item) => item.id).toSet();
      final merged = <CustomerNotificationDto>[
        ...state.items,
        ...result.items.where((item) => !seenIds.contains(item.id)),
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
        actionError: error.message,
      );
    } catch (_) {
      if (gen != _generation) return;
      state = state.copyWith(
        isLoadingMore: false,
        actionError: 'Unable to load more notifications.',
      );
    }
  }

  Future<void> selectFilterChip(NotifFilter chip) {
    final nextFilter = chip.toInboxFilter();
    if (state.filter == nextFilter && state.hasLoadedOnce) {
      return Future.value();
    }

    _generation++;
    _inFlightPage1 = null;
    _inFlightFilter = null;

    state = NotificationsInboxState(
      items: const [],
      pagination: null,
      filter: nextFilter,
      isLoading: ref.read(authControllerProvider).isAuthenticated,
      hasLoadedOnce: state.hasLoadedOnce,
    );

    return load(forceRefresh: true);
  }

  Future<bool> markAsRead(String notificationId) {
    if (!ref.read(authControllerProvider).isAuthenticated) {
      return Future.value(false);
    }

    final existingFuture = _inFlightMarkRead[notificationId];
    if (existingFuture != null) {
      return existingFuture;
    }

    final index = state.items.indexWhere((item) => item.id == notificationId);
    if (index != -1 && state.items[index].isRead) {
      return Future.value(true);
    }

    final future = _executeMarkRead(notificationId, _generation);
    _inFlightMarkRead[notificationId] = future;
    future.whenComplete(() {
      if (identical(_inFlightMarkRead[notificationId], future)) {
        _inFlightMarkRead.remove(notificationId);
      }
    });
    return future;
  }

  Future<bool> _executeMarkRead(String notificationId, int gen) async {
    state = state.copyWith(
      markingIds: {...state.markingIds, notificationId},
      clearActionError: true,
    );

    try {
      final result = await ref
          .read(notificationRepositoryProvider)
          .markNotificationRead(notificationId);
      if (gen != _generation) return false;

      var wasPreviouslyUnread = false;
      final updatedItems = <CustomerNotificationDto>[];
      for (final item in state.items) {
        if (item.id == notificationId) {
          wasPreviouslyUnread = !item.isRead;
          if (!state.filter.unreadOnly) {
            updatedItems.add(
              item.copyWith(isRead: result.isRead, readAt: result.readAt),
            );
          }
        } else {
          updatedItems.add(item);
        }
      }

      if (wasPreviouslyUnread) {
        ref.read(unreadNotificationCountProvider.notifier).decrementBy(1);
      } else {
        await ref
            .read(unreadNotificationCountProvider.notifier)
            .refresh(force: true);
      }

      final nextMarking = Set<String>.from(state.markingIds)
        ..remove(notificationId);
      state = state.copyWith(
        items: updatedItems,
        markingIds: nextMarking,
      );
      return true;
    } on ApiException catch (error) {
      if (gen != _generation) return false;
      final nextMarking = Set<String>.from(state.markingIds)
        ..remove(notificationId);
      state = state.copyWith(
        markingIds: nextMarking,
        actionError: error.message,
      );
      return false;
    } catch (_) {
      if (gen != _generation) return false;
      final nextMarking = Set<String>.from(state.markingIds)
        ..remove(notificationId);
      state = state.copyWith(
        markingIds: nextMarking,
        actionError: 'Unable to mark notification as read.',
      );
      return false;
    }
  }

  Future<bool> markAllAsRead() {
    if (!ref.read(authControllerProvider).isAuthenticated) {
      return Future.value(false);
    }
    if (_inFlightMarkAllRead != null) {
      return _inFlightMarkAllRead!;
    }

    final future = _executeMarkAllRead(_generation);
    _inFlightMarkAllRead = future;
    future.whenComplete(() {
      if (identical(_inFlightMarkAllRead, future)) {
        _inFlightMarkAllRead = null;
      }
    });
    return future;
  }

  Future<bool> _executeMarkAllRead(int gen) async {
    state = state.copyWith(isMarkingAllRead: true, clearActionError: true);

    try {
      final result = await ref.read(notificationRepositoryProvider).markAllRead();
      if (gen != _generation) return false;

      final nextItems = state.filter.unreadOnly
          ? const <CustomerNotificationDto>[]
          : state.items
              .map(
                (item) => item.isRead
                    ? item
                    : item.copyWith(isRead: true, readAt: result.readAt),
              )
              .toList();

      ref.read(unreadNotificationCountProvider.notifier).setCount(0);

      state = state.copyWith(
        items: nextItems,
        isMarkingAllRead: false,
      );
      return true;
    } on ApiException catch (error) {
      if (gen != _generation) return false;
      state = state.copyWith(
        isMarkingAllRead: false,
        actionError: error.message,
      );
      return false;
    } catch (_) {
      if (gen != _generation) return false;
      state = state.copyWith(
        isMarkingAllRead: false,
        actionError: 'Unable to mark all notifications as read.',
      );
      return false;
    }
  }

  void clearActionError() {
    if (state.actionError != null) {
      state = state.copyWith(clearActionError: true);
    }
  }
}

final notificationsInboxControllerProvider =
    NotifierProvider<NotificationsInboxController, NotificationsInboxState>(
  NotificationsInboxController.new,
);

/// Separate state for notification delivery & category preferences.
class NotificationPreferencesState {
  final NotificationPreferencesDto? preferences;
  final bool isLoading;
  final bool isSaving;
  final bool hasLoadedOnce;
  final String? errorMessage;
  final String? saveError;

  const NotificationPreferencesState({
    this.preferences,
    this.isLoading = false,
    this.isSaving = false,
    this.hasLoadedOnce = false,
    this.errorMessage,
    this.saveError,
  });

  NotificationPreferencesState copyWith({
    NotificationPreferencesDto? preferences,
    bool? isLoading,
    bool? isSaving,
    bool? hasLoadedOnce,
    String? errorMessage,
    bool clearError = false,
    String? saveError,
    bool clearSaveError = false,
  }) {
    return NotificationPreferencesState(
      preferences: preferences ?? this.preferences,
      isLoading: isLoading ?? this.isLoading,
      isSaving: isSaving ?? this.isSaving,
      hasLoadedOnce: hasLoadedOnce ?? this.hasLoadedOnce,
      errorMessage: clearError ? null : (errorMessage ?? this.errorMessage),
      saveError: clearSaveError ? null : (saveError ?? this.saveError),
    );
  }
}

class NotificationPreferencesController
    extends Notifier<NotificationPreferencesState> {
  Future<void>? _inFlightLoad;
  int _generation = 0;

  @override
  NotificationPreferencesState build() {
    ref.listen<AuthState>(authControllerProvider, (previous, next) {
      if (previous?.isAuthenticated == true && !next.isAuthenticated) {
        _generation++;
        _inFlightLoad = null;
        state = const NotificationPreferencesState();
      }
    });
    return const NotificationPreferencesState();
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
      state = const NotificationPreferencesState(hasLoadedOnce: true);
      return;
    }

    state = state.copyWith(isLoading: true, clearError: true, clearSaveError: true);

    try {
      final prefs =
          await ref.read(notificationRepositoryProvider).getPreferences();
      if (gen != _generation) return;
      state = NotificationPreferencesState(
        preferences: prefs,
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
        errorMessage: 'Unable to load notification preferences.',
      );
    }
  }

  Future<bool> updatePreference({
    bool? pushEnabled,
    bool? queueEnabled,
    bool? appointmentEnabled,
  }) async {
    if (!ref.read(authControllerProvider).isAuthenticated) return false;
    final current = state.preferences;
    if (current == null || state.isSaving) return false;

    final optimistic = current.copyWith(
      pushEnabled: pushEnabled,
      queueEnabled: queueEnabled,
      appointmentEnabled: appointmentEnabled,
    );
    final gen = _generation;

    state = state.copyWith(
      preferences: optimistic,
      isSaving: true,
      clearSaveError: true,
    );

    try {
      final saved =
          await ref.read(notificationRepositoryProvider).updatePreferences(
                pushEnabled: pushEnabled,
                queueEnabled: queueEnabled,
                appointmentEnabled: appointmentEnabled,
              );
      if (gen != _generation) return false;
      state = state.copyWith(
        preferences: saved,
        isSaving: false,
        clearSaveError: true,
      );
      return true;
    } on ApiException catch (error) {
      if (gen != _generation) return false;
      state = state.copyWith(
        preferences: current,
        isSaving: false,
        saveError: error.message,
      );
      return false;
    } catch (_) {
      if (gen != _generation) return false;
      state = state.copyWith(
        preferences: current,
        isSaving: false,
        saveError: 'Unable to save preference changes. Please try again.',
      );
      return false;
    }
  }
}

final notificationPreferencesControllerProvider = NotifierProvider<
    NotificationPreferencesController, NotificationPreferencesState>(
  NotificationPreferencesController.new,
);

/// Status of push device token registration; stays disabled until a genuine push SDK configures `PushTokenProvider`.
enum DeviceRegistrationStatus {
  unconfigured,
  idle,
  registered,
  revoked,
  error,
}

class NotificationDeviceState {
  final DeviceRegistrationStatus status;
  final RegisteredDeviceDto? activeDevice;
  final String? errorMessage;

  const NotificationDeviceState({
    this.status = DeviceRegistrationStatus.unconfigured,
    this.activeDevice,
    this.errorMessage,
  });

  NotificationDeviceState copyWith({
    DeviceRegistrationStatus? status,
    RegisteredDeviceDto? activeDevice,
    bool clearActiveDevice = false,
    String? errorMessage,
    bool clearError = false,
  }) {
    return NotificationDeviceState(
      status: status ?? this.status,
      activeDevice:
          clearActiveDevice ? null : (activeDevice ?? this.activeDevice),
      errorMessage: clearError ? null : (errorMessage ?? this.errorMessage),
    );
  }
}

class NotificationDeviceController extends Notifier<NotificationDeviceState> {
  String? _activeToken;
  StreamSubscription<String>? _refreshSub;
  int _generation = 0;

  @override
  NotificationDeviceState build() {
    ref.onDispose(() {
      _refreshSub?.cancel();
      _refreshSub = null;
    });

    ref.listen<AuthState>(authControllerProvider, (previous, next) {
      if (previous?.isAuthenticated == true && !next.isAuthenticated) {
        _generation++;
        _refreshSub?.cancel();
        _refreshSub = null;
        _activeToken = null;
        final configured = ref.read(pushTokenProvider).isConfigured;
        state = NotificationDeviceState(
          status: configured
              ? DeviceRegistrationStatus.idle
              : DeviceRegistrationStatus.unconfigured,
        );
      }
    });

    final configured = ref.read(pushTokenProvider).isConfigured;
    return NotificationDeviceState(
      status: configured
          ? DeviceRegistrationStatus.idle
          : DeviceRegistrationStatus.unconfigured,
    );
  }

  /// Registers the current push token ONLY if a real configured provider supplies one.
  Future<bool> registerCurrentDeviceIfConfigured() async {
    final tokenProvider = ref.read(pushTokenProvider);
    if (!tokenProvider.isConfigured) {
      state = const NotificationDeviceState(
        status: DeviceRegistrationStatus.unconfigured,
      );
      return false;
    }
    if (!ref.read(authControllerProvider).isAuthenticated) {
      return false;
    }

    final gen = _generation;
    try {
      final registration = await tokenProvider.getDeviceRegistration();
      if (gen != _generation || !ref.read(authControllerProvider).isAuthenticated) {
        return false;
      }
      if (registration == null || registration.token.trim().length < 10) {
        state = const NotificationDeviceState(
          status: DeviceRegistrationStatus.idle,
        );
        return false;
      }

      final saved =
          await ref.read(notificationRepositoryProvider).registerDevice(
                fcmToken: registration.token,
                platform: registration.platform,
                deviceLabel: registration.deviceLabel,
              );
      if (gen != _generation || !ref.read(authControllerProvider).isAuthenticated) {
        return false;
      }
      _activeToken = registration.token;
      _ensureTokenRefreshSubscription(
        platform: registration.platform,
        deviceLabel: registration.deviceLabel,
      );
      state = NotificationDeviceState(
        status: DeviceRegistrationStatus.registered,
        activeDevice: saved,
      );
      return true;
    } on ApiException catch (error) {
      if (gen != _generation) return false;
      state = state.copyWith(
        status: DeviceRegistrationStatus.error,
        errorMessage: error.message,
      );
      return false;
    } catch (_) {
      if (gen != _generation) return false;
      state = state.copyWith(
        status: DeviceRegistrationStatus.error,
        errorMessage: 'Unable to register device for push notifications.',
      );
      return false;
    }
  }

  void _ensureTokenRefreshSubscription({
    required PushDevicePlatform platform,
    String? deviceLabel,
  }) {
    _refreshSub?.cancel();
    _refreshSub = ref.read(pushTokenProvider).onTokenRefresh.listen((newToken) {
      final trimmed = newToken.trim();
      if (trimmed.length < 10 ||
          !ref.read(authControllerProvider).isAuthenticated) {
        return;
      }
      _registerRefreshedToken(
        token: trimmed,
        platform: platform,
        deviceLabel: deviceLabel,
      );
    });
  }

  Future<void> _registerRefreshedToken({
    required String token,
    required PushDevicePlatform platform,
    String? deviceLabel,
  }) async {
    final gen = _generation;
    try {
      final saved =
          await ref.read(notificationRepositoryProvider).registerDevice(
                fcmToken: token,
                platform: platform,
                deviceLabel: deviceLabel,
              );
      if (gen != _generation || !ref.read(authControllerProvider).isAuthenticated) {
        return;
      }
      _activeToken = token;
      state = NotificationDeviceState(
        status: DeviceRegistrationStatus.registered,
        activeDevice: saved,
      );
    } catch (_) {
      // Keep non-fatal; never fabricate success or log raw token.
    }
  }

  /// Revokes active device registration prior to clearing session credentials.
  Future<void> revokeRegisteredDeviceBeforeLogout() async {
    _generation++;
    final token = _activeToken;
    final deviceId = state.activeDevice?.id;
    if ((token == null || token.isEmpty) &&
        (deviceId == null || deviceId.isEmpty)) {
      return;
    }

    try {
      final repo = ref.read(notificationRepositoryProvider);
      if (token != null && token.isNotEmpty) {
        await repo.revokeDeviceByToken(fcmToken: token);
      } else if (deviceId != null && deviceId.isNotEmpty) {
        await repo.revokeDeviceById(deviceId: deviceId);
      }
    } catch (_) {
      // Never block user logout if device revocation encounters a transient failure.
    } finally {
      _refreshSub?.cancel();
      _refreshSub = null;
      _activeToken = null;
      state = const NotificationDeviceState(
        status: DeviceRegistrationStatus.revoked,
      );
    }
  }
}

final notificationDeviceControllerProvider = NotifierProvider<
    NotificationDeviceController, NotificationDeviceState>(
  NotificationDeviceController.new,
);
