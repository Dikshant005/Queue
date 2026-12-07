import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../constant/color_constants.dart';
import '../providers/activity_provider.dart';

class ActivityTabsBar extends ConsumerWidget {
  const ActivityTabsBar({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final currentTab =
        ref.watch(activityControllerProvider.select((s) => s.activeTab));

    return Container(
      decoration: const BoxDecoration(
        border: Border(
          bottom: BorderSide(
            color: Color(0xFFF1F5F9),
            width: 1.5,
          ),
        ),
      ),
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 20),
        child: Row(
          children: [
            _buildTab(
              ref: ref,
              label: 'All',
              tab: ActivityFeedTab.all,
              isSelected: currentTab.isAll,
            ),
            const SizedBox(width: 28),
            _buildTab(
              ref: ref,
              label: 'Appointments',
              tab: ActivityFeedTab.appointments,
              isSelected: currentTab.isAppointments,
            ),
            const SizedBox(width: 28),
            _buildTab(
              ref: ref,
              label: 'Queue',
              tab: ActivityFeedTab.queue,
              isSelected: currentTab.isQueue,
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildTab({
    required WidgetRef ref,
    required String label,
    required ActivityFeedTab tab,
    required bool isSelected,
  }) {
    return InkWell(
      key: ValueKey('activity-tab-${tab.name}'),
      onTap: () {
        ref.read(activityControllerProvider.notifier).selectTab(tab);
      },
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          Padding(
            padding: const EdgeInsets.symmetric(vertical: 10),
            child: Text(
              label,
              style: TextStyle(
                fontSize: 15,
                fontWeight: isSelected ? FontWeight.w700 : FontWeight.w500,
                color: isSelected
                    ? ColorConstants.primaryBlue
                    : ColorConstants.textBody,
              ),
            ),
          ),
          Container(
            height: 2.5,
            width: 72,
            decoration: BoxDecoration(
              color: isSelected
                  ? ColorConstants.primaryBlue
                  : Colors.transparent,
              borderRadius: BorderRadius.circular(2),
            ),
          ),
        ],
      ),
    );
  }
}
