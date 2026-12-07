import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../constant/color_constants.dart';
import '../../../constant/dimen_constants.dart';
import '../../../constant/text_constants.dart';
import '../../appointment_details_screen/appointment_details_screen.dart';
import '../providers/home_nav_provider.dart';
import '../providers/home_provider.dart';

class UpcomingAppointmentCard extends ConsumerWidget {
  const UpcomingAppointmentCard({super.key});

  String _formatDateTime(DateTime? dt) {
    if (dt == null) return '';
    final local = dt.toLocal();
    const months = [
      'Jan',
      'Feb',
      'Mar',
      'Apr',
      'May',
      'Jun',
      'Jul',
      'Aug',
      'Sep',
      'Oct',
      'Nov',
      'Dec',
    ];
    final hour12 = local.hour % 12 == 0 ? 12 : local.hour % 12;
    final min = local.minute.toString().padLeft(2, '0');
    final period = local.hour >= 12 ? 'PM' : 'AM';
    return '${local.day} ${months[local.month - 1]} • $hour12:$min $period';
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final appointment =
        ref.watch(homeControllerProvider).dashboard?.upcomingAppointment;
    if (appointment == null) {
      return const SizedBox.shrink();
    }

    final serviceLabel = appointment.services.isNotEmpty
        ? appointment.services.map((s) => s.name).join(', ')
        : appointment.businessName;
    final dateLabel = _formatDateTime(appointment.scheduledStart);
    final summaryLine = dateLabel.isNotEmpty
        ? '$dateLabel | $serviceLabel'
        : '${appointment.businessName} | $serviceLabel';

    return InkWell(
      onTap: () {
        if (appointment.id.isNotEmpty) {
          Navigator.of(context).push(
            MaterialPageRoute(
              builder: (_) =>
                  AppointmentDetailsScreen(appointmentId: appointment.id),
            ),
          );
        } else {
          ref.read(homeNavProvider.notifier).selectTab(HomeNavTab.activity);
        }
      },
      borderRadius: BorderRadius.circular(DimenConstants.radiusCard),
      child: Container(
        padding: const EdgeInsets.symmetric(
          horizontal: DimenConstants.spacingMedium,
          vertical: DimenConstants.spacingMedium - 2,
        ),
        decoration: BoxDecoration(
          color: ColorConstants.cardBackground,
          borderRadius: BorderRadius.circular(DimenConstants.radiusCard),
          border: Border.all(
            color: ColorConstants.subtleBorder,
            width: 1.1,
          ),
          boxShadow: const [
            BoxShadow(
              color: ColorConstants.shadowColor,
              blurRadius: 8,
              offset: Offset(0, 3),
            ),
          ],
        ),
        child: Row(
          children: [
            Container(
              width: 44,
              height: 44,
              decoration: BoxDecoration(
                color: ColorConstants.inputBackground,
                borderRadius: BorderRadius.circular(
                  DimenConstants.radiusMedium - 4,
                ),
                border: Border.all(
                  color: ColorConstants.inputBorder.withValues(alpha: 0.6),
                  width: 1.0,
                ),
              ),
              child: const Icon(
                Icons.calendar_month_outlined,
                size: 22,
                color: ColorConstants.textHeadline,
              ),
            ),
            const SizedBox(width: DimenConstants.spacingMedium),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                mainAxisSize: MainAxisSize.min,
                children: [
                  Row(
                    children: [
                      const Text(
                        TextConstants.upcomingAppointment,
                        style: TextStyle(
                          fontSize: DimenConstants.fontSizeBody,
                          fontWeight: FontWeight.w700,
                          color: ColorConstants.textHeadline,
                        ),
                      ),
                      if (appointment.bookingNumber.isNotEmpty) ...[
                        const SizedBox(width: 8),
                        Expanded(
                          child: Text(
                            '#${appointment.bookingNumber}',
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: const TextStyle(
                              fontSize: 11,
                              fontWeight: FontWeight.w600,
                              color: ColorConstants.primaryBlue,
                            ),
                          ),
                        ),
                      ],
                    ],
                  ),
                  const SizedBox(height: 3),
                  Text(
                    summaryLine,
                    style: const TextStyle(
                      fontSize: DimenConstants.fontSizeSmall,
                      fontWeight: FontWeight.w400,
                      color: ColorConstants.textBody,
                    ),
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                  ),
                ],
              ),
            ),
            const Icon(
              Icons.chevron_right_rounded,
              size: 22,
              color: ColorConstants.textLight,
            ),
          ],
        ),
      ),
    );
  }
}
