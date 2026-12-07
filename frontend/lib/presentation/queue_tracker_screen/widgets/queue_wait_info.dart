import 'package:flutter/material.dart';
import '../../../constant/color_constants.dart';
import '../../../data/models/queue_models.dart';

class QueueWaitInfo extends StatelessWidget {
  final CustomerQueueEntryDto entry;

  const QueueWaitInfo({
    super.key,
    required this.entry,
  });

  @override
  Widget build(BuildContext context) {
    final statusDescription = _descriptionForStatus(entry);
    final timestamps = _buildTimestamps(entry);

    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 20),
      child: Column(
        children: [
          Text(
            '${entry.lane.displayName} • ${entry.lane.kind}',
            style: const TextStyle(
              fontSize: 15,
              fontWeight: FontWeight.w700,
              color: ColorConstants.primaryBlue,
            ),
            textAlign: TextAlign.center,
          ),
          const SizedBox(height: 6),
          Text(
            statusDescription,
            style: const TextStyle(
              fontSize: 13,
              fontWeight: FontWeight.w500,
              color: ColorConstants.textBody,
              height: 1.35,
            ),
            textAlign: TextAlign.center,
          ),
          if (entry.status == QueueEntryStatus.called &&
              entry.presenceConfirmationDeadlineAt != null) ...[
            const SizedBox(height: 10),
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
              decoration: BoxDecoration(
                color: const Color(0xFFDCFCE7),
                borderRadius: BorderRadius.circular(10),
              ),
              child: Text(
                'Confirm presence before ${_formatTime(entry.presenceConfirmationDeadlineAt!)}',
                style: const TextStyle(
                  fontSize: 12,
                  fontWeight: FontWeight.w700,
                  color: Color(0xFF15803D),
                ),
              ),
            ),
          ],
          if (entry.declineReason != null) ...[
            const SizedBox(height: 10),
            Text(
              'Decline reason: ${entry.declineReason}',
              textAlign: TextAlign.center,
              style: const TextStyle(
                fontSize: 13,
                fontWeight: FontWeight.w600,
                color: Color(0xFFB91C1C),
              ),
            ),
          ],
          if (entry.cancellationReason != null) ...[
            const SizedBox(height: 10),
            Text(
              'Cancellation reason: ${entry.cancellationReason}',
              textAlign: TextAlign.center,
              style: const TextStyle(
                fontSize: 13,
                fontWeight: FontWeight.w500,
                color: ColorConstants.textBody,
              ),
            ),
          ],
          if (entry.services.isNotEmpty) ...[
            const SizedBox(height: 14),
            Container(
              width: double.infinity,
              padding: const EdgeInsets.all(12),
              decoration: BoxDecoration(
                color: Colors.white,
                borderRadius: BorderRadius.circular(14),
                border: Border.all(color: const Color(0xFFE2E8F0)),
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  const Text(
                    'Selected Services',
                    style: TextStyle(
                      fontSize: 12,
                      fontWeight: FontWeight.w700,
                      color: ColorConstants.textLight,
                    ),
                  ),
                  const SizedBox(height: 6),
                  ...entry.services.map(
                    (svc) => Padding(
                      padding: const EdgeInsets.symmetric(vertical: 2),
                      child: Row(
                        children: [
                          Expanded(
                            child: Text(
                              svc.name,
                              style: const TextStyle(
                                fontSize: 13,
                                fontWeight: FontWeight.w600,
                                color: ColorConstants.textHeadline,
                              ),
                            ),
                          ),
                          Text(
                            '₹${svc.price == svc.price.roundToDouble() ? svc.price.toInt() : svc.price.toStringAsFixed(2)} • ${svc.durationMinutes} min',
                            style: const TextStyle(
                              fontSize: 12,
                              color: ColorConstants.textBody,
                            ),
                          ),
                        ],
                      ),
                    ),
                  ),
                ],
              ),
            ),
          ],
          if (timestamps.isNotEmpty) ...[
            const SizedBox(height: 12),
            Wrap(
              spacing: 12,
              runSpacing: 6,
              alignment: WrapAlignment.center,
              children: timestamps,
            ),
          ],
        ],
      ),
    );
  }

  String _descriptionForStatus(CustomerQueueEntryDto entry) {
    switch (entry.status) {
      case QueueEntryStatus.pendingApproval:
        return 'Your request is awaiting staff approval. No token has been issued yet.';
      case QueueEntryStatus.waiting:
        return 'Approved and in the active queue. Watch for your token to be called.';
      case QueueEntryStatus.called:
        return 'Your token has been called. Please check in with branch staff.';
      case QueueEntryStatus.readyForService:
        return 'Your presence is confirmed. You are ready for service.';
      case QueueEntryStatus.inService:
        return 'Your service is currently in progress.';
      case QueueEntryStatus.completed:
        return 'Your queue visit has been completed.';
      case QueueEntryStatus.cancelled:
        return 'This queue entry was cancelled.';
      case QueueEntryStatus.noShow:
        return 'Marked as no-show after the call window.';
      case QueueEntryStatus.declined:
        return 'Your queue request was declined by the branch.';
      case QueueEntryStatus.unknown:
        return 'Queue entry status is unavailable.';
    }
  }

  List<Widget> _buildTimestamps(CustomerQueueEntryDto entry) {
    final items = <Widget>[];
    void addIfPresent(String label, DateTime? dt) {
      if (dt != null) {
        items.add(
          Text(
            '$label: ${_formatTime(dt)}',
            style: const TextStyle(
              fontSize: 11,
              color: ColorConstants.textLight,
            ),
          ),
        );
      }
    }

    addIfPresent('Joined', entry.createdAt);
    addIfPresent('Approved', entry.approvedAt);
    addIfPresent('Called', entry.calledAt);
    addIfPresent('Confirmed', entry.presenceConfirmedAt);
    addIfPresent('Started', entry.serviceStartedAt);
    addIfPresent('Completed', entry.completedAt);
    addIfPresent('Cancelled', entry.cancelledAt);
    addIfPresent('No-Show', entry.noShowAt);
    addIfPresent('Declined', entry.declinedAt);
    return items;
  }

  String _formatTime(DateTime dt) {
    final hh = dt.hour.toString().padLeft(2, '0');
    final mm = dt.minute.toString().padLeft(2, '0');
    return '$hh:$mm';
  }
}
