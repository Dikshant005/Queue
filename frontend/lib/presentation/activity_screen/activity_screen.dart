import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../constant/color_constants.dart';
import '../../constant/text_constants.dart';
import '../../core/network/api_exception.dart';
import '../../core/providers/core_providers.dart';
import '../../data/models/activity_models.dart';
import '../appointment_details_screen/appointment_details_screen.dart';
import '../auth_screens/providers/auth_provider.dart';
import '../home_screen/providers/home_nav_provider.dart';
import '../queue_tracker_screen/queue_tracker_screen.dart';
import 'providers/activity_provider.dart';
import 'widgets/activity_filter_bar.dart';
import 'widgets/activity_header.dart';
import 'widgets/activity_item_card.dart';
import 'widgets/activity_tabs_bar.dart';

class ActivityScreen extends ConsumerStatefulWidget {
  final bool autoLoad;

  const ActivityScreen({
    super.key,
    this.autoLoad = true,
  });

  @override
  ConsumerState<ActivityScreen> createState() => _ActivityScreenState();
}

class _ActivityScreenState extends ConsumerState<ActivityScreen> {
  String? _openingActivityId;

  @override
  void initState() {
    super.initState();
    if (widget.autoLoad) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (!mounted) return;
        if (ref.read(authControllerProvider).isAuthenticated) {
          ref.read(activityControllerProvider.notifier).ensureLoaded();
        }
      });
    }
  }

  Future<void> _openActivityDetail(CustomerActivityItemDto item) async {
    if (_openingActivityId != null) return;

    final parsed = ParsedActivityId.tryParse(item.activityId);
    if (parsed == null) {
      _showMessage('Invalid activity identifier: ${item.activityId}');
      return;
    }

    setState(() {
      _openingActivityId = parsed.raw;
    });

    try {
      final detail = await ref
          .read(activityRepositoryProvider)
          .getActivityDetail(parsed.raw);
      if (!mounted) return;

      final resolvedType = detail.item.activityType;
      final entityId = detail.targetEntityId;
      if (entityId.isEmpty) {
        _showMessage('Unable to resolve destination for this activity.');
        return;
      }

      if (resolvedType == ActivityType.queue) {
        await Navigator.of(context).push(
          MaterialPageRoute(
            builder: (_) => QueueTrackerScreen(entryId: entityId),
          ),
        );
      } else {
        await Navigator.of(context).push(
          MaterialPageRoute(
            builder: (_) => AppointmentDetailsScreen(appointmentId: entityId),
          ),
        );
      }
    } on ApiException catch (error) {
      if (!mounted) return;
      _showMessage(error.message);
    } catch (_) {
      if (!mounted) return;
      _showMessage('Unable to load activity details. Please try again.');
    } finally {
      if (mounted) {
        setState(() {
          _openingActivityId = null;
        });
      }
    }
  }

  void _showMessage(String message) {
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(content: Text(message)),
    );
  }

  @override
  Widget build(BuildContext context) {
    final authState = ref.watch(authControllerProvider);
    final feedState = ref.watch(activityControllerProvider);

    ref.listen<AuthState>(authControllerProvider, (previous, next) {
      if (previous?.isAuthenticated != true &&
          next.isAuthenticated &&
          (widget.autoLoad || ref.read(homeNavProvider).isActivity)) {
        ref.read(activityControllerProvider.notifier).ensureLoaded();
      }
    });

    return Scaffold(
      backgroundColor: ColorConstants.scaffoldBackground,
      body: SafeArea(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const ActivityHeader(),
            const ActivityTabsBar(),
            const SizedBox(height: 10),
            if (authState.isAuthenticated) ...[
              const ActivityFilterBar(),
              const SizedBox(height: 10),
            ],
            if (feedState.refreshWarning != null && feedState.items.isNotEmpty)
              _buildWarningBanner(feedState.refreshWarning!),
            Expanded(
              child: !authState.isAuthenticated
                  ? const Center(
                      child: Padding(
                        padding: EdgeInsets.symmetric(horizontal: 24),
                        child: Text(
                          'Log in to view your queue and appointment activity.',
                          textAlign: TextAlign.center,
                          style: TextStyle(color: ColorConstants.textBody),
                        ),
                      ),
                    )
                  : _buildFeedBody(feedState),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildWarningBanner(String message) {
    return Container(
      margin: const EdgeInsets.fromLTRB(20, 0, 20, 10),
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
      decoration: BoxDecoration(
        color: const Color(0xFFFEF3C7),
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: const Color(0xFFFDE68A)),
      ),
      child: Row(
        children: [
          const Icon(
            Icons.warning_amber_rounded,
            size: 18,
            color: Color(0xFFB45309),
          ),
          const SizedBox(width: 8),
          Expanded(
            child: Text(
              message,
              style: const TextStyle(
                fontSize: 12,
                fontWeight: FontWeight.w600,
                color: Color(0xFF92400E),
              ),
            ),
          ),
          IconButton(
            constraints: const BoxConstraints(),
            padding: EdgeInsets.zero,
            onPressed: () {
              ref.read(activityControllerProvider.notifier).clearWarning();
            },
            icon: const Icon(
              Icons.close_rounded,
              size: 16,
              color: Color(0xFF92400E),
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildFeedBody(ActivityFeedState feedState) {
    if (feedState.isLoading && feedState.items.isEmpty) {
      return const Center(child: CircularProgressIndicator());
    }

    if (feedState.errorMessage != null && feedState.items.isEmpty) {
      return Center(
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 24),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Text(
                feedState.errorMessage!,
                textAlign: TextAlign.center,
                style: const TextStyle(color: ColorConstants.textBody),
              ),
              const SizedBox(height: 12),
              ElevatedButton(
                onPressed: () {
                  ref
                      .read(activityControllerProvider.notifier)
                      .load(forceRefresh: true);
                },
                child: const Text('Retry'),
              ),
            ],
          ),
        ),
      );
    }

    if (feedState.items.isEmpty) {
      return _buildEmptyState(feedState);
    }

    return RefreshIndicator(
      onRefresh: () =>
          ref.read(activityControllerProvider.notifier).load(forceRefresh: true),
      child: ListView.builder(
        physics: const AlwaysScrollableScrollPhysics(),
        padding: const EdgeInsets.symmetric(horizontal: 20),
        itemCount: feedState.items.length + (feedState.hasNext ? 1 : 0),
        itemBuilder: (context, index) {
          if (index == feedState.items.length) {
            return Padding(
              padding: const EdgeInsets.symmetric(vertical: 12),
              child: Center(
                child: feedState.isLoadingMore
                    ? const CircularProgressIndicator()
                    : OutlinedButton(
                        onPressed: () {
                          ref
                              .read(activityControllerProvider.notifier)
                              .loadMore();
                        },
                        child: const Text('Load More'),
                      ),
              ),
            );
          }

          final item = feedState.items[index];
          return ActivityItemCard(
            item: item,
            isOpening: _openingActivityId == item.activityId,
            onTap: () => _openActivityDetail(item),
          );
        },
      ),
    );
  }

  Widget _buildEmptyState(ActivityFeedState feedState) {
    final hasSubFilters =
        feedState.filter.status != null || feedState.filter.hasDateFilter;
    final hasAnyFilter = feedState.filter.hasActiveFilters;

    return Center(
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 32),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Container(
              width: 72,
              height: 72,
              decoration: BoxDecoration(
                color: const Color(0xFFEFF6FF),
                borderRadius: BorderRadius.circular(24),
              ),
              child: const Icon(
                Icons.history_toggle_off_rounded,
                size: 36,
                color: ColorConstants.primaryBlue,
              ),
            ),
            const SizedBox(height: 20),
            Text(
              hasAnyFilter ? 'No Matching Activity' : 'No Activity Yet',
              textAlign: TextAlign.center,
              style: const TextStyle(
                fontSize: 20,
                fontWeight: FontWeight.w800,
                color: ColorConstants.textHeadline,
              ),
            ),
            const SizedBox(height: 8),
            Text(
              hasSubFilters
                  ? 'Try adjusting your status or date range filters.'
                  : 'Your queue visits and booked appointments will appear here.',
              textAlign: TextAlign.center,
              style: const TextStyle(
                fontSize: 14,
                fontWeight: FontWeight.w500,
                color: ColorConstants.textBody,
              ),
            ),
            const SizedBox(height: 24),
            if (hasAnyFilter)
              ElevatedButton(
                onPressed: () {
                  ref
                      .read(activityControllerProvider.notifier)
                      .clearFilters(keepTypeTab: !hasSubFilters ? false : true);
                },
                style: ElevatedButton.styleFrom(
                  backgroundColor: ColorConstants.primaryDark,
                  foregroundColor: Colors.white,
                  shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(24),
                  ),
                ),
                child: Text(hasSubFilters ? 'Clear Filters' : 'Show All Activity'),
              )
            else
              ElevatedButton(
                onPressed: () {
                  ref.read(homeNavProvider.notifier).selectTab(HomeNavTab.explore);
                },
                style: ElevatedButton.styleFrom(
                  backgroundColor: ColorConstants.primaryDark,
                  foregroundColor: Colors.white,
                  shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(24),
                  ),
                ),
                child: const Text(TextConstants.exploreClinicsButton),
              ),
          ],
        ),
      ),
    );
  }
}
