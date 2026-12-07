import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../constant/color_constants.dart';
import '../../constant/dimen_constants.dart';
import '../../core/network/api_exception.dart';
import '../../data/models/discovery_models.dart';
import '../favorites_screen/providers/favorites_provider.dart';
import '../rate_review_screen/rate_review_screen.dart';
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

                      const SizedBox(height: DimenConstants.spacingLarge),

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
                    ],
                  ),
                ),
              ),
            const SizedBox(height: 12),
            Center(
              child: OutlinedButton.icon(
                onPressed: () {
                  Navigator.of(context).push(
                    MaterialPageRoute(
                      builder: (_) => RateReviewScreen(
                        clinicName: business.name,
                        rating: business.rating.formatDisplay(),
                      ),
                    ),
                  );
                },
                icon: const Icon(
                  Icons.rate_review_outlined,
                  color: ColorConstants.primaryBlue,
                  size: 18,
                ),
                label: const Text(
                  'Write a Review',
                  style: TextStyle(
                    color: ColorConstants.primaryBlue,
                    fontWeight: FontWeight.w700,
                  ),
                ),
                style: OutlinedButton.styleFrom(
                  side: const BorderSide(
                    color: ColorConstants.primaryBlue,
                    width: 1.5,
                  ),
                  shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(20),
                  ),
                ),
              ),
            ),
          ],
        );
      },
    );
  }
}

