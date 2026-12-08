import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../constant/color_constants.dart';
import '../../data/models/notification_models.dart';
import '../appointment_details_screen/appointment_details_screen.dart';
import '../auth_screens/providers/auth_provider.dart';
import '../queue_tracker_screen/queue_tracker_screen.dart';
import 'providers/notifications_provider.dart';
import 'widgets/notification_filter_chips.dart';
import 'widgets/notification_tile.dart';
import 'widgets/notifications_top_bar.dart';

class NotificationsScreen extends ConsumerStatefulWidget {
  const NotificationsScreen({super.key});

  @override
  ConsumerState<NotificationsScreen> createState() =>
      _NotificationsScreenState();
}

class _NotificationsScreenState extends ConsumerState<NotificationsScreen> {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      if (ref.read(authControllerProvider).isAuthenticated) {
        ref
            .read(notificationsInboxControllerProvider.notifier)
            .load(forceRefresh: true);
      }
    });
  }

  Future<void> _onNotificationTap(CustomerNotificationDto item) async {
    final notifier = ref.read(notificationsInboxControllerProvider.notifier);
    if (!item.isRead) {
      await notifier.markAsRead(item.id);
    }
    if (!mounted) return;

    final target = item.resolveNavigationTarget();
    switch (target.type) {
      case NotificationTargetType.queueEntry:
        await Navigator.of(context).push(
          MaterialPageRoute(
            builder: (_) => QueueTrackerScreen(entryId: target.entityId),
          ),
        );
        break;
      case NotificationTargetType.appointment:
        await Navigator.of(context).push(
          MaterialPageRoute(
            builder: (_) =>
                AppointmentDetailsScreen(appointmentId: target.entityId),
          ),
        );
        break;
      case NotificationTargetType.none:
        ScaffoldMessenger.of(context).showSnackBar(
          const SnackBar(
            content: Text(
              'No detailed destination is linked to this notification.',
            ),
            behavior: SnackBarBehavior.floating,
            duration: Duration(seconds: 2),
          ),
        );
        break;
    }
  }

  @override
  Widget build(BuildContext context) {
    final authState = ref.watch(authControllerProvider);
    final inboxState = ref.watch(notificationsInboxControllerProvider);

    ref.listen<AuthState>(authControllerProvider, (previous, next) {
      if (previous?.isAuthenticated != true && next.isAuthenticated) {
        ref
            .read(notificationsInboxControllerProvider.notifier)
            .load(forceRefresh: true);
      }
    });

    return Scaffold(
      backgroundColor: ColorConstants.scaffoldBackground,
      body: SafeArea(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            const NotificationsTopBar(),
            const SizedBox(height: 6),
            const NotificationFilterChips(),
            const SizedBox(height: 12),
            if (inboxState.actionError != null && inboxState.items.isNotEmpty)
              _buildActionWarningBanner(inboxState.actionError!),
            Expanded(
              child: !authState.isAuthenticated
                  ? const Center(
                      child: Padding(
                        padding: EdgeInsets.symmetric(horizontal: 24),
                        child: Text(
                          'Please log in to view your notifications.',
                          textAlign: TextAlign.center,
                          style: TextStyle(
                            color: ColorConstants.textBody,
                            fontSize: 14,
                          ),
                        ),
                      ),
                    )
                  : _buildBody(inboxState),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildActionWarningBanner(String message) {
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
              ref
                  .read(notificationsInboxControllerProvider.notifier)
                  .clearActionError();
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

  Widget _buildBody(NotificationsInboxState inboxState) {
    if (inboxState.isLoading && inboxState.items.isEmpty) {
      return const Center(child: CircularProgressIndicator());
    }

    if (inboxState.errorMessage != null && inboxState.items.isEmpty) {
      return Center(
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 24),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Text(
                inboxState.errorMessage!,
                textAlign: TextAlign.center,
                style: const TextStyle(color: ColorConstants.textBody),
              ),
              const SizedBox(height: 12),
              ElevatedButton(
                onPressed: () {
                  ref
                      .read(notificationsInboxControllerProvider.notifier)
                      .load(forceRefresh: true);
                },
                child: const Text('Retry'),
              ),
            ],
          ),
        ),
      );
    }

    if (inboxState.items.isEmpty) {
      return RefreshIndicator(
        onRefresh: () => ref
            .read(notificationsInboxControllerProvider.notifier)
            .load(forceRefresh: true),
        child: ListView(
          physics: const AlwaysScrollableScrollPhysics(),
          children: const [
            SizedBox(height: 140),
            Center(
              child: Text(
                'No notifications in this category',
                style: TextStyle(
                  color: ColorConstants.textBody,
                  fontSize: 14,
                ),
              ),
            ),
          ],
        ),
      );
    }

    return RefreshIndicator(
      onRefresh: () => ref
          .read(notificationsInboxControllerProvider.notifier)
          .load(forceRefresh: true),
      child: ListView.builder(
        physics: const AlwaysScrollableScrollPhysics(),
        itemCount: inboxState.items.length + (inboxState.hasNext ? 1 : 0),
        itemBuilder: (context, index) {
          if (index == inboxState.items.length) {
            return Padding(
              padding: const EdgeInsets.symmetric(vertical: 12),
              child: Center(
                child: inboxState.isLoadingMore
                    ? const CircularProgressIndicator()
                    : OutlinedButton(
                        onPressed: () {
                          ref
                              .read(notificationsInboxControllerProvider.notifier)
                              .loadMore();
                        },
                        child: const Text('Load More'),
                      ),
              ),
            );
          }

          final item = inboxState.items[index];
          return NotificationTile(
            notification: item,
            isMarkingRead: inboxState.markingIds.contains(item.id),
            onTap: () => _onNotificationTap(item),
          );
        },
      ),
    );
  }
}
