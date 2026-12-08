import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../constant/color_constants.dart';
import '../../core/network/api_exception.dart';
import '../../core/utils/branch_time.dart';
import '../../data/models/review_models.dart';
import '../../data/models/support_models.dart';
import '../auth_screens/providers/auth_provider.dart';
import '../create_support_ticket_screen/create_support_ticket_screen.dart';
import '../rate_review_screen/providers/review_provider.dart';
import '../rate_review_screen/rate_review_screen.dart';

class MyReviewsScreen extends ConsumerStatefulWidget {
  const MyReviewsScreen({super.key});

  @override
  ConsumerState<MyReviewsScreen> createState() => _MyReviewsScreenState();
}

class _MyReviewsScreenState extends ConsumerState<MyReviewsScreen> {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      if (ref.read(authControllerProvider).isAuthenticated) {
        ref.read(myReviewsControllerProvider.notifier).ensureLoaded();
      }
    });
  }

  Future<void> _confirmDelete(CustomerReviewDto review) async {
    final confirmed = await showDialog<bool>(
      context: context,
      builder: (ctx) => AlertDialog(
        title: const Text('Delete Review?'),
        content: Text(
          'Remove your ${review.rating}-star review for ${review.business.name}?',
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(false),
            child: const Text('Cancel'),
          ),
          TextButton(
            onPressed: () => Navigator.of(ctx).pop(true),
            child: const Text(
              'Delete',
              style: TextStyle(color: Color(0xFFEF4444)),
            ),
          ),
        ],
      ),
    );
    if (confirmed != true || !mounted) return;

    final deleted = await ref
        .read(myReviewsControllerProvider.notifier)
        .deleteReview(review);
    if (!mounted) return;
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
        content: Text(
          deleted
              ? 'Review deleted.'
              : (ref.read(myReviewsControllerProvider).actionError ??
                  'Unable to delete review.'),
        ),
      ),
    );
  }

  void _openDetailSheet(String reviewId) {
    showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.white,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(20)),
      ),
      builder: (_) => _ReviewDetailSheet(reviewId: reviewId),
    );
  }

  @override
  Widget build(BuildContext context) {
    final authState = ref.watch(authControllerProvider);
    final reviewsState = ref.watch(myReviewsControllerProvider);

    return Scaffold(
      backgroundColor: ColorConstants.scaffoldBackground,
      appBar: AppBar(
        backgroundColor: Colors.transparent,
        elevation: 0,
        leading: IconButton(
          onPressed: () => Navigator.of(context).pop(),
          icon: const Icon(
            Icons.chevron_left_rounded,
            size: 32,
            color: ColorConstants.textHeadline,
          ),
          splashRadius: 24,
        ),
        title: const Text(
          'My Reviews',
          style: TextStyle(
            fontSize: 19,
            fontWeight: FontWeight.w800,
            color: ColorConstants.textHeadline,
          ),
        ),
      ),
      body: SafeArea(
        child: !authState.isAuthenticated
            ? const Center(
                child: Padding(
                  padding: EdgeInsets.symmetric(horizontal: 24),
                  child: Text(
                    'Please log in to view your reviews.',
                    textAlign: TextAlign.center,
                    style: TextStyle(color: ColorConstants.textBody),
                  ),
                ),
              )
            : Column(
                children: [
                  _buildRatingFilterBar(reviewsState.ratingFilter),
                  const SizedBox(height: 10),
                  Expanded(child: _buildBody(reviewsState)),
                ],
              ),
      ),
    );
  }

  Widget _buildRatingFilterBar(int? selectedRating) {
    return SizedBox(
      height: 40,
      child: ListView(
        scrollDirection: Axis.horizontal,
        padding: const EdgeInsets.symmetric(horizontal: 20),
        children: [
          _RatingChip(
            label: 'All',
            isSelected: selectedRating == null,
            onTap: () => ref
                .read(myReviewsControllerProvider.notifier)
                .selectRatingFilter(null),
          ),
          for (var stars = 5; stars >= 1; stars--) ...[
            const SizedBox(width: 8),
            _RatingChip(
              label: '$stars ★',
              isSelected: selectedRating == stars,
              onTap: () => ref
                  .read(myReviewsControllerProvider.notifier)
                  .selectRatingFilter(selectedRating == stars ? null : stars),
            ),
          ],
        ],
      ),
    );
  }

  Widget _buildBody(MyReviewsState state) {
    if (state.isLoading && state.items.isEmpty) {
      return const Center(child: CircularProgressIndicator());
    }

    if (state.errorMessage != null && state.items.isEmpty) {
      return Center(
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 24),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Text(
                state.errorMessage!,
                textAlign: TextAlign.center,
                style: const TextStyle(color: ColorConstants.textBody),
              ),
              const SizedBox(height: 12),
              ElevatedButton(
                onPressed: () => ref
                    .read(myReviewsControllerProvider.notifier)
                    .load(forceRefresh: true),
                child: const Text('Retry'),
              ),
            ],
          ),
        ),
      );
    }

    if (state.items.isEmpty) {
      return const Center(
        child: Padding(
          padding: EdgeInsets.symmetric(horizontal: 32),
          child: Text(
            'No reviews yet. Completed visits and appointments can be reviewed from their details.',
            textAlign: TextAlign.center,
            style: TextStyle(color: ColorConstants.textBody, fontSize: 14),
          ),
        ),
      );
    }

    return RefreshIndicator(
      onRefresh: () => ref
          .read(myReviewsControllerProvider.notifier)
          .load(forceRefresh: true),
      child: ListView.builder(
        physics: const AlwaysScrollableScrollPhysics(),
        padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 6),
        itemCount: state.items.length + (state.hasNext ? 1 : 0),
        itemBuilder: (context, index) {
          if (index == state.items.length) {
            return Padding(
              padding: const EdgeInsets.symmetric(vertical: 12),
              child: Center(
                child: state.isLoadingMore
                    ? const CircularProgressIndicator()
                    : OutlinedButton(
                        onPressed: () => ref
                            .read(myReviewsControllerProvider.notifier)
                            .loadMore(),
                        child: const Text('Load More'),
                      ),
              ),
            );
          }

          final review = state.items[index];
          final isDeleting = state.deletingIds.contains(review.id);
          return _CustomerReviewCard(
            review: review,
            isDeleting: isDeleting,
            onTap: () => _openDetailSheet(review.id),
            onEdit: () async {
              await Navigator.of(context).push(
                MaterialPageRoute(
                  builder: (_) => RateReviewScreen(existingReview: review),
                ),
              );
            },
            onDelete: () => _confirmDelete(review),
            onDispute: () {
              Navigator.of(context).push(
                MaterialPageRoute(
                  builder: (_) => CreateSupportTicketScreen(
                    defaultCategory: SupportCategory.reviewDispute,
                    reviewId: review.id,
                    relatedEntityLabel: 'Review for ${review.business.name}',
                  ),
                ),
              );
            },
          );
        },
      ),
    );
  }
}

class _RatingChip extends StatelessWidget {
  final String label;
  final bool isSelected;
  final VoidCallback onTap;

  const _RatingChip({
    required this.label,
    required this.isSelected,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    return GestureDetector(
      onTap: onTap,
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 8),
        decoration: BoxDecoration(
          color: isSelected
              ? ColorConstants.primaryBlue
              : const Color(0xFFF1F5F9),
          borderRadius: BorderRadius.circular(20),
        ),
        child: Center(
          child: Text(
            label,
            style: TextStyle(
              fontSize: 13,
              fontWeight: FontWeight.w700,
              color: isSelected ? Colors.white : ColorConstants.textHeadline,
            ),
          ),
        ),
      ),
    );
  }
}

class _CustomerReviewCard extends StatelessWidget {
  final CustomerReviewDto review;
  final bool isDeleting;
  final VoidCallback onTap;
  final VoidCallback onEdit;
  final VoidCallback onDelete;
  final VoidCallback onDispute;

  const _CustomerReviewCard({
    required this.review,
    required this.isDeleting,
    required this.onTap,
    required this.onEdit,
    required this.onDelete,
    required this.onDispute,
  });

  @override
  Widget build(BuildContext context) {
    return Container(
      margin: const EdgeInsets.only(bottom: 14),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: const Color(0xFFF1F5F9)),
        boxShadow: const [
          BoxShadow(
            color: Color(0x0A0F172A),
            blurRadius: 8,
            offset: Offset(0, 3),
          ),
        ],
      ),
      child: InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(16),
        child: Padding(
          padding: const EdgeInsets.all(16),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  Expanded(
                    child: Text(
                      review.business.name,
                      style: const TextStyle(
                        fontSize: 15,
                        fontWeight: FontWeight.w800,
                        color: ColorConstants.textHeadline,
                      ),
                    ),
                  ),
                  Row(
                    children: [
                      const Icon(
                        Icons.star_rounded,
                        size: 16,
                        color: ColorConstants.starRatingYellow,
                      ),
                      const SizedBox(width: 2),
                      Text(
                        '${review.rating}',
                        style: const TextStyle(
                          fontWeight: FontWeight.w800,
                          color: ColorConstants.textHeadline,
                        ),
                      ),
                    ],
                  ),
                ],
              ),
              const SizedBox(height: 4),
              Text(
                [
                  review.branch.name,
                  review.sourceType.displayLabel,
                  if (review.service != null) review.service!.name,
                ].join(' • '),
                style: const TextStyle(
                  fontSize: 12,
                  color: ColorConstants.textLight,
                ),
              ),
              if (review.comment != null && review.comment!.isNotEmpty) ...[
                const SizedBox(height: 8),
                Text(
                  review.comment!,
                  style: const TextStyle(
                    fontSize: 13,
                    color: ColorConstants.textBody,
                  ),
                ),
              ],
              if (review.tags.isNotEmpty) ...[
                const SizedBox(height: 8),
                Wrap(
                  spacing: 6,
                  runSpacing: 6,
                  children: review.tags
                      .map(
                        (tag) => Container(
                          padding: const EdgeInsets.symmetric(
                            horizontal: 8,
                            vertical: 3,
                          ),
                          decoration: BoxDecoration(
                            color: const Color(0xFFEFF6FF),
                            borderRadius: BorderRadius.circular(8),
                          ),
                          child: Text(
                            tag,
                            style: const TextStyle(
                              fontSize: 11,
                              fontWeight: FontWeight.w600,
                              color: ColorConstants.primaryBlue,
                            ),
                          ),
                        ),
                      )
                      .toList(),
                ),
              ],
              if (review.businessResponse != null &&
                  review.businessResponse!.text.isNotEmpty) ...[
                const SizedBox(height: 10),
                Container(
                  width: double.infinity,
                  padding: const EdgeInsets.all(10),
                  decoration: BoxDecoration(
                    color: const Color(0xFFF8FAFC),
                    borderRadius: BorderRadius.circular(10),
                  ),
                  child: Text(
                    'Business response: ${review.businessResponse!.text}',
                    style: const TextStyle(
                      fontSize: 12,
                      color: ColorConstants.textHeadline,
                    ),
                  ),
                ),
              ],
              const SizedBox(height: 10),
              Row(
                children: [
                  Container(
                    padding:
                        const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                    decoration: BoxDecoration(
                      color: const Color(0xFFF1F5F9),
                      borderRadius: BorderRadius.circular(8),
                    ),
                    child: Text(
                      review.moderationStatus.displayLabel,
                      style: const TextStyle(
                        fontSize: 11,
                        fontWeight: FontWeight.w600,
                        color: ColorConstants.textBody,
                      ),
                    ),
                  ),
                  const Spacer(),
                  TextButton(
                    onPressed: isDeleting ? null : onEdit,
                    child: const Text('Edit'),
                  ),
                  TextButton(
                    onPressed: isDeleting ? null : onDelete,
                    child: isDeleting
                        ? const SizedBox(
                            width: 14,
                            height: 14,
                            child: CircularProgressIndicator(strokeWidth: 2),
                          )
                        : const Text(
                            'Delete',
                            style: TextStyle(color: Color(0xFFEF4444)),
                          ),
                  ),
                  TextButton(
                    onPressed: isDeleting ? null : onDispute,
                    child: const Text('Support'),
                  ),
                ],
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _ReviewDetailSheet extends ConsumerWidget {
  final String reviewId;

  const _ReviewDetailSheet({required this.reviewId});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final detailAsync = ref.watch(reviewDetailProvider(reviewId));

    return Padding(
      padding: const EdgeInsets.fromLTRB(20, 20, 20, 28),
      child: detailAsync.when(
        loading: () => const SizedBox(
          height: 160,
          child: Center(child: CircularProgressIndicator()),
        ),
        error: (error, _) {
          final msg = error is ApiException
              ? error.message
              : 'Unable to load review details.';
          return SizedBox(
            height: 160,
            child: Center(child: Text(msg)),
          );
        },
        data: (review) => Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            Row(
              children: [
                Expanded(
                  child: Text(
                    review.business.name,
                    style: const TextStyle(
                      fontSize: 18,
                      fontWeight: FontWeight.w800,
                      color: ColorConstants.textHeadline,
                    ),
                  ),
                ),
                Text(
                  '${review.rating}/5 ★',
                  style: const TextStyle(
                    fontSize: 16,
                    fontWeight: FontWeight.w800,
                    color: ColorConstants.starRatingYellow,
                  ),
                ),
              ],
            ),
            const SizedBox(height: 6),
            Text(
              '${review.branch.name} • ${review.sourceType.displayLabel} • ${BranchTimeHelper.formatShortDateTime(review.createdAt, null)}',
              style: const TextStyle(
                fontSize: 12,
                color: ColorConstants.textLight,
              ),
            ),
            if (review.comment != null && review.comment!.isNotEmpty) ...[
              const SizedBox(height: 12),
              Text(
                review.comment!,
                style: const TextStyle(
                  fontSize: 14,
                  color: ColorConstants.textHeadline,
                ),
              ),
            ],
            if (review.tags.isNotEmpty) ...[
              const SizedBox(height: 12),
              Wrap(
                spacing: 6,
                runSpacing: 6,
                children: review.tags
                    .map(
                      (t) => Chip(
                        label: Text(t),
                        visualDensity: VisualDensity.compact,
                      ),
                    )
                    .toList(),
              ),
            ],
            if (review.businessResponse != null &&
                review.businessResponse!.text.isNotEmpty) ...[
              const SizedBox(height: 12),
              Text(
                'Business response: ${review.businessResponse!.text}',
                style: const TextStyle(
                  fontSize: 13,
                  fontWeight: FontWeight.w600,
                  color: ColorConstants.textBody,
                ),
              ),
            ],
          ],
        ),
      ),
    );
  }
}
