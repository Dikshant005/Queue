import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../constant/color_constants.dart';
import '../../../data/models/activity_models.dart';
import '../providers/activity_provider.dart';

class ActivityFilterBar extends ConsumerWidget {
  const ActivityFilterBar({super.key});

  String _formatDateParam(DateTime date) {
    final yyyy = date.year.toString().padLeft(4, '0');
    final mm = date.month.toString().padLeft(2, '0');
    final dd = date.day.toString().padLeft(2, '0');
    return '$yyyy-$mm-$dd';
  }

  Future<void> _pickDateRange(
    BuildContext context,
    WidgetRef ref,
    ActivityFeedFilter currentFilter,
  ) async {
    final now = DateTime.now();
    final initialStart = currentFilter.fromDate != null
        ? DateTime.tryParse(currentFilter.fromDate!)
        : null;
    final initialEnd = currentFilter.toDate != null
        ? DateTime.tryParse(currentFilter.toDate!)
        : null;

    final picked = await showDateRangePicker(
      context: context,
      firstDate: DateTime(2024, 1, 1),
      lastDate: DateTime(2035, 12, 31),
      initialDateRange: (initialStart != null && initialEnd != null)
          ? DateTimeRange(start: initialStart, end: initialEnd)
          : DateTimeRange(
              start: now.subtract(const Duration(days: 7)),
              end: now,
            ),
    );
    if (picked == null) return;

    await ref.read(activityControllerProvider.notifier).setDateRange(
          fromDate: _formatDateParam(picked.start),
          toDate: _formatDateParam(picked.end),
        );
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final filter = ref.watch(activityControllerProvider.select((s) => s.filter));
    final supportedStatuses = ActivityStatusFilter.valuesForType(filter.type);
    final notifier = ref.read(activityControllerProvider.notifier);

    final dateLabel = filter.hasDateFilter
        ? (filter.fromDate == filter.toDate
            ? (filter.fromDate ?? 'Dates')
            : '${filter.fromDate ?? ''} → ${filter.toDate ?? ''}')
        : 'Dates';

    return SizedBox(
      height: 44,
      child: ListView(
        scrollDirection: Axis.horizontal,
        padding: const EdgeInsets.symmetric(horizontal: 20),
        children: [
          _FilterPill(
            key: const ValueKey('activity-date-filter-chip'),
            label: dateLabel,
            icon: Icons.date_range_rounded,
            isSelected: filter.hasDateFilter,
            onTap: () => _pickDateRange(context, ref, filter),
            onClear: filter.hasDateFilter
                ? () => notifier.setDateRange(fromDate: null, toDate: null)
                : null,
          ),
          const SizedBox(width: 8),
          _FilterPill(
            key: const ValueKey('activity-status-all'),
            label: 'All Statuses',
            isSelected: filter.status == null,
            onTap: () => notifier.selectStatus(null),
          ),
          for (final status in supportedStatuses) ...[
            const SizedBox(width: 8),
            _FilterPill(
              key: ValueKey('activity-status-${status.apiValue}'),
              label: status.displayLabel,
              isSelected: filter.status == status,
              onTap: () => notifier.selectStatus(
                filter.status == status ? null : status,
              ),
            ),
          ],
          if (filter.status != null || filter.hasDateFilter) ...[
            const SizedBox(width: 8),
            TextButton(
              onPressed: () => notifier.clearFilters(keepTypeTab: true),
              style: TextButton.styleFrom(
                foregroundColor: ColorConstants.primaryBlue,
                padding: const EdgeInsets.symmetric(horizontal: 10),
                textStyle: const TextStyle(
                  fontSize: 12,
                  fontWeight: FontWeight.w700,
                ),
              ),
              child: const Text('Reset'),
            ),
          ],
        ],
      ),
    );
  }
}

class _FilterPill extends StatelessWidget {
  final String label;
  final IconData? icon;
  final bool isSelected;
  final VoidCallback onTap;
  final VoidCallback? onClear;

  const _FilterPill({
    super.key,
    required this.label,
    this.icon,
    required this.isSelected,
    required this.onTap,
    this.onClear,
  });

  @override
  Widget build(BuildContext context) {
    return Material(
      color: isSelected
          ? ColorConstants.primaryBlue.withValues(alpha: 0.1)
          : const Color(0xFFF8FAFC),
      borderRadius: BorderRadius.circular(20),
      child: InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(20),
        child: Container(
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(20),
            border: Border.all(
              color: isSelected
                  ? ColorConstants.primaryBlue
                  : const Color(0xFFE2E8F0),
              width: 1,
            ),
          ),
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: [
              if (icon != null) ...[
                Icon(
                  icon,
                  size: 14,
                  color: isSelected
                      ? ColorConstants.primaryBlue
                      : ColorConstants.textBody,
                ),
                const SizedBox(width: 5),
              ],
              Text(
                label,
                style: TextStyle(
                  fontSize: 12,
                  fontWeight: isSelected ? FontWeight.w700 : FontWeight.w600,
                  color: isSelected
                      ? ColorConstants.primaryBlue
                      : ColorConstants.textHeadline,
                ),
              ),
              if (onClear != null) ...[
                const SizedBox(width: 4),
                GestureDetector(
                  onTap: onClear,
                  child: const Icon(
                    Icons.close_rounded,
                    size: 14,
                    color: ColorConstants.primaryBlue,
                  ),
                ),
              ],
            ],
          ),
        ),
      ),
    );
  }
}
