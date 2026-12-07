import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../constant/color_constants.dart';
import '../../constant/text_constants.dart';
import '../../data/models/favorite_models.dart';
import '../auth_screens/providers/auth_provider.dart';
import '../business_detail_screen/business_detail_screen.dart';
import 'providers/favorites_provider.dart';

class FavoritesScreen extends ConsumerStatefulWidget {
  const FavoritesScreen({super.key});

  @override
  ConsumerState<FavoritesScreen> createState() => _FavoritesScreenState();
}

class _FavoritesScreenState extends ConsumerState<FavoritesScreen> {
  int _selectedTabIndex = 0; // 0: Businesses, 1: Services

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      final notifier = ref.read(favoritesControllerProvider.notifier);
      notifier.loadFavorites(FavoriteType.business);
      notifier.loadFavorites(FavoriteType.service);
    });
  }

  @override
  Widget build(BuildContext context) {
    final authState = ref.watch(authControllerProvider);
    final favState = ref.watch(favoritesControllerProvider);

    ref.listen<AuthState>(
      authControllerProvider,
      (previous, next) {
        if (previous?.isAuthenticated != true && next.isAuthenticated) {
          final notifier = ref.read(favoritesControllerProvider.notifier);
          notifier.loadFavorites(FavoriteType.business);
          notifier.loadFavorites(FavoriteType.service);
        }
      },
    );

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
          TextConstants.favoritesTitle,
          style: TextStyle(
            fontSize: 20,
            fontWeight: FontWeight.w800,
            color: ColorConstants.textHeadline,
            letterSpacing: -0.4,
          ),
        ),
        centerTitle: false,
      ),
      body: SafeArea(
        child: Column(
          children: [
            const SizedBox(height: 8),
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 20),
              child: Row(
                children: [
                  _buildTab(0, TextConstants.tabBusinesses),
                  const SizedBox(width: 24),
                  _buildTab(1, TextConstants.tabFavoritesServices),
                ],
              ),
            ),
            const SizedBox(height: 12),
            const Divider(height: 1, color: Color(0xFFF1F5F9)),
            const SizedBox(height: 16),
            Expanded(
              child: !authState.isAuthenticated
                  ? const Center(
                      child: Text(
                        'Log in to view and manage your favorites.',
                        style: TextStyle(
                          fontSize: 14,
                          fontWeight: FontWeight.w500,
                          color: Color(0xFF64748B),
                        ),
                      ),
                    )
                  : _selectedTabIndex == 0
                      ? _buildBusinessesList(favState)
                      : _buildServicesList(favState),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildBusinessesList(FavoritesState favState) {
    final items = favState.businessFavorites;

    if (favState.isLoadingBusinesses && items.isEmpty) {
      return const Center(child: CircularProgressIndicator());
    }

    if (favState.errorMessage != null && items.isEmpty) {
      return _buildErrorState(
        favState.errorMessage!,
        () => ref
            .read(favoritesControllerProvider.notifier)
            .loadFavorites(FavoriteType.business, forceRefresh: true),
      );
    }

    if (items.isEmpty) {
      return const Center(
        child: Text(
          'No favorite businesses yet.',
          style: TextStyle(
            fontSize: 14,
            fontWeight: FontWeight.w500,
            color: Color(0xFF64748B),
          ),
        ),
      );
    }

    return RefreshIndicator(
      onRefresh: () => ref
          .read(favoritesControllerProvider.notifier)
          .loadFavorites(FavoriteType.business, forceRefresh: true),
      child: ListView.builder(
        physics: const AlwaysScrollableScrollPhysics(),
        padding: const EdgeInsets.symmetric(horizontal: 20),
        itemCount: items.length + (favState.businessHasNext ? 1 : 0),
        itemBuilder: (context, index) {
          if (index == items.length) {
            return _buildLoadMoreButton(
              isLoading: favState.isLoadingMoreBusinesses,
              onPressed: () => ref
                  .read(favoritesControllerProvider.notifier)
                  .loadMore(FavoriteType.business),
            );
          }

          final item = items[index];
          final business = item.business;
          if (business == null) return const SizedBox.shrink();
          final branchSubtitle = business.branches.isNotEmpty
              ? '${business.branches.length} ${business.branches.length == 1 ? 'branch' : 'branches'} • ${business.branches.first.city ?? business.branches.first.address}'
              : (business.description ?? 'View details');

          return _FavoriteCard(
            title: business.name,
            subtitle: branchSubtitle,
            logoUrl: business.logo,
            fallbackIcon: Icons.storefront_rounded,
            onTap: () {
              Navigator.of(context).push(
                MaterialPageRoute(
                  builder: (_) => BusinessDetailScreen(
                    businessId: business.id,
                    initialBranchId: business.branches.firstOrNull?.id,
                  ),
                ),
              );
            },
            onRemove: () {
              ref.read(favoritesControllerProvider.notifier).toggleFavorite(
                    type: FavoriteType.business,
                    targetId: item.targetId,
                  );
            },
          );
        },
      ),
    );
  }

  Widget _buildServicesList(FavoritesState favState) {
    final items = favState.serviceFavorites;

    if (favState.isLoadingServices && items.isEmpty) {
      return const Center(child: CircularProgressIndicator());
    }

    if (favState.errorMessage != null && items.isEmpty) {
      return _buildErrorState(
        favState.errorMessage!,
        () => ref
            .read(favoritesControllerProvider.notifier)
            .loadFavorites(FavoriteType.service, forceRefresh: true),
      );
    }

    if (items.isEmpty) {
      return const Center(
        child: Text(
          'No favorite services yet.',
          style: TextStyle(
            fontSize: 14,
            fontWeight: FontWeight.w500,
            color: Color(0xFF64748B),
          ),
        ),
      );
    }

    return RefreshIndicator(
      onRefresh: () => ref
          .read(favoritesControllerProvider.notifier)
          .loadFavorites(FavoriteType.service, forceRefresh: true),
      child: ListView.builder(
        physics: const AlwaysScrollableScrollPhysics(),
        padding: const EdgeInsets.symmetric(horizontal: 20),
        itemCount: items.length + (favState.serviceHasNext ? 1 : 0),
        itemBuilder: (context, index) {
          if (index == items.length) {
            return _buildLoadMoreButton(
              isLoading: favState.isLoadingMoreServices,
              onPressed: () => ref
                  .read(favoritesControllerProvider.notifier)
                  .loadMore(FavoriteType.service),
            );
          }

          final item = items[index];
          final service = item.service;
          if (service == null) return const SizedBox.shrink();
          final firstBranch =
              service.branches.isNotEmpty ? service.branches.first : null;
          final subtitle = firstBranch != null
              ? '${service.business.name} • ₹${firstBranch.price == firstBranch.price.roundToDouble() ? firstBranch.price.toInt() : firstBranch.price.toStringAsFixed(2)}'
              : service.business.name;

          return _FavoriteCard(
            title: service.name,
            subtitle: subtitle,
            logoUrl: service.business.logo,
            fallbackIcon: Icons.medical_services_outlined,
            onTap: () {
              Navigator.of(context).push(
                MaterialPageRoute(
                  builder: (_) => BusinessDetailScreen(
                    businessId: service.business.id,
                    initialBranchId: firstBranch?.id,
                  ),
                ),
              );
            },
            onRemove: () {
              ref.read(favoritesControllerProvider.notifier).toggleFavorite(
                    type: FavoriteType.service,
                    targetId: item.targetId,
                  );
            },
          );
        },
      ),
    );
  }

  Widget _buildErrorState(String message, VoidCallback onRetry) {
    return Center(
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 24),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Text(
              message,
              textAlign: TextAlign.center,
              style: const TextStyle(color: Color(0xFF64748B)),
            ),
            const SizedBox(height: 12),
            ElevatedButton(
              onPressed: onRetry,
              child: const Text('Retry'),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildLoadMoreButton({
    required bool isLoading,
    required VoidCallback onPressed,
  }) {
    return Padding(
      padding: const EdgeInsets.symmetric(vertical: 8),
      child: Center(
        child: TextButton(
          onPressed: isLoading ? null : onPressed,
          child: isLoading
              ? const SizedBox(
                  width: 18,
                  height: 18,
                  child: CircularProgressIndicator(strokeWidth: 2),
                )
              : const Text('Load more'),
        ),
      ),
    );
  }

  Widget _buildTab(int index, String label) {
    final isSelected = _selectedTabIndex == index;

    return GestureDetector(
      onTap: () => setState(() => _selectedTabIndex = index),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            label,
            style: TextStyle(
              fontSize: 15,
              fontWeight: isSelected ? FontWeight.w700 : FontWeight.w500,
              color: isSelected
                  ? ColorConstants.primaryBlue
                  : const Color(0xFF64748B),
            ),
          ),
          const SizedBox(height: 6),
          Container(
            height: 2.5,
            width: 48,
            decoration: BoxDecoration(
              color: isSelected
                  ? ColorConstants.primaryBlue
                  : Colors.transparent,
              borderRadius: BorderRadius.circular(2),
            ),
          ),
        ],
      ),
    );
  }
}

class _FavoriteCard extends StatelessWidget {
  final String title;
  final String subtitle;
  final String? logoUrl;
  final IconData fallbackIcon;
  final VoidCallback onTap;
  final VoidCallback onRemove;

  const _FavoriteCard({
    required this.title,
    required this.subtitle,
    this.logoUrl,
    required this.fallbackIcon,
    required this.onTap,
    required this.onRemove,
  });

  @override
  Widget build(BuildContext context) {
    return GestureDetector(
      onTap: onTap,
      child: Container(
        margin: const EdgeInsets.only(bottom: 14),
        padding: const EdgeInsets.all(12),
        decoration: BoxDecoration(
          color: Colors.white,
          borderRadius: BorderRadius.circular(16),
          border: Border.all(
            color: const Color(0xFFE2E8F0),
            width: 1.0,
          ),
          boxShadow: const [
            BoxShadow(
              color: Color(0x060F172A),
              blurRadius: 8,
              offset: Offset(0, 2),
            ),
          ],
        ),
        child: Row(
          children: [
            ClipRRect(
              borderRadius: BorderRadius.circular(10),
              child: Container(
                width: 58,
                height: 58,
                color: const Color(0xFFEFF6FF),
                child: (logoUrl != null && logoUrl!.isNotEmpty)
                    ? Image.network(
                        logoUrl!,
                        fit: BoxFit.cover,
                        errorBuilder: (_, _, _) => Icon(
                          fallbackIcon,
                          color: ColorConstants.primaryBlue,
                        ),
                      )
                    : Icon(
                        fallbackIcon,
                        color: ColorConstants.primaryBlue,
                      ),
              ),
            ),
            const SizedBox(width: 14),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    title,
                    style: const TextStyle(
                      fontSize: 15,
                      fontWeight: FontWeight.w700,
                      color: ColorConstants.textHeadline,
                    ),
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                  ),
                  const SizedBox(height: 4),
                  Text(
                    subtitle,
                    style: const TextStyle(
                      fontSize: 13,
                      fontWeight: FontWeight.w500,
                      color: Color(0xFF64748B),
                    ),
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                  ),
                ],
              ),
            ),
            IconButton(
              onPressed: onRemove,
              icon: const Icon(
                Icons.favorite_rounded,
                color: Color(0xFFEF4444),
                size: 22,
              ),
              splashRadius: 20,
            ),
          ],
        ),
      ),
    );
  }
}
