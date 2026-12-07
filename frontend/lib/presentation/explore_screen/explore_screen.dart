import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../constant/color_constants.dart';
import '../../constant/dimen_constants.dart';
import '../../data/models/discovery_models.dart';
import '../../data/models/favorite_models.dart';
import '../business_detail_screen/business_detail_screen.dart';
import '../favorites_screen/providers/favorites_provider.dart';
import '../select_location_screen/providers/location_provider.dart';
import 'providers/explore_provider.dart';
import 'widgets/category_filter_chips.dart';
import 'widgets/explore_business_card.dart';
import 'widgets/explore_top_bar.dart';

class ExploreScreen extends ConsumerStatefulWidget {
  const ExploreScreen({super.key});

  @override
  ConsumerState<ExploreScreen> createState() => _ExploreScreenState();
}

class _ExploreScreenState extends ConsumerState<ExploreScreen> {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      ref.read(exploreControllerProvider.notifier).ensureLoaded();
    });
  }

  void _openBusiness(
    BuildContext context, {
    required String businessId,
    String? branchId,
    String? title,
    String? rating,
    String? location,
  }) {
    Navigator.of(context).push(
      PageRouteBuilder(
        pageBuilder: (context, animation, secondaryAnimation) =>
            BusinessDetailScreen(
          businessId: businessId,
          initialBranchId: branchId,
          title: title,
          rating: rating,
          location: location,
        ),
        transitionsBuilder: (context, animation, secondaryAnimation, child) {
          const begin = Offset(1.0, 0.0);
          const end = Offset.zero;
          const curve = Curves.easeInOutCubic;
          final tween =
              Tween(begin: begin, end: end).chain(CurveTween(curve: curve));
          return SlideTransition(
            position: animation.drive(tween),
            child: child,
          );
        },
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final exploreState = ref.watch(exploreControllerProvider);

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

    return Scaffold(
      backgroundColor: ColorConstants.scaffoldBackground,
      body: SafeArea(
        child: Padding(
          padding: const EdgeInsets.symmetric(
            horizontal: DimenConstants.screenHorizontalPadding,
            vertical: DimenConstants.spacingSmall,
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              // 1. Search Bar & Filter Action Button
              const ExploreTopBar(),

              const SizedBox(height: DimenConstants.spacingMedium),

              // 2. Category Filter Pills Row
              const CategoryFilterChips(),

              const SizedBox(height: DimenConstants.spacingMedium),

              // 3. Dynamic Results Area
              Expanded(
                child: _buildBody(context, exploreState),
              ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _buildBody(BuildContext context, ExploreState exploreState) {
    if (exploreState.isLoading && exploreState.businesses.isEmpty) {
      return const Center(child: CircularProgressIndicator());
    }

    if (exploreState.errorMessage != null && exploreState.businesses.isEmpty) {
      return Center(
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 24),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              const Icon(
                Icons.error_outline_rounded,
                size: 40,
                color: ColorConstants.textLight,
              ),
              const SizedBox(height: 12),
              Text(
                exploreState.errorMessage!,
                textAlign: TextAlign.center,
                style: const TextStyle(
                  fontSize: DimenConstants.fontSizeBody,
                  color: ColorConstants.textBody,
                ),
              ),
              const SizedBox(height: 12),
              ElevatedButton(
                onPressed: () =>
                    ref.read(exploreControllerProvider.notifier).refresh(),
                child: const Text('Retry'),
              ),
            ],
          ),
        ),
      );
    }

    if (exploreState.needsSearchOrLocation) {
      return Center(
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 24),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              const Icon(
                Icons.search_rounded,
                size: 44,
                color: ColorConstants.primaryBlue,
              ),
              const SizedBox(height: 12),
              const Text(
                'Search businesses or enable location',
                textAlign: TextAlign.center,
                style: TextStyle(
                  fontSize: DimenConstants.fontSizeSubtitle,
                  fontWeight: FontWeight.w700,
                  color: ColorConstants.textHeadline,
                ),
              ),
              const SizedBox(height: 6),
              const Text(
                'Type a business or service name above, or allow location access to browse nearby.',
                textAlign: TextAlign.center,
                style: TextStyle(
                  fontSize: DimenConstants.fontSizeSmall,
                  color: ColorConstants.textBody,
                ),
              ),
              const SizedBox(height: 14),
              TextButton(
                onPressed: () async {
                  final loc = await ref
                      .read(locationControllerProvider.notifier)
                      .requestPermissionAndFetch();
                  if (loc.hasCoordinates && mounted) {
                    await ref
                        .read(exploreControllerProvider.notifier)
                        .refresh();
                  }
                },
                child: const Text('Enable Location'),
              ),
            ],
          ),
        ),
      );
    }

    final hasNoResults = exploreState.businesses.isEmpty &&
        exploreState.matchingServices.isEmpty;
    if (hasNoResults) {
      return RefreshIndicator(
        onRefresh: () =>
            ref.read(exploreControllerProvider.notifier).refresh(),
        child: ListView(
          physics: const AlwaysScrollableScrollPhysics(),
          children: const [
            SizedBox(height: 80),
            Icon(
              Icons.storefront_outlined,
              size: 46,
              color: ColorConstants.textLight,
            ),
            SizedBox(height: 12),
            Center(
              child: Text(
                'No matching businesses found',
                style: TextStyle(
                  fontSize: DimenConstants.fontSizeSubtitle,
                  fontWeight: FontWeight.w700,
                  color: ColorConstants.textHeadline,
                ),
              ),
            ),
            SizedBox(height: 6),
            Center(
              child: Text(
                'Try a different search term or category.',
                style: TextStyle(
                  fontSize: DimenConstants.fontSizeSmall,
                  color: ColorConstants.textBody,
                ),
              ),
            ),
          ],
        ),
      );
    }

    return RefreshIndicator(
      onRefresh: () => ref.read(exploreControllerProvider.notifier).refresh(),
      child: ListView(
        physics: const AlwaysScrollableScrollPhysics(),
        children: [
          ...exploreState.businesses.map((item) {
            final isFav = ref.watch(isBusinessFavoritedProvider(item.businessId));
            return Padding(
              padding: const EdgeInsets.only(
                bottom: DimenConstants.spacingMedium,
              ),
              child: ExploreBusinessCard(
                title: item.name,
                rating: item.ratingLabel,
                location: item.locationLabel,
                waitTime: item.queueStatusLabel,
                imageUrl: item.logoUrl,
                isBookmarked: isFav,
                onTap: () => _openBusiness(
                  context,
                  businessId: item.businessId,
                  branchId: item.branchId,
                  title: item.name,
                  rating: item.ratingLabel,
                  location: item.locationLabel,
                ),
                onBookmarkTap: () {
                  ref.read(favoritesControllerProvider.notifier).toggleFavorite(
                        type: FavoriteType.business,
                        targetId: item.businessId,
                      );
                },
              ),
            );
          }),

          if (exploreState.matchingServices.isNotEmpty) ...[
            const Padding(
              padding: EdgeInsets.symmetric(vertical: 8),
              child: Text(
                'Matching Services',
                style: TextStyle(
                  fontSize: DimenConstants.fontSizeSubtitle,
                  fontWeight: FontWeight.w800,
                  color: ColorConstants.textHeadline,
                ),
              ),
            ),
            ...exploreState.matchingServices.map(
              (svc) => _MatchingServiceTile(
                item: svc,
                onTap: () => _openBusiness(
                  context,
                  businessId: svc.business.id,
                  branchId: svc.branchId,
                  title: svc.business.name,
                  location: svc.branchAddress,
                ),
              ),
            ),
          ],

          if (exploreState.hasNextPage)
            Padding(
              padding: const EdgeInsets.symmetric(vertical: 8),
              child: Center(
                child: TextButton(
                  onPressed: exploreState.isLoadingMore
                      ? null
                      : () => ref
                          .read(exploreControllerProvider.notifier)
                          .loadMore(),
                  child: exploreState.isLoadingMore
                      ? const SizedBox(
                          width: 20,
                          height: 20,
                          child: CircularProgressIndicator(strokeWidth: 2),
                        )
                      : const Text('Load more'),
                ),
              ),
            ),
        ],
      ),
    );
  }
}

class _MatchingServiceTile extends ConsumerWidget {
  final SearchServiceItemDto item;
  final VoidCallback onTap;

  const _MatchingServiceTile({
    required this.item,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final isFav = ref.watch(isServiceFavoritedProvider(item.serviceId));

    return Padding(
      padding: const EdgeInsets.only(bottom: 10),
      child: InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(DimenConstants.radiusCard),
        child: Container(
          padding: const EdgeInsets.all(14),
          decoration: BoxDecoration(
            color: ColorConstants.cardBackground,
            borderRadius: BorderRadius.circular(DimenConstants.radiusCard),
            border: Border.all(color: ColorConstants.subtleBorder, width: 1.1),
          ),
          child: Row(
            children: [
              Container(
                width: 42,
                height: 42,
                decoration: BoxDecoration(
                  color: ColorConstants.lightBlueBackground,
                  borderRadius: BorderRadius.circular(10),
                ),
                child: const Icon(
                  Icons.medical_services_outlined,
                  color: ColorConstants.primaryBlue,
                  size: 20,
                ),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      item.serviceName,
                      style: const TextStyle(
                        fontSize: 15,
                        fontWeight: FontWeight.w700,
                        color: ColorConstants.textHeadline,
                      ),
                    ),
                    const SizedBox(height: 2),
                    Text(
                      '${item.business.name} • ${item.branchName}',
                      style: const TextStyle(
                        fontSize: 12,
                        color: ColorConstants.textBody,
                      ),
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                    ),
                    const SizedBox(height: 2),
                    Text(
                      '₹${item.price == item.price.roundToDouble() ? item.price.toInt() : item.price.toStringAsFixed(2)} • ${item.durationMinutes} min',
                      style: const TextStyle(
                        fontSize: 12,
                        fontWeight: FontWeight.w600,
                        color: ColorConstants.primaryBlue,
                      ),
                    ),
                  ],
                ),
              ),
              IconButton(
                onPressed: () {
                  ref.read(favoritesControllerProvider.notifier).toggleFavorite(
                        type: FavoriteType.service,
                        targetId: item.serviceId,
                      );
                },
                icon: Icon(
                  isFav
                      ? Icons.favorite_rounded
                      : Icons.favorite_border_rounded,
                  size: 20,
                  color: isFav
                      ? const Color(0xFFEF4444)
                      : ColorConstants.textLight,
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
