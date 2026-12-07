import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../constant/color_constants.dart';
import '../../../constant/text_constants.dart';
import '../../../data/models/queue_models.dart';
import '../../active_queues_screen/active_queues_screen.dart';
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

    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 20),
      child: Row(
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
