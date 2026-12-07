import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../constant/color_constants.dart';
import '../../../constant/dimen_constants.dart';
import '../../../constant/text_constants.dart';
import '../../../core/location/location_service.dart';
import '../../../data/models/home_models.dart';
import '../../auth_screens/auth_screen.dart';
import '../../business_detail_screen/business_detail_screen.dart';
import '../../select_location_screen/providers/location_provider.dart';
import '../providers/home_nav_provider.dart';
import '../providers/home_provider.dart';

class NearbyBusinessCard extends ConsumerWidget {
  const NearbyBusinessCard({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final homeState = ref.watch(homeControllerProvider);
    final locationState = ref.watch(locationControllerProvider);
    final nearbyPage = homeState.dashboard?.nearbyBusinesses;
    final items = nearbyPage?.items ?? const <NearbyBusinessDto>[];

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        // Section Header Row
        Row(
          mainAxisAlignment: MainAxisAlignment.spaceBetween,
          children: [
            const Text(
              TextConstants.nearbyBusinesses,
              style: TextStyle(
                fontSize: DimenConstants.fontSizeHeadline - 8,
                fontWeight: FontWeight.w800,
                color: ColorConstants.textHeadline,
                letterSpacing: -0.2,
              ),
            ),
            TextButton(
              onPressed: () {
                ref.read(homeNavProvider.notifier).selectTab(HomeNavTab.explore);
              },
              style: TextButton.styleFrom(
                foregroundColor: ColorConstants.primaryBlue,
                padding: EdgeInsets.zero,
                minimumSize: Size.zero,
                tapTargetSize: MaterialTapTargetSize.shrinkWrap,
              ),
              child: const Text(
                TextConstants.seeAllWithArrow,
                style: TextStyle(
                  fontSize: DimenConstants.fontSizeBody,
                  fontWeight: FontWeight.w700,
                ),
              ),
            ),
          ],
        ),

        const SizedBox(height: DimenConstants.spacingMedium),

        if (homeState.isLoading && homeState.dashboard == null)
          const Padding(
            padding: EdgeInsets.symmetric(vertical: 28),
            child: Center(child: CircularProgressIndicator()),
          )
        else if (homeState.requiresAuthentication)
          _StateInfoCard(
            icon: Icons.lock_outline_rounded,
            title: 'Sign in for personalized nearby businesses',
            subtitle: 'Guest preview can still search businesses in Explore.',
            actionLabel: 'Log In',
            onAction: () {
              Navigator.of(context).pushReplacement(
                MaterialPageRoute(builder: (_) => const AuthScreen()),
              );
            },
          )
        else if (homeState.errorMessage != null && homeState.dashboard == null)
          _StateInfoCard(
            icon: Icons.error_outline_rounded,
            title: 'Could not load nearby businesses',
            subtitle: homeState.errorMessage!,
            actionLabel: 'Retry',
            onAction: () => ref
                .read(homeControllerProvider.notifier)
                .loadHome(forceRefresh: true),
          )
        else if (!locationState.hasCoordinates)
          _StateInfoCard(
            icon: Icons.location_off_outlined,
            title: 'Location unavailable',
            subtitle: locationState.permission ==
                    AppLocationPermission.deniedForever
                ? 'Enable location permission in settings to see nearby businesses.'
                : 'Allow location access to discover businesses near you.',
            actionLabel: locationState.permission ==
                    AppLocationPermission.deniedForever
                ? 'Open Settings'
                : 'Enable Location',
            onAction: () async {
              final notifier = ref.read(locationControllerProvider.notifier);
              if (locationState.permission ==
                  AppLocationPermission.deniedForever) {
                await notifier.openAppSettings();
              } else {
                await notifier.requestPermissionAndFetch();
              }
            },
          )
        else if (items.isEmpty)
          const _StateInfoCard(
            icon: Icons.storefront_outlined,
            title: 'No nearby businesses found',
            subtitle: 'Try searching by name or category in Explore.',
          )
        else ...[
          ...items.map(
            (item) => Padding(
              padding: const EdgeInsets.only(bottom: DimenConstants.spacingMedium),
              child: _NearbyBusinessItemCard(item: item),
            ),
          ),
          if (nearbyPage?.pagination.hasNext == true)
            Center(
              child: TextButton(
                onPressed: homeState.isLoadingMoreNearby
                    ? null
                    : () => ref
                        .read(homeControllerProvider.notifier)
                        .loadMoreNearby(),
                child: homeState.isLoadingMoreNearby
                    ? const SizedBox(
                        width: 18,
                        height: 18,
                        child: CircularProgressIndicator(strokeWidth: 2),
                      )
                    : const Text('Load more nearby businesses'),
              ),
            ),
        ],
      ],
    );
  }
}

class _NearbyBusinessItemCard extends StatelessWidget {
  final NearbyBusinessDto item;

  const _NearbyBusinessItemCard({required this.item});

  @override
  Widget build(BuildContext context) {
    final logoUrl = item.business.logo;

    return InkWell(
      onTap: () {
        Navigator.of(context).push(
          PageRouteBuilder(
            pageBuilder: (context, animation, secondaryAnimation) =>
                BusinessDetailScreen(
              businessId: item.business.id,
              initialBranchId: item.branch.id,
              title: item.business.name,
              rating: item.rating.formatDisplay(),
              location: item.branch.formatDistanceLocation(),
            ),
            transitionsBuilder:
                (context, animation, secondaryAnimation, child) {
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
      },
      borderRadius: BorderRadius.circular(DimenConstants.radiusCard),
      child: Container(
        padding: const EdgeInsets.all(DimenConstants.spacingSmall + 2),
        decoration: BoxDecoration(
          color: ColorConstants.cardBackground,
          borderRadius: BorderRadius.circular(DimenConstants.radiusCard),
          border: Border.all(
            color: ColorConstants.subtleBorder,
            width: 1.1,
          ),
          boxShadow: const [
            BoxShadow(
              color: ColorConstants.shadowColor,
              blurRadius: 10,
              offset: Offset(0, 4),
            ),
          ],
        ),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.center,
          children: [
            // Business Thumbnail Photo
            ClipRRect(
              borderRadius: BorderRadius.circular(DimenConstants.radiusMedium - 2),
              child: Container(
                width: DimenConstants.businessThumbnailWidth,
                height: DimenConstants.businessThumbnailHeight,
                color: ColorConstants.lightBlueBackground,
                child: (logoUrl != null && logoUrl.isNotEmpty)
                    ? Image.network(
                        logoUrl,
                        fit: BoxFit.cover,
                        errorBuilder: (_, _, _) => const _PlaceholderLogo(),
                      )
                    : const _PlaceholderLogo(),
              ),
            ),

            const SizedBox(width: DimenConstants.spacingMedium - 2),

            // Details Column
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  if (item.hasOpenQueueSession)
                    Container(
                      padding: const EdgeInsets.symmetric(
                        horizontal: DimenConstants.spacingSmall,
                        vertical: 2.5,
                      ),
                      decoration: BoxDecoration(
                        color: ColorConstants.statusOpenBg,
                        borderRadius: BorderRadius.circular(
                          DimenConstants.radiusExtraSmall + 2,
                        ),
                      ),
                      child: const Text(
                        TextConstants.openStatus,
                        style: TextStyle(
                          fontSize: DimenConstants.fontSizeMicro + 1,
                          fontWeight: FontWeight.w700,
                          color: ColorConstants.statusOpenText,
                        ),
                      ),
                    ),

                  if (item.hasOpenQueueSession)
                    const SizedBox(height: DimenConstants.spacingExtraSmall),

                  // Business Name
                  Text(
                    item.business.name,
                    style: const TextStyle(
                      fontSize: DimenConstants.fontSizeCardTitle - 1,
                      fontWeight: FontWeight.w800,
                      color: ColorConstants.textHeadline,
                    ),
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                  ),

                  const SizedBox(height: DimenConstants.spacingExtraSmall),

                  // Rating Row
                  Row(
                    children: [
                      const Icon(
                        Icons.star_rounded,
                        size: 16,
                        color: ColorConstants.starRatingYellow,
                      ),
                      const SizedBox(width: DimenConstants.spacingExtraSmall),
                      Flexible(
                        child: Text(
                          item.rating.formatDisplay(),
                          style: const TextStyle(
                            fontSize: DimenConstants.fontSizeTerms,
                            fontWeight: FontWeight.w500,
                            color: ColorConstants.textBody,
                          ),
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                        ),
                      ),
                    ],
                  ),

                  const SizedBox(height: DimenConstants.spacingExtraSmall),

                  // Distance & Location
                  Row(
                    children: [
                      const Icon(
                        Icons.location_on,
                        size: 14,
                        color: ColorConstants.locationPinOrange,
                      ),
                      const SizedBox(width: DimenConstants.spacingExtraSmall),
                      Flexible(
                        child: Text(
                          item.branch.formatDistanceLocation(),
                          style: const TextStyle(
                            fontSize: DimenConstants.fontSizeTerms,
                            fontWeight: FontWeight.w500,
                            color: ColorConstants.textBody,
                          ),
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                        ),
                      ),
                    ],
                  ),

                  if (item.services.isNotEmpty) ...[
                    const SizedBox(height: DimenConstants.spacingSmall - 2),
                    Container(
                      padding: const EdgeInsets.symmetric(
                        horizontal: DimenConstants.spacingSmall,
                        vertical: 3.0,
                      ),
                      decoration: BoxDecoration(
                        color: ColorConstants.waitChipBg,
                        borderRadius: BorderRadius.circular(
                          DimenConstants.radiusSmall,
                        ),
                      ),
                      child: Text(
                        '${item.services.length} ${item.services.length == 1 ? 'service' : 'services'} • ${item.branch.name}',
                        style: const TextStyle(
                          fontSize: DimenConstants.fontSizeMicro + 1,
                          fontWeight: FontWeight.w700,
                          color: ColorConstants.waitChipText,
                        ),
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                      ),
                    ),
                  ],
                ],
              ),
            ),

            const Icon(
              Icons.chevron_right_rounded,
              size: 22,
              color: ColorConstants.textLight,
            ),
          ],
        ),
      ),
    );
  }
}

class _PlaceholderLogo extends StatelessWidget {
  const _PlaceholderLogo();

  @override
  Widget build(BuildContext context) {
    return const Center(
      child: Icon(
        Icons.storefront_rounded,
        size: 40,
        color: ColorConstants.textLight,
      ),
    );
  }
}

class _StateInfoCard extends StatelessWidget {
  final IconData icon;
  final String title;
  final String subtitle;
  final String? actionLabel;
  final VoidCallback? onAction;

  const _StateInfoCard({
    required this.icon,
    required this.title,
    required this.subtitle,
    this.actionLabel,
    this.onAction,
  });

  @override
  Widget build(BuildContext context) {
    return Container(
      width: double.infinity,
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: ColorConstants.cardBackground,
        borderRadius: BorderRadius.circular(DimenConstants.radiusCard),
        border: Border.all(color: ColorConstants.subtleBorder, width: 1.1),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Icon(icon, color: ColorConstants.primaryBlue, size: 22),
              const SizedBox(width: 10),
              Expanded(
                child: Text(
                  title,
                  style: const TextStyle(
                    fontSize: DimenConstants.fontSizeBody,
                    fontWeight: FontWeight.w700,
                    color: ColorConstants.textHeadline,
                  ),
                ),
              ),
            ],
          ),
          const SizedBox(height: 6),
          Text(
            subtitle,
            style: const TextStyle(
              fontSize: DimenConstants.fontSizeSmall,
              color: ColorConstants.textBody,
            ),
          ),
          if (actionLabel != null && onAction != null) ...[
            const SizedBox(height: 10),
            TextButton(
              onPressed: onAction,
              style: TextButton.styleFrom(
                padding: EdgeInsets.zero,
                minimumSize: Size.zero,
                tapTargetSize: MaterialTapTargetSize.shrinkWrap,
              ),
              child: Text(
                actionLabel!,
                style: const TextStyle(
                  fontWeight: FontWeight.w700,
                  color: ColorConstants.primaryBlue,
                ),
              ),
            ),
          ],
        ],
      ),
    );
  }
}

