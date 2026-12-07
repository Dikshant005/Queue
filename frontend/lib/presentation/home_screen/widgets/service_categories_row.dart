import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../constant/color_constants.dart';
import '../../../constant/dimen_constants.dart';
import '../../explore_screen/providers/explore_provider.dart';
import '../providers/home_nav_provider.dart';
import '../providers/home_provider.dart';

class ServiceCategoriesRow extends ConsumerWidget {
  const ServiceCategoriesRow({super.key});

  IconData _resolveCategoryIcon(String? iconName, String name) {
    final key = '${iconName ?? ''} $name'.toLowerCase();
    if (key.contains('clinic') || key.contains('health') || key.contains('medical')) {
      return Icons.medical_services_outlined;
    }
    if (key.contains('salon') || key.contains('beauty') || key.contains('hair')) {
      return Icons.content_cut_rounded;
    }
    if (key.contains('lab') || key.contains('diag')) {
      return Icons.science_outlined;
    }
    if (key.contains('din') || key.contains('food') || key.contains('rest')) {
      return Icons.restaurant_rounded;
    }
    if (key.contains('bank') || key.contains('fin')) {
      return Icons.account_balance_outlined;
    }
    return Icons.grid_view_rounded;
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final homeState = ref.watch(homeControllerProvider);
    final categories = homeState.dashboard?.categories ?? const [];

    if (homeState.isLoading && homeState.dashboard == null) {
      return Row(
        mainAxisAlignment: MainAxisAlignment.spaceBetween,
        children: List.generate(
          4,
          (_) => Column(
            children: [
              Container(
                width: DimenConstants.categoryCardSize,
                height: DimenConstants.categoryCardSize,
                decoration: BoxDecoration(
                  color: ColorConstants.categoryCardBg,
                  borderRadius: BorderRadius.circular(DimenConstants.radiusCard),
                ),
              ),
              const SizedBox(height: DimenConstants.spacingSmall),
              Container(
                width: 44,
                height: 10,
                decoration: BoxDecoration(
                  color: ColorConstants.subtleBorder,
                  borderRadius: BorderRadius.circular(4),
                ),
              ),
            ],
          ),
        ),
      );
    }

    if (categories.isEmpty) {
      return const SizedBox.shrink();
    }

    return SingleChildScrollView(
      scrollDirection: Axis.horizontal,
      child: Row(
        children: categories.map((cat) {
          return Padding(
            padding: const EdgeInsets.only(right: DimenConstants.spacingMedium),
            child: InkWell(
              onTap: () {
                ref.read(exploreControllerProvider.notifier).selectCategory(cat.id);
                ref.read(homeNavProvider.notifier).selectTab(HomeNavTab.explore);
              },
              borderRadius: BorderRadius.circular(DimenConstants.radiusMedium),
              child: Column(
                mainAxisSize: MainAxisSize.min,
                children: [
                  Container(
                    width: DimenConstants.categoryCardSize,
                    height: DimenConstants.categoryCardSize,
                    decoration: BoxDecoration(
                      color: ColorConstants.categoryCardBg,
                      borderRadius: BorderRadius.circular(DimenConstants.radiusCard),
                      border: Border.all(
                        color: ColorConstants.curvedWaveLine.withValues(alpha: 0.5),
                        width: 1.0,
                      ),
                    ),
                    child: Icon(
                      _resolveCategoryIcon(cat.icon, cat.name),
                      size: DimenConstants.categoryIconSize,
                      color: ColorConstants.primaryBlue,
                    ),
                  ),
                  const SizedBox(height: DimenConstants.spacingSmall),
                  Text(
                    cat.name,
                    style: const TextStyle(
                      fontSize: DimenConstants.fontSizeSmall,
                      fontWeight: FontWeight.w600,
                      color: ColorConstants.textHeadline,
                    ),
                  ),
                ],
              ),
            ),
          );
        }).toList(),
      ),
    );
  }
}

