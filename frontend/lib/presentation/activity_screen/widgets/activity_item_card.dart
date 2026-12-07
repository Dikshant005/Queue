import 'package:flutter/material.dart';
import '../../../constant/color_constants.dart';
import '../../../constant/text_constants.dart';
import '../../../core/utils/branch_time.dart';
import '../../../data/models/activity_models.dart';
import '../../../data/models/appointment_models.dart';
import '../../../data/models/queue_models.dart';

class ActivityItemCard extends StatelessWidget {
  final CustomerActivityItemDto item;
  final bool isOpening;
  final VoidCallback onTap;

  const ActivityItemCard({
    super.key,
    required this.item,
    required this.isOpening,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    final badgeColors = _statusColors();
    final isQueue = item.isQueue;

    return Container(
      margin: const EdgeInsets.only(bottom: 14),
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: ColorConstants.cardBackground,
        borderRadius: BorderRadius.circular(18),
        border: Border.all(
          color: const Color(0xFFF1F5F9),
          width: 1.2,
        ),
        boxShadow: const [
          BoxShadow(
            color: Color(0x0A0F172A),
            blurRadius: 10,
            offset: Offset(0, 4),
          ),
        ],
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              _DomainBadge(isQueue: isQueue),
              const SizedBox(width: 8),
              Container(
                padding:
                    const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                decoration: BoxDecoration(
                  color: badgeColors.bg,
                  borderRadius: BorderRadius.circular(8),
                ),
                child: Text(
                  item.statusLabel,
                  style: TextStyle(
                    fontSize: 10,
                    fontWeight: FontWeight.w700,
                    color: badgeColors.fg,
                  ),
                ),
              ),
              const Spacer(),
              Text(
                BranchTimeHelper.formatShortDateTime(
                  item.activityAt,
                  item.branch.timezone,
                ),
                style: const TextStyle(
                  fontSize: 11,
                  fontWeight: FontWeight.w600,
                  color: ColorConstants.textLight,
                ),
              ),
            ],
          ),
          const SizedBox(height: 10),
          Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Container(
                width: 46,
                height: 46,
                decoration: BoxDecoration(
                  color: isQueue
                      ? const Color(0xFFEFF6FF)
                      : const Color(0xFFEEF2FF),
                  borderRadius: BorderRadius.circular(14),
                ),
                child: Center(
                  child: Icon(
                    isQueue
                        ? Icons.confirmation_number_outlined
                        : Icons.calendar_month_outlined,
                    color: isQueue
                        ? ColorConstants.primaryBlue
                        : const Color(0xFF4338CA),
                    size: 22,
                  ),
                ),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      item.servicesTitle,
                      style: const TextStyle(
                        fontSize: 15,
                        fontWeight: FontWeight.w700,
                        color: ColorConstants.textHeadline,
                      ),
                    ),
                    const SizedBox(height: 4),
                    Text(
                      '${item.branch.business.name} • ${item.branch.name}',
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: const TextStyle(
                        fontSize: 13,
                        fontWeight: FontWeight.w500,
                        color: ColorConstants.textBody,
                      ),
                    ),
                  ],
                ),
              ),
            ],
          ),
          const SizedBox(height: 10),
          if (isQueue && item.queue != null) _buildQueueDetails(item.queue!),
          if (!isQueue && item.appointment != null)
            _buildAppointmentDetails(item.appointment!),
          if (item.latestEvent != null) ...[
            const SizedBox(height: 8),
            Text(
              'Latest: ${item.latestEvent!.displayAction} • ${BranchTimeHelper.formatShortDateTime(item.latestEvent!.createdAt, item.branch.timezone)}',
              style: const TextStyle(
                fontSize: 11,
                fontWeight: FontWeight.w500,
                color: ColorConstants.textLight,
              ),
            ),
          ],
          const SizedBox(height: 12),
          Row(
            children: [
              if (item.totalDurationMinutes > 0 || item.totalPrice > 0)
                Text(
                  _formatSummaryMetrics(),
                  style: const TextStyle(
                    fontSize: 12,
                    fontWeight: FontWeight.w600,
                    color: ColorConstants.textBody,
                  ),
                ),
              const Spacer(),
              InkWell(
                onTap: isOpening ? null : onTap,
                borderRadius: BorderRadius.circular(20),
                child: Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 16,
                    vertical: 8,
                  ),
                  decoration: BoxDecoration(
                    color: const Color(0xFFF8FAFC),
                    borderRadius: BorderRadius.circular(20),
                    border: Border.all(
                      color: const Color(0xFFE2E8F0),
                      width: 0.9,
                    ),
                  ),
                  child: isOpening
                      ? const SizedBox(
                          width: 16,
                          height: 16,
                          child: CircularProgressIndicator(strokeWidth: 2),
                        )
                      : Text(
                          isQueue
                              ? 'View Tracker →'
                              : TextConstants.viewDetailsWithArrow,
                          style: const TextStyle(
                            fontSize: 12,
                            fontWeight: FontWeight.w700,
                            color: ColorConstants.textHeadline,
                          ),
                        ),
                ),
              ),
            ],
          ),
        ],
      ),
    );
  }

  String _formatSummaryMetrics() {
    final parts = <String>[];
    if (item.totalDurationMinutes > 0) {
      parts.add('${item.totalDurationMinutes} min');
    }
    if (item.totalPrice > 0) {
      final priceStr = item.totalPrice == item.totalPrice.roundToDouble()
          ? '₹${item.totalPrice.toInt()}'
          : '₹${item.totalPrice.toStringAsFixed(2)}';
      parts.add(priceStr);
    }
    return parts.join(' • ');
  }

  Widget _buildQueueDetails(ActivityQueueSummaryDto queue) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Wrap(
          spacing: 8,
          runSpacing: 6,
          children: [
            if (queue.token != null && queue.token!.tokenDisplay.isNotEmpty)
              _InfoTag(
                label: 'Token ${queue.token!.tokenDisplay}',
                bg: const Color(0xFFEFF6FF),
                fg: ColorConstants.primaryBlue,
              ),
            _InfoTag(
              label: queue.lane.displayName,
              bg: const Color(0xFFF1F5F9),
              fg: ColorConstants.textHeadline,
            ),
            if (queue.appointment != null)
              _InfoTag(
                label: 'Check-in #${queue.appointment!.bookingNumber}',
                bg: const Color(0xFFEEF2FF),
                fg: const Color(0xFF4338CA),
              ),
          ],
        ),
        if (queue.reason != null) ...[
          const SizedBox(height: 6),
          Text(
            'Reason: ${queue.reason}',
            style: const TextStyle(
              fontSize: 12,
              fontWeight: FontWeight.w500,
              color: ColorConstants.textBody,
            ),
          ),
        ],
      ],
    );
  }

  Widget _buildAppointmentDetails(ActivityAppointmentSummaryDto appointment) {
    final tz = item.branch.timezone;
    final dateLabel = BranchTimeHelper.formatDateInZone(
      appointment.scheduledStart,
      tz,
    );
    final timeRange = BranchTimeHelper.formatTimeRange(
      appointment.scheduledStart,
      appointment.scheduledEnd,
      tz,
    );

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Wrap(
          spacing: 8,
          runSpacing: 6,
          children: [
            _InfoTag(
              label: '#${appointment.bookingNumber}',
              bg: const Color(0xFFF1F5F9),
              fg: ColorConstants.textHeadline,
            ),
            if (item.hasAnyServiceCheckedIn)
              const _InfoTag(
                label: 'Queue Check-in Linked',
                bg: Color(0xFFEFF6FF),
                fg: ColorConstants.primaryBlue,
              ),
          ],
        ),
        const SizedBox(height: 6),
        Text(
          'Scheduled: $dateLabel • $timeRange',
          style: const TextStyle(
            fontSize: 12,
            fontWeight: FontWeight.w500,
            color: ColorConstants.textBody,
          ),
        ),
        if (appointment.cancellationReason != null) ...[
          const SizedBox(height: 4),
          Text(
            'Reason: ${appointment.cancellationReason}',
            style: const TextStyle(
              fontSize: 12,
              fontWeight: FontWeight.w500,
              color: ColorConstants.textBody,
            ),
          ),
        ],
      ],
    );
  }

  ({Color bg, Color fg}) _statusColors() {
    if (item.isQueue) {
      switch (item.queueStatus ?? QueueEntryStatus.unknown) {
        case QueueEntryStatus.pendingApproval:
          return (bg: const Color(0xFFFEF3C7), fg: const Color(0xFFB45309));
        case QueueEntryStatus.waiting:
          return (bg: const Color(0xFFEFF6FF), fg: ColorConstants.primaryBlue);
        case QueueEntryStatus.called:
        case QueueEntryStatus.readyForService:
        case QueueEntryStatus.inService:
          return (bg: const Color(0xFFDCFCE7), fg: const Color(0xFF15803D));
        case QueueEntryStatus.declined:
        case QueueEntryStatus.noShow:
          return (bg: const Color(0xFFFEE2E2), fg: const Color(0xFFB91C1C));
        case QueueEntryStatus.completed:
          return (bg: const Color(0xFFEFF6FF), fg: ColorConstants.primaryBlue);
        case QueueEntryStatus.cancelled:
        case QueueEntryStatus.unknown:
          return (bg: const Color(0xFFF1F5F9), fg: const Color(0xFF475569));
      }
    }

    switch (item.appointmentStatus ?? AppointmentStatus.unknown) {
      case AppointmentStatus.confirmed:
        return (bg: const Color(0xFFDCFCE7), fg: const Color(0xFF15803D));
      case AppointmentStatus.completed:
        return (bg: const Color(0xFFEFF6FF), fg: ColorConstants.primaryBlue);
      case AppointmentStatus.cancelled:
      case AppointmentStatus.unknown:
        return (bg: const Color(0xFFF1F5F9), fg: const Color(0xFF475569));
      case AppointmentStatus.noShow:
        return (bg: const Color(0xFFFEE2E2), fg: const Color(0xFFB91C1C));
    }
  }
}

class _DomainBadge extends StatelessWidget {
  final bool isQueue;

  const _DomainBadge({required this.isQueue});

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
      decoration: BoxDecoration(
        color: ColorConstants.primaryDark,
        borderRadius: BorderRadius.circular(8),
      ),
      child: Text(
        isQueue ? 'Queue' : 'Appointment',
        style: const TextStyle(
          fontSize: 10,
          fontWeight: FontWeight.w700,
          color: Colors.white,
        ),
      ),
    );
  }
}

class _InfoTag extends StatelessWidget {
  final String label;
  final Color bg;
  final Color fg;

  const _InfoTag({
    required this.label,
    required this.bg,
    required this.fg,
  });

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
      decoration: BoxDecoration(
        color: bg,
        borderRadius: BorderRadius.circular(8),
      ),
      child: Text(
        label,
        style: TextStyle(
          fontSize: 11,
          fontWeight: FontWeight.w700,
          color: fg,
        ),
      ),
    );
  }
}
