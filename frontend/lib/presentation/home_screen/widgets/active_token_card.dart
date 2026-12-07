import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../constant/color_constants.dart';
import '../../../constant/dimen_constants.dart';
import '../../../constant/text_constants.dart';
import '../../active_queues_screen/active_queues_screen.dart';
import '../../queue_tracker_screen/queue_tracker_screen.dart';
import '../providers/home_provider.dart';

class ActiveTokenCard extends ConsumerWidget {
  const ActiveTokenCard({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final activeQueue = ref.watch(homeControllerProvider).dashboard?.activeQueue;
    if (activeQueue == null) {
      return const SizedBox.shrink();
    }

    final tokenLabel = activeQueue.tokenDisplay ?? activeQueue.status;

    return InkWell(
      onTap: () {
        Navigator.of(context).push(
          MaterialPageRoute(
            builder: (_) => QueueTrackerScreen(entryId: activeQueue.id),
          ),
        );
      },
      borderRadius: BorderRadius.circular(DimenConstants.radiusLarge),
      child: Container(
        padding: const EdgeInsets.symmetric(
          horizontal: DimenConstants.spacingMedium + 2,
          vertical: DimenConstants.spacingMedium,
        ),
        decoration: BoxDecoration(
          gradient: const LinearGradient(
            colors: [
              ColorConstants.tokenCardStart,
              ColorConstants.tokenCardEnd,
            ],
            begin: Alignment.topLeft,
            end: Alignment.bottomRight,
          ),
          borderRadius: BorderRadius.circular(DimenConstants.radiusLarge),
          boxShadow: [
            BoxShadow(
              color: ColorConstants.tokenCardStart.withValues(alpha: 0.35),
              blurRadius: 16,
              offset: const Offset(0, 6),
            ),
          ],
        ),
        child: Row(
          children: [
            // Glowing Blue Ticket Badge
            Container(
              width: 48,
              height: 48,
              decoration: BoxDecoration(
                color: ColorConstants.primaryBlue,
                borderRadius:
                    BorderRadius.circular(DimenConstants.radiusMedium - 2),
                boxShadow: [
                  BoxShadow(
                    color: ColorConstants.primaryBlue.withValues(alpha: 0.5),
                    blurRadius: 8,
                    offset: const Offset(0, 2),
                  ),
                ],
              ),
              child: const Icon(
                Icons.confirmation_number_rounded,
                size: 26,
                color: ColorConstants.textWhite,
              ),
            ),

            const SizedBox(width: DimenConstants.spacingMedium),

            // Token Info Column
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                mainAxisSize: MainAxisSize.min,
                children: [
                  const Text(
                    TextConstants.yourActiveToken,
                    style: TextStyle(
                      fontSize: DimenConstants.fontSizeSmall - 1,
                      fontWeight: FontWeight.w500,
                      color: ColorConstants.textLight,
                      letterSpacing: 0.2,
                    ),
                  ),
                  const SizedBox(height: 2),
                  Text(
                    tokenLabel,
                    style: const TextStyle(
                      fontSize: DimenConstants.fontSizeTokenNumber,
                      fontWeight: FontWeight.w900,
                      color: ColorConstants.textWhite,
                      letterSpacing: 0.8,
                    ),
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                  ),
                ],
              ),
            ),

            const SizedBox(width: DimenConstants.spacingSmall),

            // Business & Status Column (never invents wait time estimates)
            Column(
              crossAxisAlignment: CrossAxisAlignment.end,
              mainAxisSize: MainAxisSize.min,
              children: [
                Text(
                  activeQueue.status.replaceAll('_', ' '),
                  style: const TextStyle(
                    fontSize: DimenConstants.fontSizeSmall,
                    fontWeight: FontWeight.w800,
                    color: ColorConstants.textWhite,
                  ),
                ),
                const SizedBox(height: 2),
                Text(
                  activeQueue.businessName,
                  style: const TextStyle(
                    fontSize: DimenConstants.fontSizeMicro + 1,
                    fontWeight: FontWeight.w400,
                    color: ColorConstants.textLight,
                  ),
                ),
              ],
            ),

            const SizedBox(width: DimenConstants.spacingMedium - 2),

            // Circular Forward Arrow Button (tapping "View All" icon opens ActiveQueuesScreen)
            IconButton(
              tooltip: 'All Active Queues',
              onPressed: () {
                Navigator.of(context).push(
                  MaterialPageRoute(
                    builder: (_) => const ActiveQueuesScreen(),
                  ),
                );
              },
              icon: Container(
                width: 34,
                height: 34,
                decoration: BoxDecoration(
                  color: ColorConstants.textWhite.withValues(alpha: 0.16),
                  shape: BoxShape.circle,
                ),
                child: const Icon(
                  Icons.arrow_forward_rounded,
                  size: 18,
                  color: ColorConstants.textWhite,
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

