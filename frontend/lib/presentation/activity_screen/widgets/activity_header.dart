import 'package:flutter/material.dart';
import '../../../constant/color_constants.dart';
import '../../../constant/text_constants.dart';
import '../../active_queues_screen/active_queues_screen.dart';
import '../../my_appointments_screen/my_appointments_screen.dart';
import '../../queue_history_screen/queue_history_screen.dart';

class ActivityHeader extends StatelessWidget {
  const ActivityHeader({super.key});

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.only(left: 20, right: 12, top: 18, bottom: 12),
      child: Row(
        children: [
          const Expanded(
            child: Text(
              TextConstants.navActivity,
              style: TextStyle(
                fontSize: 26,
                fontWeight: FontWeight.w800,
                color: ColorConstants.textHeadline,
                letterSpacing: -0.5,
              ),
            ),
          ),
          TextButton.icon(
            onPressed: () {
              Navigator.of(context).push(
                MaterialPageRoute(
                  builder: (_) => const ActiveQueuesScreen(),
                ),
              );
            },
            icon: const Icon(Icons.confirmation_number_outlined, size: 16),
            label: const Text('Queues'),
            style: TextButton.styleFrom(
              foregroundColor: ColorConstants.primaryBlue,
              padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
              textStyle: const TextStyle(
                fontSize: 12,
                fontWeight: FontWeight.w700,
              ),
            ),
          ),
          IconButton(
            tooltip: TextConstants.myAppointments,
            onPressed: () {
              Navigator.of(context).push(
                MaterialPageRoute(
                  builder: (_) => const MyAppointmentsScreen(),
                ),
              );
            },
            icon: const Icon(
              Icons.calendar_month_outlined,
              color: ColorConstants.textHeadline,
              size: 21,
            ),
          ),
          IconButton(
            tooltip: 'Queue History',
            onPressed: () {
              Navigator.of(context).push(
                MaterialPageRoute(
                  builder: (_) => const QueueHistoryScreen(),
                ),
              );
            },
            icon: const Icon(
              Icons.history_rounded,
              color: ColorConstants.textHeadline,
              size: 22,
            ),
          ),
        ],
      ),
    );
  }
}
