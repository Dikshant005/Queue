import 'package:flutter/material.dart';
import '../../../constant/color_constants.dart';
import '../../../constant/text_constants.dart';
import '../../../data/models/queue_models.dart';
import '../../business_detail_screen/business_detail_screen.dart';

class QueueBusinessCard extends StatelessWidget {
  final CustomerQueueEntryDto entry;

  const QueueBusinessCard({
    super.key,
    required this.entry,
  });

  @override
  Widget build(BuildContext context) {
    final business = entry.branch.business;
    final logoUrl = business.logo;

    return GestureDetector(
      onTap: () {
        if (business.id.isEmpty) return;
        Navigator.of(context).push(
          MaterialPageRoute(
            builder: (_) => BusinessDetailScreen(
              businessId: business.id,
              initialBranchId: entry.branch.id,
              title: business.name,
            ),
          ),
        );
      },
      child: Container(
        margin: const EdgeInsets.symmetric(horizontal: 20),
        padding: const EdgeInsets.all(12),
        decoration: BoxDecoration(
          color: const Color(0xFFF8FAFC),
          borderRadius: BorderRadius.circular(16),
          border: Border.all(
            color: const Color(0xFFE2E8F0),
            width: 1,
          ),
        ),
        child: Row(
          children: [
            ClipRRect(
              borderRadius: BorderRadius.circular(12),
              child: (logoUrl != null && logoUrl.isNotEmpty)
                  ? Image.network(
                      logoUrl,
                      width: 60,
                      height: 60,
                      fit: BoxFit.cover,
                      errorBuilder: (context, error, stackTrace) =>
                          _fallbackAvatar(),
                    )
                  : _fallbackAvatar(),
            ),
            const SizedBox(width: 14),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Text(
                    TextConstants.businessLabel,
                    style: TextStyle(
                      fontSize: 12,
                      fontWeight: FontWeight.w500,
                      color: ColorConstants.textLight,
                    ),
                  ),
                  const SizedBox(height: 2),
                  Text(
                    business.name,
                    style: const TextStyle(
                      fontSize: 15,
                      fontWeight: FontWeight.w700,
                      color: ColorConstants.textHeadline,
                    ),
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                  ),
                  const SizedBox(height: 4),
                  Row(
                    children: [
                      const Icon(
                        Icons.location_on,
                        size: 14,
                        color: ColorConstants.textBody,
                      ),
                      const SizedBox(width: 3),
                      Expanded(
                        child: Text(
                          '${entry.branch.name} • ${entry.branch.formatLocation()}',
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: const TextStyle(
                            fontSize: 12,
                            fontWeight: FontWeight.w500,
                            color: ColorConstants.textBody,
                          ),
                        ),
                      ),
                    ],
                  ),
                ],
              ),
            ),
            const Icon(
              Icons.chevron_right_rounded,
              color: ColorConstants.textLight,
              size: 22,
            ),
          ],
        ),
      ),
    );
  }

  Widget _fallbackAvatar() {
    return Container(
      width: 60,
      height: 60,
      color: ColorConstants.categoryCardBg,
      child: const Icon(
        Icons.storefront_rounded,
        color: ColorConstants.primaryBlue,
        size: 28,
      ),
    );
  }
}
