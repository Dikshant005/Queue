import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:uuid/uuid.dart';
import '../../../core/network/api_exception.dart';
import '../../../core/providers/core_providers.dart';
import '../../../data/models/home_models.dart';
import '../../../data/models/support_models.dart';
import '../../auth_screens/providers/auth_provider.dart';

final supportUuidGeneratorProvider = Provider<String Function()>(
  (ref) => const Uuid().v4,
);

class SupportTicketsState {
  final List<SupportTicketSummaryDto> items;
  final PaginationMeta? pagination;
  final SupportTicketStatus? statusFilter;
  final bool isLoading;
  final bool isLoadingMore;
  final bool hasLoadedOnce;
  final String? errorMessage;
  final String? actionError;

  const SupportTicketsState({
    this.items = const [],
    this.pagination,
    this.statusFilter,
    this.isLoading = false,
    this.isLoadingMore = false,
    this.hasLoadedOnce = false,
    this.errorMessage,
    this.actionError,
  });

  bool get hasNext => pagination?.hasNext ?? false;

  SupportTicketsState copyWith({
    List<SupportTicketSummaryDto>? items,
    PaginationMeta? pagination,
    bool clearPagination = false,
    SupportTicketStatus? statusFilter,
    bool clearStatusFilter = false,
    bool? isLoading,
    bool? isLoadingMore,
    bool? hasLoadedOnce,
    String? errorMessage,
    bool clearError = false,
    String? actionError,
    bool clearActionError = false,
  }) {
    return SupportTicketsState(
      items: items ?? this.items,
      pagination: clearPagination ? null : (pagination ?? this.pagination),
      statusFilter:
          clearStatusFilter ? null : (statusFilter ?? this.statusFilter),
      isLoading: isLoading ?? this.isLoading,
      isLoadingMore: isLoadingMore ?? this.isLoadingMore,
      hasLoadedOnce: hasLoadedOnce ?? this.hasLoadedOnce,
      errorMessage: clearError ? null : (errorMessage ?? this.errorMessage),
      actionError: clearActionError ? null : (actionError ?? this.actionError),
    );
  }
}

class SupportTicketsController extends Notifier<SupportTicketsState> {
  Future<void>? _inFlightPage1;
  SupportTicketStatus? _inFlightStatus;
  int _generation = 0;

  @override
  SupportTicketsState build() {
    ref.listen<AuthState>(authControllerProvider, (previous, next) {
      if (previous?.isAuthenticated == true && !next.isAuthenticated) {
        _generation++;
        _inFlightPage1 = null;
        _inFlightStatus = null;
        state = const SupportTicketsState();
      } else if (previous?.isAuthenticated != true &&
          next.isAuthenticated &&
          state.hasLoadedOnce) {
        load(forceRefresh: true);
      }
    });
    return const SupportTicketsState();
  }

  Future<void> ensureLoaded() {
    if (state.hasLoadedOnce || state.isLoading) {
      return _inFlightPage1 ?? Future.value();
    }
    return load();
  }

  Future<void> load({bool forceRefresh = false}) {
    final targetStatus = state.statusFilter;
    if (_inFlightPage1 != null &&
        !forceRefresh &&
        _inFlightStatus == targetStatus) {
      return _inFlightPage1!;
    }

    final gen = ++_generation;
    final future = _executePage1(targetStatus, gen);
    _inFlightPage1 = future;
    _inFlightStatus = targetStatus;
    future.whenComplete(() {
      if (identical(_inFlightPage1, future)) {
        _inFlightPage1 = null;
        _inFlightStatus = null;
      }
    });
    return future;
  }

  Future<void> _executePage1(
    SupportTicketStatus? statusSnapshot,
    int gen,
  ) async {
    if (!ref.read(authControllerProvider).isAuthenticated) {
      state = SupportTicketsState(
        statusFilter: statusSnapshot,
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
      final result = await ref.read(supportRepositoryProvider).getMyTickets(
            page: 1,
            limit: 20,
            status: statusSnapshot,
          );
      if (gen != _generation) return;

      state = SupportTicketsState(
        items: result.items,
        pagination: result.pagination,
        statusFilter: statusSnapshot,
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
      const fallback = 'Unable to load support tickets right now.';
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
    final statusSnapshot = state.statusFilter;
    final nextPage = (state.pagination?.page ?? 1) + 1;
    final pageSize = state.pagination?.limit ?? 20;

    state = state.copyWith(isLoadingMore: true, clearActionError: true);

    try {
      final result = await ref.read(supportRepositoryProvider).getMyTickets(
            page: nextPage,
            limit: pageSize,
            status: statusSnapshot,
          );
      if (gen != _generation) return;

      final existingIds = state.items.map((item) => item.id).toSet();
      state = state.copyWith(
        items: [
          ...state.items,
          ...result.items.where((item) => !existingIds.contains(item.id)),
        ],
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
        actionError: 'Unable to load more tickets.',
      );
    }
  }

  Future<void> selectStatusFilter(SupportTicketStatus? status) {
    if (state.statusFilter == status && state.hasLoadedOnce) {
      return Future.value();
    }

    _generation++;
    _inFlightPage1 = null;
    _inFlightStatus = null;

    state = SupportTicketsState(
      items: const [],
      pagination: null,
      statusFilter: status,
      isLoading: ref.read(authControllerProvider).isAuthenticated,
      hasLoadedOnce: state.hasLoadedOnce,
    );

    return load(forceRefresh: true);
  }

  void upsertSummary(SupportTicketSummaryDto summary) {
    if (!state.hasLoadedOnce) return;
    final idx = state.items.indexWhere((item) => item.id == summary.id);
    if (idx == -1) {
      load(forceRefresh: true);
      return;
    }
    final nextItems = List<SupportTicketSummaryDto>.from(state.items);
    nextItems[idx] = summary;
    state = state.copyWith(items: nextItems);
  }
}

final supportTicketsControllerProvider =
    NotifierProvider<SupportTicketsController, SupportTicketsState>(
  SupportTicketsController.new,
);

class CreateSupportTicketState {
  final bool isSubmitting;
  final String? pendingIdempotencyKey;
  final String? pendingFingerprint;
  final String? errorMessage;

  const CreateSupportTicketState({
    this.isSubmitting = false,
    this.pendingIdempotencyKey,
    this.pendingFingerprint,
    this.errorMessage,
  });

  CreateSupportTicketState copyWith({
    bool? isSubmitting,
    String? pendingIdempotencyKey,
    bool clearPendingKey = false,
    String? pendingFingerprint,
    bool clearPendingFingerprint = false,
    String? errorMessage,
    bool clearError = false,
  }) {
    return CreateSupportTicketState(
      isSubmitting: isSubmitting ?? this.isSubmitting,
      pendingIdempotencyKey:
          clearPendingKey ? null : (pendingIdempotencyKey ?? this.pendingIdempotencyKey),
      pendingFingerprint: clearPendingFingerprint
          ? null
          : (pendingFingerprint ?? this.pendingFingerprint),
      errorMessage: clearError ? null : (errorMessage ?? this.errorMessage),
    );
  }
}

class CreateSupportTicketController
    extends AutoDisposeNotifier<CreateSupportTicketState> {
  @override
  CreateSupportTicketState build() => const CreateSupportTicketState();

  Future<SupportTicketDetailDto?> submit({
    required String subject,
    required String description,
    required SupportCategory category,
    String? queueEntryId,
    String? appointmentId,
    String? reviewId,
  }) async {
    if (state.isSubmitting) return null;
    if (!ref.read(authControllerProvider).isAuthenticated) {
      state = const CreateSupportTicketState(
        errorMessage: 'Please log in to create a support ticket.',
      );
      return null;
    }

    final trimmedSubject = subject.trim();
    final trimmedDesc = description.trim();
    if (trimmedSubject.length < 3) {
      state = state.copyWith(
        errorMessage: 'Subject must be at least 3 characters.',
      );
      return null;
    }
    if (trimmedDesc.length < 10) {
      state = state.copyWith(
        errorMessage: 'Description must be at least 10 characters.',
      );
      return null;
    }

    final relatedCount = [
      queueEntryId?.trim(),
      appointmentId?.trim(),
      reviewId?.trim(),
    ].where((val) => val != null && val.isNotEmpty).length;
    if (relatedCount > 1) {
      state = state.copyWith(
        errorMessage: 'At most one related item may be attached to a ticket.',
      );
      return null;
    }

    final fingerprint =
        '${category.apiValue}|$trimmedSubject|$trimmedDesc|${queueEntryId ?? ''}|${appointmentId ?? ''}|${reviewId ?? ''}';
    final reuseKey = state.pendingFingerprint == fingerprint &&
        state.pendingIdempotencyKey != null;
    final key = reuseKey
        ? state.pendingIdempotencyKey!
        : ref.read(supportUuidGeneratorProvider)();

    state = CreateSupportTicketState(
      isSubmitting: true,
      pendingIdempotencyKey: key,
      pendingFingerprint: fingerprint,
    );

    try {
      final created = await ref.read(supportRepositoryProvider).createTicket(
            subject: trimmedSubject,
            description: trimmedDesc,
            category: category,
            queueEntryId: queueEntryId,
            appointmentId: appointmentId,
            reviewId: reviewId,
            idempotencyKey: key,
          );
      state = const CreateSupportTicketState();

      if (ref.read(supportTicketsControllerProvider).hasLoadedOnce) {
        await ref
            .read(supportTicketsControllerProvider.notifier)
            .load(forceRefresh: true);
      }
      return created;
    } on ApiException catch (error) {
      final keepKey = error.isUncertainOutcome;
      state = state.copyWith(
        isSubmitting: false,
        errorMessage: error.message,
        clearPendingKey: !keepKey,
        clearPendingFingerprint: !keepKey,
      );
      return null;
    } catch (_) {
      state = state.copyWith(
        isSubmitting: false,
        errorMessage: 'Unable to submit support ticket. Please try again.',
      );
      return null;
    }
  }
}

final createSupportTicketControllerProvider = AutoDisposeNotifierProvider<
    CreateSupportTicketController, CreateSupportTicketState>(
  CreateSupportTicketController.new,
);

class TicketDetailState {
  final SupportTicketDetailDto? detail;
  final bool isLoading;
  final bool isSendingReply;
  final bool isTransitioning;
  final String? errorMessage;
  final String? actionError;

  const TicketDetailState({
    this.detail,
    this.isLoading = false,
    this.isSendingReply = false,
    this.isTransitioning = false,
    this.errorMessage,
    this.actionError,
  });

  TicketDetailState copyWith({
    SupportTicketDetailDto? detail,
    bool clearDetail = false,
    bool? isLoading,
    bool? isSendingReply,
    bool? isTransitioning,
    String? errorMessage,
    bool clearError = false,
    String? actionError,
    bool clearActionError = false,
  }) {
    return TicketDetailState(
      detail: clearDetail ? null : (detail ?? this.detail),
      isLoading: isLoading ?? this.isLoading,
      isSendingReply: isSendingReply ?? this.isSendingReply,
      isTransitioning: isTransitioning ?? this.isTransitioning,
      errorMessage: clearError ? null : (errorMessage ?? this.errorMessage),
      actionError: clearActionError ? null : (actionError ?? this.actionError),
    );
  }
}

class TicketDetailController
    extends AutoDisposeFamilyNotifier<TicketDetailState, String> {
  Future<void>? _inFlightFetch;
  bool _isDisposed = false;
  String? _pendingReplyKey;
  String? _pendingReplyText;

  @override
  TicketDetailState build(String arg) {
    _isDisposed = false;

    ref.listen<AuthState>(authControllerProvider, (previous, next) {
      if (previous?.isAuthenticated == true && !next.isAuthenticated) {
        _inFlightFetch = null;
        _pendingReplyKey = null;
        _pendingReplyText = null;
        if (!_isDisposed) {
          state = const TicketDetailState();
        }
      } else if (previous?.isAuthenticated != true && next.isAuthenticated) {
        refresh();
      }
    });

    ref.onDispose(() {
      _isDisposed = true;
    });

    Future.microtask(() {
      if (!_isDisposed && ref.read(authControllerProvider).isAuthenticated) {
        refresh();
      }
    });

    return TicketDetailState(
      isLoading: ref.read(authControllerProvider).isAuthenticated,
    );
  }

  Future<void> refresh() {
    if (_inFlightFetch != null) return _inFlightFetch!;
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
    if (!ref.read(authControllerProvider).isAuthenticated) {
      state = const TicketDetailState();
      return;
    }

    state = state.copyWith(isLoading: state.detail == null, clearError: true);

    try {
      final detail =
          await ref.read(supportRepositoryProvider).getTicketDetail(arg);
      if (_isDisposed) return;
      state = state.copyWith(
        detail: detail,
        isLoading: false,
        clearError: true,
      );
    } on ApiException catch (error) {
      if (_isDisposed) return;
      state = state.copyWith(
        isLoading: false,
        errorMessage: state.detail == null ? error.message : null,
        actionError: state.detail != null ? error.message : null,
      );
    } catch (_) {
      if (_isDisposed) return;
      const fallback = 'Unable to load ticket details.';
      state = state.copyWith(
        isLoading: false,
        errorMessage: state.detail == null ? fallback : null,
        actionError: state.detail != null ? fallback : null,
      );
    }
  }

  Future<bool> sendReply(String rawMessage) async {
    if (_isDisposed || state.isSendingReply || state.isTransitioning) {
      return false;
    }
    final text = rawMessage.trim();
    if (text.isEmpty) return false;

    final reuseKey = _pendingReplyText == text && _pendingReplyKey != null;
    final key = reuseKey ? _pendingReplyKey! : ref.read(supportUuidGeneratorProvider)();
    _pendingReplyText = text;
    _pendingReplyKey = key;

    state = state.copyWith(isSendingReply: true, clearActionError: true);

    try {
      final result = await ref.read(supportRepositoryProvider).addMessage(
            ticketId: arg,
            message: text,
            idempotencyKey: key,
          );
      if (_isDisposed) return true;

      _pendingReplyKey = null;
      _pendingReplyText = null;

      final current = state.detail;
      if (current != null) {
        final alreadyIncluded =
            current.messages.any((msg) => msg.id == result.message.id);
        final nextMessages = alreadyIncluded
            ? current.messages
            : [...current.messages, result.message];
        final prevTicket = current.ticket;
        final updatedSummary = SupportTicketSummaryDto(
          id: prevTicket.id,
          ticketNumber: prevTicket.ticketNumber,
          subject: prevTicket.subject,
          category: prevTicket.category,
          description: prevTicket.description,
          priority: prevTicket.priority,
          status: result.ticketStatus,
          relatedEntity: prevTicket.relatedEntity,
          business: prevTicket.business,
          branch: prevTicket.branch,
          messageCount: nextMessages.length,
          resolvedAt: prevTicket.resolvedAt,
          closedAt: prevTicket.closedAt,
          reopenedAt: prevTicket.reopenedAt,
          lastMessageAt: result.message.createdAt,
          createdAt: prevTicket.createdAt,
          updatedAt: result.message.createdAt,
        );
        state = state.copyWith(
          detail: current.copyWith(
            ticket: updatedSummary,
            messages: nextMessages,
          ),
          isSendingReply: false,
        );
        ref
            .read(supportTicketsControllerProvider.notifier)
            .upsertSummary(updatedSummary);
      } else {
        state = state.copyWith(isSendingReply: false);
        await refresh();
      }
      return true;
    } on ApiException catch (error) {
      if (_isDisposed) return false;
      if (!error.isUncertainOutcome) {
        _pendingReplyKey = null;
        _pendingReplyText = null;
      }
      state = state.copyWith(
        isSendingReply: false,
        actionError: error.message,
      );
      if (error.code == 'TICKET_NOT_OPEN_FOR_MESSAGES') {
        await refresh();
      }
      return false;
    } catch (_) {
      if (_isDisposed) return false;
      state = state.copyWith(
        isSendingReply: false,
        actionError: 'Unable to send reply. Please try again.',
      );
      return false;
    }
  }

  Future<bool> closeTicket({String? reason}) async {
    if (_isDisposed || state.isTransitioning || state.isSendingReply) {
      return false;
    }
    state = state.copyWith(isTransitioning: true, clearActionError: true);

    try {
      final updated = await ref.read(supportRepositoryProvider).closeTicket(
            ticketId: arg,
            reason: reason,
          );
      if (_isDisposed) return true;
      state = state.copyWith(
        detail: updated,
        isTransitioning: false,
        clearActionError: true,
      );
      ref
          .read(supportTicketsControllerProvider.notifier)
          .upsertSummary(updated.ticket);
      return true;
    } on ApiException catch (error) {
      if (_isDisposed) return false;
      state = state.copyWith(
        isTransitioning: false,
        actionError: error.message,
      );
      if (error.code == 'INVALID_TICKET_STATUS_TRANSITION') {
        await refresh();
      }
      return false;
    } catch (_) {
      if (_isDisposed) return false;
      state = state.copyWith(
        isTransitioning: false,
        actionError: 'Unable to close ticket. Please try again.',
      );
      return false;
    }
  }

  Future<bool> reopenTicket({String? reason}) async {
    if (_isDisposed || state.isTransitioning || state.isSendingReply) {
      return false;
    }
    state = state.copyWith(isTransitioning: true, clearActionError: true);

    try {
      final updated = await ref.read(supportRepositoryProvider).reopenTicket(
            ticketId: arg,
            reason: reason,
          );
      if (_isDisposed) return true;
      state = state.copyWith(
        detail: updated,
        isTransitioning: false,
        clearActionError: true,
      );
      ref
          .read(supportTicketsControllerProvider.notifier)
          .upsertSummary(updated.ticket);
      return true;
    } on ApiException catch (error) {
      if (_isDisposed) return false;
      state = state.copyWith(
        isTransitioning: false,
        actionError: error.message,
      );
      if (error.code == 'INVALID_TICKET_STATUS_TRANSITION' ||
          error.code == 'REOPEN_WINDOW_EXPIRED') {
        await refresh();
      }
      return false;
    } catch (_) {
      if (_isDisposed) return false;
      state = state.copyWith(
        isTransitioning: false,
        actionError: 'Unable to reopen ticket. Please try again.',
      );
      return false;
    }
  }
}

final ticketDetailProvider = AutoDisposeNotifierProviderFamily<
    TicketDetailController, TicketDetailState, String>(
  TicketDetailController.new,
);
