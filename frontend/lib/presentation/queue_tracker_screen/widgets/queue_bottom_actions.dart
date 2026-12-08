import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../constant/color_constants.dart';
import '../../../constant/text_constants.dart';
import '../../../data/models/queue_models.dart';
import '../../../data/models/support_models.dart';
import '../../active_queues_screen/active_queues_screen.dart';
import '../../create_support_ticket_screen/create_support_ticket_screen.dart';
import '../../rate_review_screen/rate_review_screen.dart';
import '../providers/queue_provider.dart';
import 'cancel_queue_dialog.dart';

class QueueBottomActions extends ConsumerWidget {
  final CustomerQueueEntryDto entry;
  final bool isCancelling;

  const QueueBottomActions({
    super.key,
    required this.entry,
    this.isCancelling = false,
  });

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final canCancel = entry.isCustomerCancellable;
    final canReview = entry.status == QueueEntryStatus.completed;

    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 20),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          if (canReview) ...[
            Row(
              children: [
                Expanded(
                  child: SizedBox(
                    height: 48,
                    child: OutlinedButton.icon(
                      key: const ValueKey('queue-write-review-btn'),
                      onPressed: () {
                        Navigator.of(context).push(
                          MaterialPageRoute(
                            builder: (_) => RateReviewScreen(
                              queueEntryId: entry.id,
                              businessId: entry.branch.business.id,
                              clinicName: entry.branch.business.name,
                            ),
                          ),
                        );
                      },
                      icon: const Icon(
                        Icons.rate_review_outlined,
                        size: 18,
                        color: ColorConstants.primaryBlue,
                      ),
                      label: const Text(
                        'Write Review',
                        style: TextStyle(
                          color: ColorConstants.primaryBlue,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                      style: OutlinedButton.styleFrom(
                        side: const BorderSide(
                          color: ColorConstants.primaryBlue,
                          width: 1.5,
                        ),
                        shape: RoundedRectangleBorder(
                          borderRadius: BorderRadius.circular(24),
                        ),
                      ),
                    ),
                  ),
                ),
                const SizedBox(width: 10),
                OutlinedButton.icon(
                  key: const ValueKey('queue-support-btn'),
                  onPressed: () {
                    Navigator.of(context).push(
                      MaterialPageRoute(
                        builder: (_) => CreateSupportTicketScreen(
                          defaultCategory: SupportCategory.queueIssue,
                          queueEntryId: entry.id,
                          relatedEntityLabel:
                              '${entry.branch.business.name} • ${entry.displayTokenOrState}',
                        ),
                      ),
                    );
                  },
                  icon: const Icon(Icons.headset_mic_outlined, size: 17),
                  label: const Text('Help'),
                  style: OutlinedButton.styleFrom(
                    foregroundColor: ColorConstants.textHeadline,
                    side: const BorderSide(color: Color(0xFFE2E8F0)),
                    minimumSize: const Size(0, 48),
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(24),
                    ),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 10),
          ],
          Row(
            children: [
              Expanded(
                child: SizedBox(
                  height: 52,
                  child: ElevatedButton(
                    onPressed: () {
                      Navigator.of(context).push(
                        MaterialPageRoute(
                          builder: (_) => const ActiveQueuesScreen(),
                        ),
                      );
                    },
                    style: ElevatedButton.styleFrom(
                      backgroundColor: ColorConstants.primaryDark,
                      foregroundColor: Colors.white,
                      elevation: 0,
                      shape: RoundedRectangleBorder(
                        borderRadius: BorderRadius.circular(26),
                      ),
                    ),
                    child: const Text(
                      'All Active Queues',
                      style: TextStyle(
                        color: Colors.white,
                        fontSize: 14,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                  ),
                ),
              ),
              if (canCancel) ...[
                const SizedBox(width: 14),
                Expanded(
                  child: SizedBox(
                    height: 52,
                    child: OutlinedButton(
                      onPressed: isCancelling
                          ? null
                          : () => _showLeaveQueueDialog(context, ref),
                      style: OutlinedButton.styleFrom(
                        side: const BorderSide(
                          color: ColorConstants.primaryBlue,
                          width: 1.5,
                        ),
                        shape: RoundedRectangleBorder(
                          borderRadius: BorderRadius.circular(26),
                        ),
                      ),
                      child: Text(
                        isCancelling
                            ? 'Cancelling...'
                            : TextConstants.leaveQueueButton,
                        style: const TextStyle(
                          color: ColorConstants.primaryBlue,
                          fontSize: 15,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                    ),
                  ),
                ),
              ],
            ],
          ),
        ],
      ),
    );
  }

  void _showLeaveQueueDialog(BuildContext context, WidgetRef ref) {
    CancelQueueDialog.show(
      context,
      onConfirmCancel: (reason) {
        return ref
            .read(queueEntryDetailProvider(entry.id).notifier)
            .cancelEntry(reason: reason);
      },
    );
  }
}
