import 'package:flutter/material.dart';
import '../../../constant/color_constants.dart';
import '../../../constant/dimen_constants.dart';
import '../../../constant/text_constants.dart';
import '../../../data/models/discovery_models.dart';

class DetailInfoSection extends StatelessWidget {
  final String title;
  final String rating;
  final String location;
  final String status;
  final List<BranchDto> branches;
  final String? selectedBranchId;
  final ValueChanged<String>? onBranchSelected;

  const DetailInfoSection({
    super.key,
    required this.title,
    required this.rating,
    required this.location,
    this.status = TextConstants.openStatus,
    this.branches = const [],
    this.selectedBranchId,
    this.onBranchSelected,
  });

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        // Name & Status Badge Row
        Row(
          mainAxisAlignment: MainAxisAlignment.spaceBetween,
          crossAxisAlignment: CrossAxisAlignment.center,
          children: [
            Expanded(
              child: Text(
                title,
                style: const TextStyle(
                  fontSize: DimenConstants.fontSizeTitle,
                  fontWeight: FontWeight.w800,
                  color: ColorConstants.textHeadline,
                  letterSpacing: -0.3,
                ),
              ),
            ),
            const SizedBox(width: DimenConstants.spacingSmall),
            Container(
              padding: const EdgeInsets.symmetric(
                horizontal: DimenConstants.spacingSmall + 2,
                vertical: 4.0,
              ),
              decoration: BoxDecoration(
                color: ColorConstants.statusOpenBg,
                borderRadius: BorderRadius.circular(DimenConstants.radiusSmall),
              ),
              child: Text(
                status,
                style: const TextStyle(
                  fontSize: DimenConstants.fontSizeSmall,
                  fontWeight: FontWeight.w700,
                  color: ColorConstants.statusOpenText,
                ),
              ),
            ),
          ],
        ),

        const SizedBox(height: DimenConstants.spacingSmall),

        // Rating Row
        Row(
          children: [
            const Icon(
              Icons.star_rounded,
              size: 20,
              color: ColorConstants.starRatingYellow,
            ),
            const SizedBox(width: DimenConstants.spacingExtraSmall),
            Text(
              rating,
              style: const TextStyle(
                fontSize: DimenConstants.fontSizeBody,
                fontWeight: FontWeight.w600,
                color: ColorConstants.textHeadline,
              ),
            ),
          ],
        ),

        const SizedBox(height: DimenConstants.spacingSmall),

        // Location Row
        Row(
          children: [
            const Icon(
              Icons.location_on_outlined,
              size: 18,
              color: ColorConstants.textLight,
            ),
            const SizedBox(width: DimenConstants.spacingExtraSmall),
            Expanded(
              child: Text(
                location,
                style: const TextStyle(
                  fontSize: DimenConstants.fontSizeBody - 1,
                  fontWeight: FontWeight.w400,
                  color: ColorConstants.textBody,
                ),
              ),
            ),
          ],
        ),

        if (branches.length > 1 && onBranchSelected != null) ...[
          const SizedBox(height: DimenConstants.spacingMedium),
          SingleChildScrollView(
            scrollDirection: Axis.horizontal,
            child: Row(
              children: branches.map((branch) {
                final isSelected = branch.id == selectedBranchId;
                return Padding(
                  padding: const EdgeInsets.only(right: 8),
                  child: ChoiceChip(
                    label: Text(branch.name),
                    selected: isSelected,
                    onSelected: (_) => onBranchSelected!(branch.id),
                    selectedColor: ColorConstants.lightBlueBackground,
                    labelStyle: TextStyle(
                      fontSize: 12,
                      fontWeight:
                          isSelected ? FontWeight.w700 : FontWeight.w500,
                      color: isSelected
                          ? ColorConstants.primaryBlue
                          : ColorConstants.textBody,
                    ),
                  ),
                );
              }).toList(),
            ),
          ),
        ],
      ],
    );
  }
}

