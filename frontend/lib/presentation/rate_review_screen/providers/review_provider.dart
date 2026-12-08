import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../core/network/api_exception.dart';
import '../../../core/providers/core_providers.dart';
import '../../../data/models/home_models.dart';
import '../../../data/models/review_models.dart';
import '../../auth_screens/providers/auth_provider.dart';
import '../../business_detail_screen/providers/business_detail_provider.dart';
import '../../home_screen/providers/home_provider.dart';

void _refreshBusinessReviewAggregates(Ref ref, String? businessId) {
  final trimmed = businessId?.trim();
  if (trimmed != null && trimmed.isNotEmpty) {
    ref.invalidate(businessReviewsProvider(trimmed));
    ref.invalidate(businessDetailProvider(trimmed));
  }
  if (ref.read(homeControllerProvider).hasLoadedOnce) {
    ref
        .read(homeControllerProvider.notifier)
        .loadHome(forceRefresh: true, skipLocationCheck: true);
  }
}

class MyReviewsState {
  final List<CustomerReviewDto> items;
  final PaginationMeta? pagination;
  final int? ratingFilter;
  final bool isLoading;
  final bool isLoadingMore;
  final bool hasLoadedOnce;
  final Set<String> deletingIds;
  final String? errorMessage;
  final String? actionError;

  const MyReviewsState({
    this.items = const [],
    this.pagination,
    this.ratingFilter,
    this.isLoading = false,
    this.isLoadingMore = false,
    this.hasLoadedOnce = false,
    this.deletingIds = const {},
    this.errorMessage,
    this.actionError,
  });

  bool get hasNext => pagination?.hasNext ?? false;

  MyReviewsState copyWith({
    List<CustomerReviewDto>? items,
    PaginationMeta? pagination,
    bool clearPagination = false,
    int? ratingFilter,
    bool clearRatingFilter = false,
    bool? isLoading,
    bool? isLoadingMore,
    bool? hasLoadedOnce,
    Set<String>? deletingIds,
    String? errorMessage,
    bool clearError = false,
    String? actionError,
    bool clearActionError = false,
  }) {
    return MyReviewsState(
      items: items ?? this.items,
      pagination: clearPagination ? null : (pagination ?? this.pagination),
      ratingFilter:
          clearRatingFilter ? null : (ratingFilter ?? this.ratingFilter),
      isLoading: isLoading ?? this.isLoading,
      isLoadingMore: isLoadingMore ?? this.isLoadingMore,
      hasLoadedOnce: hasLoadedOnce ?? this.hasLoadedOnce,
      deletingIds: deletingIds ?? this.deletingIds,
      errorMessage: clearError ? null : (errorMessage ?? this.errorMessage),
      actionError: clearActionError ? null : (actionError ?? this.actionError),
    );
  }
}

class MyReviewsController extends Notifier<MyReviewsState> {
  Future<void>? _inFlightPage1;
  int? _inFlightRating;
  int _generation = 0;

  @override
  MyReviewsState build() {
    ref.listen<AuthState>(authControllerProvider, (previous, next) {
      if (previous?.isAuthenticated == true && !next.isAuthenticated) {
        _generation++;
        _inFlightPage1 = null;
        _inFlightRating = null;
        state = const MyReviewsState();
      } else if (previous?.isAuthenticated != true &&
          next.isAuthenticated &&
          state.hasLoadedOnce) {
        load(forceRefresh: true);
      }
    });
    return const MyReviewsState();
  }

  Future<void> ensureLoaded() {
    if (state.hasLoadedOnce || state.isLoading) {
      return _inFlightPage1 ?? Future.value();
    }
    return load();
  }

  Future<void> load({bool forceRefresh = false}) {
    final targetRating = state.ratingFilter;
    if (_inFlightPage1 != null &&
        !forceRefresh &&
        _inFlightRating == targetRating) {
      return _inFlightPage1!;
    }

    final gen = ++_generation;
    final future = _executePage1(targetRating, gen);
    _inFlightPage1 = future;
    _inFlightRating = targetRating;
    future.whenComplete(() {
      if (identical(_inFlightPage1, future)) {
        _inFlightPage1 = null;
        _inFlightRating = null;
      }
    });
    return future;
  }

  Future<void> _executePage1(int? ratingSnapshot, int gen) async {
    if (!ref.read(authControllerProvider).isAuthenticated) {
      state = MyReviewsState(ratingFilter: ratingSnapshot, hasLoadedOnce: true);
      return;
    }

    state = state.copyWith(
      isLoading: true,
      isLoadingMore: false,
      clearError: true,
      clearActionError: true,
    );

    try {
      final result = await ref.read(reviewRepositoryProvider).getMyReviews(
            page: 1,
            limit: 20,
            rating: ratingSnapshot,
          );
      if (gen != _generation) return;

      state = MyReviewsState(
        items: result.items,
        pagination: result.pagination,
        ratingFilter: ratingSnapshot,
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
      const fallback = 'Unable to load your reviews right now.';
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
    final ratingSnapshot = state.ratingFilter;
    final nextPage = (state.pagination?.page ?? 1) + 1;
    final pageSize = state.pagination?.limit ?? 20;

    state = state.copyWith(isLoadingMore: true, clearActionError: true);

    try {
      final result = await ref.read(reviewRepositoryProvider).getMyReviews(
            page: nextPage,
            limit: pageSize,
            rating: ratingSnapshot,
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
        actionError: 'Unable to load more reviews.',
      );
    }
  }

  Future<void> selectRatingFilter(int? rating) {
    if (state.ratingFilter == rating && state.hasLoadedOnce) {
      return Future.value();
    }

    _generation++;
    _inFlightPage1 = null;
    _inFlightRating = null;

    state = MyReviewsState(
      items: const [],
      pagination: null,
      ratingFilter: rating,
      isLoading: ref.read(authControllerProvider).isAuthenticated,
      hasLoadedOnce: state.hasLoadedOnce,
    );

    return load(forceRefresh: true);
  }

  Future<bool> deleteReview(CustomerReviewDto review) async {
    if (!ref.read(authControllerProvider).isAuthenticated) return false;
    if (state.deletingIds.contains(review.id)) return false;

    final gen = _generation;
    state = state.copyWith(
      deletingIds: {...state.deletingIds, review.id},
      clearActionError: true,
    );

    try {
      await ref.read(reviewRepositoryProvider).deleteReview(review.id);
      if (gen != _generation) return true;

      final nextDeleting = Set<String>.from(state.deletingIds)
        ..remove(review.id);
      state = state.copyWith(
        items: state.items.where((item) => item.id != review.id).toList(),
        deletingIds: nextDeleting,
      );

      ref.invalidate(reviewDetailProvider(review.id));
      _refreshBusinessReviewAggregates(ref, review.business.id);
      return true;
    } on ApiException catch (error) {
      if (gen != _generation) return false;
      final nextDeleting = Set<String>.from(state.deletingIds)
        ..remove(review.id);
      state = state.copyWith(
        deletingIds: nextDeleting,
        actionError: error.message,
      );
      return false;
    } catch (_) {
      if (gen != _generation) return false;
      final nextDeleting = Set<String>.from(state.deletingIds)
        ..remove(review.id);
      state = state.copyWith(
        deletingIds: nextDeleting,
        actionError: 'Unable to delete review right now.',
      );
      return false;
    }
  }

  void upsertLocalReview(CustomerReviewDto updated) {
    if (!state.hasLoadedOnce) return;
    final idx = state.items.indexWhere((item) => item.id == updated.id);
    if (idx == -1) {
      load(forceRefresh: true);
      return;
    }
    final nextItems = List<CustomerReviewDto>.from(state.items);
    nextItems[idx] = updated;
    state = state.copyWith(items: nextItems);
  }
}

final myReviewsControllerProvider =
    NotifierProvider<MyReviewsController, MyReviewsState>(
  MyReviewsController.new,
);

/// Fetches customer-owned review details (`GET /api/v1/reviews/:reviewId`).
final reviewDetailProvider =
    FutureProvider.autoDispose.family<CustomerReviewDto, String>(
  (ref, reviewId) {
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
    return ref.read(reviewRepositoryProvider).getMyReviewDetail(reviewId);
  },
);

class ReviewMutationState {
  final bool isSubmitting;
  final String? errorMessage;

  const ReviewMutationState({
    this.isSubmitting = false,
    this.errorMessage,
  });

  ReviewMutationState copyWith({
    bool? isSubmitting,
    String? errorMessage,
    bool clearError = false,
  }) {
    return ReviewMutationState(
      isSubmitting: isSubmitting ?? this.isSubmitting,
      errorMessage: clearError ? null : (errorMessage ?? this.errorMessage),
    );
  }
}

class ReviewMutationController extends AutoDisposeNotifier<ReviewMutationState> {
  @override
  ReviewMutationState build() => const ReviewMutationState();

  Future<CustomerReviewDto?> createReview({
    String? queueEntryId,
    String? appointmentId,
    String? serviceId,
    String? businessId,
    required int rating,
    String? comment,
    List<String>? tags,
  }) async {
    if (state.isSubmitting) return null;
    if (!ref.read(authControllerProvider).isAuthenticated) {
      state = const ReviewMutationState(
        errorMessage: 'Please log in to submit a review.',
      );
      return null;
    }

    state = const ReviewMutationState(isSubmitting: true);

    try {
      final created = await ref.read(reviewRepositoryProvider).createReview(
            queueEntryId: queueEntryId,
            appointmentId: appointmentId,
            serviceId: serviceId,
            rating: rating,
            comment: comment,
            tags: tags,
          );
      state = const ReviewMutationState();

      if (ref.read(myReviewsControllerProvider).hasLoadedOnce) {
        await ref
            .read(myReviewsControllerProvider.notifier)
            .load(forceRefresh: true);
      }
      _refreshBusinessReviewAggregates(ref, businessId ?? created.business.id);
      return created;
    } on ApiException catch (error) {
      state = ReviewMutationState(errorMessage: error.message);
      return null;
    } catch (_) {
      state = const ReviewMutationState(
        errorMessage: 'Unable to submit review. Please try again.',
      );
      return null;
    }
  }

  Future<CustomerReviewDto?> updateReview({
    required CustomerReviewDto existing,
    required int rating,
    String? comment,
    required List<String> tags,
  }) async {
    if (state.isSubmitting) return null;
    if (!ref.read(authControllerProvider).isAuthenticated) {
      state = const ReviewMutationState(
        errorMessage: 'Please log in to update your review.',
      );
      return null;
    }

    state = const ReviewMutationState(isSubmitting: true);

    final trimmed = comment?.trim() ?? '';
    final shouldClearComment =
        trimmed.isEmpty && existing.comment != null && existing.comment!.isNotEmpty;

    try {
      final updated = await ref.read(reviewRepositoryProvider).updateReview(
            reviewId: existing.id,
            rating: rating,
            comment: trimmed.isEmpty ? null : trimmed,
            clearComment: shouldClearComment,
            tags: tags,
          );
      state = const ReviewMutationState();

      ref.read(myReviewsControllerProvider.notifier).upsertLocalReview(updated);
      ref.invalidate(reviewDetailProvider(existing.id));
      _refreshBusinessReviewAggregates(ref, existing.business.id);
      return updated;
    } on ApiException catch (error) {
      state = ReviewMutationState(errorMessage: error.message);
      return null;
    } catch (_) {
      state = const ReviewMutationState(
        errorMessage: 'Unable to update review. Please try again.',
      );
      return null;
    }
  }

  Future<ReviewReportResultDto?> reportReview({
    required String reviewId,
    required String businessId,
    required String reason,
    String? details,
  }) async {
    if (state.isSubmitting) return null;
    if (!ref.read(authControllerProvider).isAuthenticated) {
      state = const ReviewMutationState(
        errorMessage: 'Please log in to report a review.',
      );
      return null;
    }

    state = const ReviewMutationState(isSubmitting: true);

    try {
      final result = await ref.read(reviewRepositoryProvider).reportReview(
            reviewId: reviewId,
            reason: reason,
            details: details,
          );
      state = const ReviewMutationState();
      _refreshBusinessReviewAggregates(ref, businessId);
      return result;
    } on ApiException catch (error) {
      state = ReviewMutationState(errorMessage: error.message);
      return null;
    } catch (_) {
      state = const ReviewMutationState(
        errorMessage: 'Unable to report review. Please try again.',
      );
      return null;
    }
  }
}

final reviewMutationControllerProvider =
    AutoDisposeNotifierProvider<ReviewMutationController, ReviewMutationState>(
  ReviewMutationController.new,
);
