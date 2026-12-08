import 'package:flutter/material.dart';
import '../../../constant/color_constants.dart';
import '../../../core/utils/branch_time.dart';
import '../../../data/models/notification_models.dart';

class NotificationTile extends StatelessWidget {
  final CustomerNotificationDto notification;
  final bool isMarkingRead;
  final VoidCallback onTap;

  const NotificationTile({
    super.key,
    required this.notification,
    required this.isMarkingRead,
    required this.onTap,
  });

  ({IconData icon, Color bg, Color fg}) _categoryVisuals() {
    switch (notification.category) {
      case NotificationCategory.queue:
        return (
          icon: Icons.confirmation_number_outlined,
          bg: const Color(0xFFEFF6FF),
          fg: ColorConstants.primaryBlue,
        );
      case NotificationCategory.appointment:
        return (
          icon: Icons.calendar_month_outlined,
          bg: const Color(0xFFDCFCE7),
          fg: const Color(0xFF16A34A),
        );
      case NotificationCategory.system:
        return (
          icon: Icons.notifications_none_rounded,
          bg: const Color(0xFFF1F5F9),
          fg: const Color(0xFF475569),
        );
    }
  }

  @override
  Widget build(BuildContext context) {
    final visuals = _categoryVisuals();
    final isUnread = !notification.isRead;
    final formattedTime =
        BranchTimeHelper.formatShortDateTime(notification.createdAt, null);

    return Material(
      color: isUnread ? const Color(0xFFF8FAFF) : Colors.transparent,
      child: InkWell(
        onTap: isMarkingRead ? null : onTap,
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 13),
          child: Row(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Container(
                width: 46,
                height: 46,
                decoration: BoxDecoration(
                  color: visuals.bg,
                  shape: BoxShape.circle,
                ),
                child: Center(
                  child: Icon(
                    visuals.icon,
                    color: visuals.fg,
                    size: 22,
                  ),
                ),
              ),
              const SizedBox(width: 14),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Row(
                      children: [
                        if (isUnread) ...[
                          Container(
                            key: ValueKey('notif-unread-dot-${notification.id}'),
                            width: 8,
                            height: 8,
                            margin: const EdgeInsets.only(right: 6),
                            decoration: const BoxDecoration(
                              color: ColorConstants.primaryBlue,
                              shape: BoxShape.circle,
                            ),
                          ),
                        ],
                        Expanded(
                          child: Text(
                            notification.title,
                            style: TextStyle(
                              fontSize: 15,
                              fontWeight:
                                  isUnread ? FontWeight.w800 : FontWeight.w600,
                              color: ColorConstants.textHeadline,
                            ),
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 4),
                    Text(
                      notification.message,
                      style: const TextStyle(
                        fontSize: 13,
                        fontWeight: FontWeight.w500,
                        color: ColorConstants.textBody,
                      ),
                    ),
                    const SizedBox(height: 4),
                    Text(
                      '${notification.category.displayLabel} • $formattedTime',
                      style: const TextStyle(
                        fontSize: 11,
                        fontWeight: FontWeight.w500,
                        color: ColorConstants.textLight,
                      ),
                    ),
                  ],
                ),
              ),
              const SizedBox(width: 8),
              if (isMarkingRead)
                const Padding(
                  padding: EdgeInsets.only(top: 12),
                  child: SizedBox(
                    width: 16,
                    height: 16,
                    child: CircularProgressIndicator(strokeWidth: 2),
                  ),
                )
              else if (notification.isNavigable)
                const Padding(
                  padding: EdgeInsets.only(top: 10),
                  child: Icon(
                    Icons.chevron_right_rounded,
                    color: ColorConstants.textLight,
                    size: 20,
                  ),
                ),
            ],
          ),
        ),
      ),
    );
  }
}
