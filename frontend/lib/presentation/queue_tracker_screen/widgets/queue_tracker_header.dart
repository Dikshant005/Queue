import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../constant/color_constants.dart';
import '../providers/queue_provider.dart';

class QueueTrackerHeader extends ConsumerWidget {
  final String? entryId;
  final bool isRefreshing;
  final VoidCallback? onOpenAllActive;

  const QueueTrackerHeader({
    super.key,
    this.entryId,
    this.isRefreshing = false,
    this.onOpenAllActive,
  });

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    return Row(
      mainAxisAlignment: MainAxisAlignment.spaceBetween,
      children: [
        IconButton(
          onPressed: () => Navigator.of(context).pop(),
          icon: const Icon(
            Icons.chevron_left_rounded,
            size: 30,
            color: ColorConstants.textHeadline,
          ),
          splashRadius: 24,
        ),
        Row(
          mainAxisSize: MainAxisSize.min,
          children: [
            if (onOpenAllActive != null)
              TextButton(
                onPressed: onOpenAllActive,
                child: const Text(
                  'All Active',
                  style: TextStyle(
                    fontSize: 13,
                    fontWeight: FontWeight.w700,
                    color: ColorConstants.primaryBlue,
                  ),
                ),
              ),
            IconButton(
              onPressed: (entryId == null || isRefreshing)
                  ? null
                  : () async {
                      await ref
                          .read(queueEntryDetailProvider(entryId!).notifier)
                          .refresh();
                    },
              icon: isRefreshing
                  ? const SizedBox(
                      width: 20,
                      height: 20,
                      child: CircularProgressIndicator(strokeWidth: 2),
                    )
                  : const Icon(
                      Icons.refresh_rounded,
                      size: 26,
                      color: ColorConstants.textHeadline,
                    ),
              splashRadius: 24,
            ),
          ],
        ),
      ],
    );
  }
}
