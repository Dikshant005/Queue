import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../constant/color_constants.dart';
import '../../../constant/dimen_constants.dart';
import '../../../constant/text_constants.dart';
import '../../../core/network/api_exception.dart';
import '../../../data/models/favorite_models.dart';
import '../../../data/models/home_models.dart';
import '../../favorites_screen/providers/favorites_provider.dart';
import '../providers/business_detail_provider.dart';

class ServicesListView extends ConsumerWidget {
  final String? branchId;

  const ServicesListView({
    super.key,
    required this.branchId,
  });

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    if (branchId == null || branchId!.isEmpty) {
      return const Padding(
        padding: EdgeInsets.symmetric(vertical: 20),
        child: Center(
          child: Text(
            'Select a branch to view available services.',
            style: TextStyle(
              fontSize: DimenConstants.fontSizeBody,
              color: ColorConstants.textBody,
            ),
          ),
        ),
      );
    }

    final servicesAsync = ref.watch(branchServicesProvider(branchId!));

    return servicesAsync.when(
      loading: () => const Padding(
        padding: EdgeInsets.symmetric(vertical: 24),
        child: Center(child: CircularProgressIndicator()),
      ),
      error: (error, _) {
        final message = error is ApiException
            ? error.message
            : 'Unable to load services.';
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
                    ref.invalidate(branchServicesProvider(branchId!)),
                child: const Text('Retry'),
              ),
            ],
          ),
        );
      },
      data: (page) {
        final services = page.items;
        if (services.isEmpty) {
          return const Padding(
            padding: EdgeInsets.symmetric(vertical: 24),
            child: Center(
              child: Text(
                'No services available at this branch.',
                style: TextStyle(
                  fontSize: DimenConstants.fontSizeBody,
                  color: ColorConstants.textBody,
                ),
              ),
            ),
          );
        }

        final visible = services.take(5).toList();

        return Column(
          children: [
            ...visible.map((item) => _ServiceCard(item: item)),
            if (services.length > 5 || page.pagination.hasNext) ...[
              const SizedBox(height: DimenConstants.spacingSmall),
              Center(
                child: TextButton(
                  onPressed: () => _showAllServicesSheet(context, services),
                  style: TextButton.styleFrom(
                    foregroundColor: ColorConstants.primaryBlue,
                  ),
                  child: const Text(
                    TextConstants.viewAllServices,
                    style: TextStyle(
                      fontSize: DimenConstants.fontSizeBody,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                ),
              ),
            ],
          ],
        );
      },
    );
  }

  void _showAllServicesSheet(
    BuildContext context,
    List<BranchServiceDto> services,
  ) {
    showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      backgroundColor: Colors.white,
      shape: const RoundedRectangleBorder(
        borderRadius: BorderRadius.vertical(top: Radius.circular(24)),
      ),
      builder: (ctx) {
        return DraggableScrollableSheet(
          expand: false,
          initialChildSize: 0.65,
          maxChildSize: 0.9,
          builder: (_, controller) {
            return Padding(
              padding: const EdgeInsets.all(20),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Text(
                    'All Services',
                    style: TextStyle(
                      fontSize: 18,
                      fontWeight: FontWeight.w800,
                      color: ColorConstants.textHeadline,
                    ),
                  ),
                  const SizedBox(height: 14),
                  Expanded(
                    child: ListView.builder(
                      controller: controller,
                      itemCount: services.length,
                      itemBuilder: (_, index) =>
                          _ServiceCard(item: services[index]),
                    ),
                  ),
                ],
              ),
            );
          },
        );
      },
    );
  }
}

class _ServiceCard extends ConsumerWidget {
  final BranchServiceDto item;

  const _ServiceCard({required this.item});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final isFavorite = ref.watch(isServiceFavoritedProvider(item.id));
    final availabilityParts = <String>[
      if (item.queueEnabled) 'Queue',
      if (item.appointmentEnabled) 'Appointment',
    ];

    return Padding(
      padding: const EdgeInsets.only(bottom: DimenConstants.spacingMedium - 2),
      child: Container(
        padding: const EdgeInsets.symmetric(
          horizontal: DimenConstants.spacingMedium,
          vertical: DimenConstants.spacingMedium - 2,
        ),
        decoration: BoxDecoration(
          color: ColorConstants.cardBackground,
          borderRadius: BorderRadius.circular(DimenConstants.radiusCard),
          border: Border.all(
            color: ColorConstants.subtleBorder,
            width: 1.1,
          ),
        ),
        child: Row(
          children: [
            Container(
              width: 44,
              height: 44,
              decoration: BoxDecoration(
                color: ColorConstants.inputBackground,
                borderRadius: BorderRadius.circular(
                  DimenConstants.radiusMedium - 2,
                ),
              ),
              child: const Icon(
                Icons.medical_services_outlined,
                size: 22,
                color: ColorConstants.textHeadline,
              ),
            ),
            const SizedBox(width: DimenConstants.spacingMedium),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Text(
                    item.name,
                    style: const TextStyle(
                      fontSize: DimenConstants.fontSizeSubtitle - 1,
                      fontWeight: FontWeight.w700,
                      color: ColorConstants.textHeadline,
                    ),
                  ),
                  const SizedBox(height: 3),
                  Text(
                    item.formatPriceAndDuration(),
                    style: const TextStyle(
                      fontSize: DimenConstants.fontSizeSmall,
                      fontWeight: FontWeight.w500,
                      color: ColorConstants.textBody,
                    ),
                  ),
                  if (availabilityParts.isNotEmpty) ...[
                    const SizedBox(height: 4),
                    Text(
                      availabilityParts.join(' • '),
                      style: const TextStyle(
                        fontSize: 11,
                        fontWeight: FontWeight.w600,
                        color: ColorConstants.primaryBlue,
                      ),
                    ),
                  ],
                ],
              ),
            ),
            IconButton(
              onPressed: () {
                ref.read(favoritesControllerProvider.notifier).toggleFavorite(
                      type: FavoriteType.service,
                      targetId: item.id,
                    );
              },
              icon: Icon(
                isFavorite
                    ? Icons.favorite_rounded
                    : Icons.favorite_border_rounded,
                size: 20,
                color: isFavorite
                    ? const Color(0xFFEF4444)
                    : ColorConstants.textLight,
              ),
            ),
          ],
        ),
      ),
    );
  }
}

