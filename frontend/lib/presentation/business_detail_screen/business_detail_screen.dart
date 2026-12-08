import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../constant/color_constants.dart';
import '../../constant/dimen_constants.dart';
import '../../core/network/api_exception.dart';
import '../../data/models/discovery_models.dart';
import '../../data/models/queue_models.dart';
import '../auth_screens/providers/auth_provider.dart';
import '../favorites_screen/providers/favorites_provider.dart';
import '../queue_info_screen/queue_info_screen.dart';
import '../queue_tracker_screen/providers/queue_provider.dart';
import '../rate_review_screen/providers/review_provider.dart';
import 'providers/business_detail_provider.dart';
import 'widgets/detail_bottom_actions.dart';
import 'widgets/detail_header_image.dart';
import 'widgets/detail_info_section.dart';
import 'widgets/detail_tabs_bar.dart';
import 'widgets/services_list_view.dart';

class BusinessDetailScreen extends ConsumerWidget {
  final String? businessId;
  final String? initialBranchId;
  final String? title;
  final String? rating;
  final String? location;
  final String? imageAsset;

  const BusinessDetailScreen({
    super.key,
    this.businessId,
    this.initialBranchId,
    this.title,
    this.rating,
    this.location,
    this.imageAsset,
  });

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final id = businessId;
    if (id == null || id.isEmpty) {
      return Scaffold(
        backgroundColor: ColorConstants.scaffoldBackground,
        appBar: AppBar(
          backgroundColor: Colors.transparent,
          elevation: 0,
        ),
        body: const Center(
          child: Text(
            'Business details unavailable.',
            style: TextStyle(
              fontSize: DimenConstants.fontSizeBody,
              color: ColorConstants.textBody,
            ),
          ),
        ),
      );
    }

    ref.listen<String?>(
      favoritesControllerProvider.select((s) => s.errorMessage),
      (previous, next) {
        if (next != null && next != previous && context.mounted) {
          ScaffoldMessenger.of(context).showSnackBar(
            SnackBar(
              content: Text(next),
              behavior: SnackBarBehavior.floating,
              duration: const Duration(seconds: 2),
            ),
          );
          ref.read(favoritesControllerProvider.notifier).clearError();
        }
      },
    );

    final businessAsync = ref.watch(businessDetailProvider(id));
    final currentTab = ref.watch(businessDetailTabProvider(id));
    final selectedBranchId = ref.watch(selectedBranchIdProvider(id));

    return businessAsync.when(
      loading: () => Scaffold(
        backgroundColor: ColorConstants.scaffoldBackground,
        appBar: AppBar(backgroundColor: Colors.transparent, elevation: 0),
        body: const Center(child: CircularProgressIndicator()),
      ),
      error: (error, _) {
        final message = error is ApiException
            ? error.message
            : 'Unable to load business details.';
        return Scaffold(
          backgroundColor: ColorConstants.scaffoldBackground,
          appBar: AppBar(backgroundColor: Colors.transparent, elevation: 0),
          body: Center(
            child: Padding(
              padding: const EdgeInsets.symmetric(horizontal: 24),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Text(
                    message,
                    textAlign: TextAlign.center,
                    style: const TextStyle(color: ColorConstants.textBody),
                  ),
                  const SizedBox(height: 12),
                  ElevatedButton(
                    onPressed: () => ref.invalidate(businessDetailProvider(id)),
                    child: const Text('Retry'),
                  ),
                ],
              ),
            ),
          ),
        );
      },
      data: (business) {
        final effectiveBranch = _resolveSelectedBranch(
          business.branches,
          selectedBranchId ?? initialBranchId,
        );
        final branchLocation = effectiveBranch?.formatLocation() ??
            location ??
            'Location unavailable';

        return Scaffold(
          backgroundColor: ColorConstants.scaffoldBackground,
          bottomNavigationBar: DetailBottomActions(
            businessId: business.id,
            businessName: business.name,
            branchId: effectiveBranch?.id,
            branchName: effectiveBranch?.name,
          ),
          body: SingleChildScrollView(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                // 1. Top Image Banner with Floating Back, Favorite & Share Buttons
                DetailHeaderImage(
                  businessId: business.id,
                  imageUrl: business.logo,
                  imageAsset: imageAsset,
                ),

                Padding(
                  padding: const EdgeInsets.symmetric(
                    horizontal: DimenConstants.screenHorizontalPadding,
                    vertical: DimenConstants.spacingMedium,
                  ),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      // 2. Business Title, Status Badge, Rating, Location & Branch Selector
                      DetailInfoSection(
                        title: business.name,
                        rating: business.rating.formatDisplay(),
                        location: branchLocation,
                        branches: business.branches,
                        selectedBranchId: effectiveBranch?.id,
                        onBranchSelected: (branchId) {
                          ref
                              .read(selectedBranchIdProvider(id).notifier)
                              .selectBranch(branchId);
                        },
                      ),

                      const SizedBox(height: DimenConstants.spacingMedium),

                      if (effectiveBranch != null) ...[
                        _BranchQueueSummaryCard(
                          branchId: effectiveBranch.id,
                          branchName: effectiveBranch.name,
                          businessId: business.id,
                          businessName: business.name,
                        ),
                        const SizedBox(height: DimenConstants.spacingMedium),
                      ],

                      // 3. Segmented Tabs Bar: Services | About | Reviews
                      DetailTabsBar(businessId: business.id),

                      const SizedBox(height: DimenConstants.spacingLarge - 4),

                      // 4. Tab Content
                      if (currentTab.isServices)
                        ServicesListView(branchId: effectiveBranch?.id),

                      if (currentTab.isAbout)
                        _AboutTabContent(
                          business: business,
                          selectedBranchId: effectiveBranch?.id,
                          onSelectBranch: (branchId) {
                            ref
                                .read(selectedBranchIdProvider(id).notifier)
                                .selectBranch(branchId);
                          },
                        ),

                      if (currentTab.isReviews)
                        _ReviewsTabContent(business: business),

                      const SizedBox(height: DimenConstants.spacingLarge),
                    ],
                  ),
                ),
              ],
            ),
          ),
        );
      },
    );
  }

  BranchDto? _resolveSelectedBranch(
    List<BranchDto> branches,
    String? candidateId,
  ) {
    if (branches.isEmpty) return null;
    if (candidateId != null) {
      for (final branch in branches) {
        if (branch.id == candidateId) return branch;
      }
    }
    return branches.first;
  }
}

class _BranchQueueSummaryCard extends ConsumerWidget {
  final String branchId;
  final String branchName;
  final String businessId;
  final String businessName;

  const _BranchQueueSummaryCard({
    required this.branchId,
    required this.branchName,
    required this.businessId,
    required this.businessName,
  });

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final queueAsync = ref.watch(branchQueueInfoProvider(branchId));

    return queueAsync.when(
      loading: () => Container(
        width: double.infinity,
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
        decoration: BoxDecoration(
          color: const Color(0xFFF8FAFC),
          borderRadius: BorderRadius.circular(14),
          border: Border.all(color: const Color(0xFFE2E8F0)),
        ),
        child: const Row(
          children: [
            SizedBox(
              width: 16,
              height: 16,
              child: CircularProgressIndicator(strokeWidth: 2),
            ),
            SizedBox(width: 10),
            Text(
              'Checking live queue status...',
              style: TextStyle(
                fontSize: 13,
                color: ColorConstants.textBody,
              ),
            ),
          ],
        ),
      ),
      error: (error, stackTrace) => const SizedBox.shrink(),
      data: (info) {
        final isOpen = info.isAcceptingRequests;
        final waitingTotal = info.lanes.fold<int>(
          0,
          (sum, lane) => sum + (lane.waitingCount ?? 0),
        );
        final servingTokens = info.lanes
            .expand((lane) => lane.currentlyServing)
            .where((t) => t.isNotEmpty)
            .toList();

        return InkWell(
          onTap: () {
            Navigator.of(context).push(
              MaterialPageRoute(
                builder: (_) => QueueInfoScreen(
                  branchId: branchId,
                  branchName: branchName,
                  businessId: businessId,
                  businessName: businessName,
                ),
              ),
            );
          },
          borderRadius: BorderRadius.circular(14),
          child: Container(
            width: double.infinity,
            padding: const EdgeInsets.all(14),
            decoration: BoxDecoration(
              color:
                  isOpen ? const Color(0xFFEFF6FF) : const Color(0xFFF8FAFC),
              borderRadius: BorderRadius.circular(14),
              border: Border.all(
                color: isOpen
                    ? const Color(0xFFBFDBFE)
                    : const Color(0xFFE2E8F0),
              ),
            ),
            child: Row(
              children: [
                Icon(
                  Icons.groups_rounded,
                  color: isOpen
                      ? ColorConstants.primaryBlue
                      : ColorConstants.textBody,
                  size: 24,
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        children: [
                          Text(
                            info.availabilityLabel,
                            style: TextStyle(
                              fontSize: 13,
                              fontWeight: FontWeight.w700,
                              color: isOpen
                                  ? ColorConstants.primaryBlue
                                  : ColorConstants.textHeadline,
                            ),
                          ),
                          if (info.branch.operatingModel != null) ...[
                            const SizedBox(width: 8),
                            Container(
                              padding: const EdgeInsets.symmetric(
                                horizontal: 6,
                                vertical: 2,
                              ),
                              decoration: BoxDecoration(
                                color: Colors.white,
                                borderRadius: BorderRadius.circular(6),
                              ),
                              child: Text(
                                info.branch.operatingModel!,
                                style: const TextStyle(
                                  fontSize: 10,
                                  fontWeight: FontWeight.w700,
                                  color: ColorConstants.textBody,
                                ),
                              ),
                            ),
                          ],
                        ],
                      ),
                      const SizedBox(height: 3),
                      Text(
                        _subtitle(info, waitingTotal, servingTokens),
                        style: const TextStyle(
                          fontSize: 12,
                          color: ColorConstants.textBody,
                        ),
                      ),
                    ],
                  ),
                ),
                const Icon(
                  Icons.chevron_right_rounded,
                  color: ColorConstants.textLight,
                ),
              ],
            ),
          ),
        );
      },
    );
  }

  String _subtitle(
    BranchQueueInfoDto info,
    int waitingTotal,
    List<String> servingTokens,
  ) {
    if (!info.hasActiveSession) {
      return info.availabilityDescription;
    }
    final parts = <String>[
      if (servingTokens.isNotEmpty) 'Serving: ${servingTokens.join(', ')}',
      'Waiting: $waitingTotal',
    ];
    return '${parts.join(' • ')} • Tap for lane details';
  }
}

class _AboutTabContent extends StatelessWidget {
  final BusinessDetailsDto business;
  final String? selectedBranchId;
  final ValueChanged<String> onSelectBranch;

  const _AboutTabContent({
    required this.business,
    required this.selectedBranchId,
    required this.onSelectBranch,
  });

  @override
  Widget build(BuildContext context) {
    final description = business.description?.trim();
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        if (description != null && description.isNotEmpty) ...[
          Text(
            description,
            style: const TextStyle(
              fontSize: DimenConstants.fontSizeBody,
              color: ColorConstants.textBody,
              height: 1.45,
            ),
          ),
          const SizedBox(height: 18),
        ],
        const Text(
          'Branches',
          style: TextStyle(
            fontSize: DimenConstants.fontSizeSubtitle,
            fontWeight: FontWeight.w700,
            color: ColorConstants.textHeadline,
          ),
        ),
        const SizedBox(height: 10),
        if (business.branches.isEmpty)
          const Text(
            'No active branches available.',
            style: TextStyle(color: ColorConstants.textBody),
          )
        else
          ...business.branches.map(
            (branch) => Padding(
              padding: const EdgeInsets.only(bottom: 10),
              child: InkWell(
                onTap: () => onSelectBranch(branch.id),
                borderRadius: BorderRadius.circular(12),
                child: Container(
                  width: double.infinity,
                  padding: const EdgeInsets.all(12),
                  decoration: BoxDecoration(
                    color: branch.id == selectedBranchId
                        ? ColorConstants.lightBlueBackground
                        : ColorConstants.inputBackground,
                    borderRadius: BorderRadius.circular(12),
                    border: Border.all(
                      color: branch.id == selectedBranchId
                          ? ColorConstants.primaryBlue
                          : ColorConstants.subtleBorder,
                    ),
                  ),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Text(
                        branch.name,
                        style: const TextStyle(
                          fontWeight: FontWeight.w700,
                          color: ColorConstants.textHeadline,
                        ),
                      ),
                      const SizedBox(height: 2),
                      Text(
                        branch.formatLocation(),
                        style: const TextStyle(
                          fontSize: 13,
                          color: ColorConstants.textBody,
                        ),
                      ),
                      if (branch.phone != null && branch.phone!.isNotEmpty) ...[
                        const SizedBox(height: 2),
                        Text(
                          branch.phone!,
                          style: const TextStyle(
                            fontSize: 12,
                            color: ColorConstants.textLight,
                          ),
                        ),
                      ],
                    ],
                  ),
                ),
              ),
            ),
          ),
      ],
    );
  }
}

class _ReviewsTabContent extends ConsumerWidget {
  final BusinessDetailsDto business;

  const _ReviewsTabContent({required this.business});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final reviewsAsync = ref.watch(businessReviewsProvider(business.id));

    return reviewsAsync.when(
      loading: () => const Padding(
        padding: EdgeInsets.symmetric(vertical: 24),
        child: Center(child: CircularProgressIndicator()),
      ),
      error: (error, _) {
        final message =
            error is ApiException ? error.message : 'Unable to load reviews.';
        return Padding(
          padding: const EdgeInsets.symmetric(vertical: 16),
          child: Column(
            children: [
              Text(
                message,
                textAlign: TextAlign.center,
                style: const TextStyle(color: ColorConstants.textBody),
              ),
              const SizedBox(height: 8),
              TextButton(
                onPressed: () =>
                    ref.invalidate(businessReviewsProvider(business.id)),
                child: const Text('Retry'),
              ),
            ],
          ),
        );
      },
      data: (page) {
        return Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            if (page.items.isEmpty)
              const Padding(
                padding: EdgeInsets.symmetric(vertical: 16),
                child: Center(
                  child: Text(
                    'No customer reviews yet.',
                    style: TextStyle(
                      fontSize: DimenConstants.fontSizeBody,
                      color: ColorConstants.textBody,
                    ),
                  ),
                ),
              )
            else
              ...page.items.map(
                (review) => Container(
                  width: double.infinity,
                  margin: const EdgeInsets.only(bottom: 12),
                  padding: const EdgeInsets.all(14),
                  decoration: BoxDecoration(
                    color: ColorConstants.cardBackground,
                    borderRadius: BorderRadius.circular(14),
                    border: Border.all(color: ColorConstants.subtleBorder),
                  ),
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    children: [
                      Row(
                        mainAxisAlignment: MainAxisAlignment.spaceBetween,
                        children: [
                          Expanded(
                            child: Text(
                              review.customerName,
                              style: const TextStyle(
                                fontWeight: FontWeight.w700,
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
                                  fontWeight: FontWeight.w700,
                                  color: ColorConstants.textHeadline,
                                ),
                              ),
                            ],
                          ),
                        ],
                      ),
                      if (review.serviceName != null) ...[
                        const SizedBox(height: 2),
                        Text(
                          '${review.branchName} • ${review.serviceName}',
                          style: const TextStyle(
                            fontSize: 12,
                            color: ColorConstants.textLight,
                          ),
                        ),
                      ],
                      if (review.comment != null &&
                          review.comment!.trim().isNotEmpty) ...[
                        const SizedBox(height: 6),
                        Text(
                          review.comment!,
                          style: const TextStyle(
                            fontSize: 13,
                            color: ColorConstants.textBody,
                          ),
                        ),
                      ],
                      if (review.businessResponseText != null &&
                          review.businessResponseText!.trim().isNotEmpty) ...[
                        const SizedBox(height: 8),
                        Container(
                          width: double.infinity,
                          padding: const EdgeInsets.all(10),
                          decoration: BoxDecoration(
                            color: ColorConstants.inputBackground,
                            borderRadius: BorderRadius.circular(10),
                          ),
                          child: Text(
                            'Response: ${review.businessResponseText!}',
                            style: const TextStyle(
                              fontSize: 12,
                              color: ColorConstants.textHeadline,
                            ),
                          ),
                        ),
                      ],
                      if (ref.watch(authControllerProvider).isAuthenticated) ...[
                        const SizedBox(height: 6),
                        Align(
                          alignment: Alignment.centerRight,
                          child: TextButton.icon(
                            key: ValueKey('report-review-${review.id}'),
                            onPressed: () =>
                                _showReportReviewDialog(context, ref, review.id),
                            icon: const Icon(
                              Icons.flag_outlined,
                              size: 14,
                              color: ColorConstants.textLight,
                            ),
                            label: const Text(
                              'Report',
                              style: TextStyle(
                                fontSize: 12,
                                fontWeight: FontWeight.w600,
                                color: ColorConstants.textBody,
                              ),
                            ),
                          ),
                        ),
                      ],
                    ],
                  ),
                ),
              ),
            const SizedBox(height: 8),
            const Center(
              child: Text(
                'Reviews can be submitted after completing a visit or appointment.',
                textAlign: TextAlign.center,
                style: TextStyle(
                  fontSize: 12,
                  color: ColorConstants.textLight,
                ),
              ),
            ),
          ],
        );
      },
    );
  }

  Future<void> _showReportReviewDialog(
    BuildContext context,
    WidgetRef ref,
    String reviewId,
  ) async {
    final resultMessage = await showDialog<String>(
      context: context,
      builder: (_) => _ReportReviewDialog(
        reviewId: reviewId,
        businessId: business.id,
      ),
    );
    if (!context.mounted || resultMessage == null) return;
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(content: Text(resultMessage)),
    );
  }
}

class _ReportReviewDialog extends ConsumerStatefulWidget {
  final String reviewId;
  final String businessId;

  const _ReportReviewDialog({
    required this.reviewId,
    required this.businessId,
  });

  @override
  ConsumerState<_ReportReviewDialog> createState() =>
      _ReportReviewDialogState();
}

class _ReportReviewDialogState extends ConsumerState<_ReportReviewDialog> {
  final TextEditingController _reasonController = TextEditingController();
  final TextEditingController _detailsController = TextEditingController();
  String? _validationError;
  bool _submitting = false;

  @override
  void dispose() {
    _reasonController.dispose();
    _detailsController.dispose();
    super.dispose();
  }

  Future<void> _submit() async {
    final reason = _reasonController.text.trim();
    if (reason.length < 3) {
      setState(() => _validationError = 'Enter at least 3 characters.');
      return;
    }
    setState(() {
      _validationError = null;
      _submitting = true;
    });
    final result = await ref
        .read(reviewMutationControllerProvider.notifier)
        .reportReview(
          reviewId: widget.reviewId,
          businessId: widget.businessId,
          reason: reason,
          details: _detailsController.text,
        );
    if (!mounted) return;
    final msg = result != null
        ? 'Review reported. Thank you.'
        : (ref.read(reviewMutationControllerProvider).errorMessage ??
            'Unable to report review.');
    Navigator.of(context).pop(msg);
  }

  @override
  Widget build(BuildContext context) {
    return AlertDialog(
      title: const Text('Report Review'),
      content: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          TextField(
            controller: _reasonController,
            maxLength: 120,
            decoration: InputDecoration(
              labelText: 'Reason (min 3 chars)',
              errorText: _validationError,
            ),
          ),
          TextField(
            controller: _detailsController,
            maxLines: 3,
            maxLength: 1000,
            decoration: const InputDecoration(
              labelText: 'Additional details (optional)',
            ),
          ),
        ],
      ),
      actions: [
        TextButton(
          onPressed: _submitting ? null : () => Navigator.of(context).pop(),
          child: const Text('Cancel'),
        ),
        TextButton(
          onPressed: _submitting ? null : _submit,
          child: Text(_submitting ? 'Reporting...' : 'Report'),
        ),
      ],
    );
  }
}

