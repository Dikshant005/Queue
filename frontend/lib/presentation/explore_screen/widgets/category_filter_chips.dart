import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../constant/color_constants.dart';
import '../../../constant/dimen_constants.dart';
import '../../../constant/text_constants.dart';
import '../providers/explore_provider.dart';

class CategoryFilterChips extends ConsumerWidget {
  const CategoryFilterChips({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final exploreState = ref.watch(exploreControllerProvider);
    final selectedCategoryId = exploreState.selectedCategoryId;
    final categories = exploreState.categories;

    return SingleChildScrollView(
      scrollDirection: Axis.horizontal,
      child: Row(
        children: [
          _buildChip(
            label: TextConstants.categoryAll,
            isSelected: selectedCategoryId == null,
            onTap: () {
              ref.read(exploreControllerProvider.notifier).selectCategory(null);
            },
          ),
          ...categories.map((cat) {
            return _buildChip(
              label: cat.name,
              isSelected: cat.id == selectedCategoryId,
              onTap: () {
                ref
                    .read(exploreControllerProvider.notifier)
                    .selectCategory(cat.id);
              },
            );
          }),
        ],
      ),
    );
  }

  Widget _buildChip({
    required String label,
    required bool isSelected,
    required VoidCallback onTap,
  }) {
    return Padding(
      padding: const EdgeInsets.only(right: DimenConstants.spacingSmall + 2),
      child: InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(DimenConstants.radiusPill),
        child: AnimatedContainer(
          duration: const Duration(milliseconds: 200),
          padding: const EdgeInsets.symmetric(
            horizontal: DimenConstants.spacingMedium + 2,
            vertical: DimenConstants.spacingSmall,
          ),
          decoration: BoxDecoration(
            color: isSelected
                ? ColorConstants.primaryBlue
                : ColorConstants.cardBackground,
            borderRadius: BorderRadius.circular(DimenConstants.radiusPill),
            border: Border.all(
              color: isSelected
                  ? ColorConstants.primaryBlue
                  : ColorConstants.inputBorder.withValues(alpha: 0.8),
              width: 1.1,
            ),
          ),
          child: Text(
            label,
            style: TextStyle(
              fontSize: DimenConstants.fontSizeBody,
              fontWeight: isSelected ? FontWeight.w700 : FontWeight.w500,
              color: isSelected
                  ? ColorConstants.textWhite
                  : ColorConstants.textBody,
            ),
          ),
        ),
      ),
    );
  }
}

