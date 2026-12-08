import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../constant/color_constants.dart';
import '../../../constant/text_constants.dart';
import '../../auth_screens/providers/auth_provider.dart';
import '../notification_preferences_screen.dart';
import '../providers/notifications_provider.dart';

class NotificationsTopBar extends ConsumerWidget {
  const NotificationsTopBar({super.key});

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final canPop = Navigator.of(context).canPop();
    final isAuthenticated = ref.watch(
      authControllerProvider.select((s) => s.isAuthenticated),
    );
    final unreadCount = ref.watch(unreadNotificationCountProvider);
    final isMarkingAll = ref.watch(
      notificationsInboxControllerProvider.select((s) => s.isMarkingAllRead),
    );

    return Padding(
      padding: EdgeInsets.only(
        left: canPop ? 8 : 20,
        right: 12,
        top: 14,
        bottom: 8,
      ),
      child: Row(
        children: [
          if (canPop)
            IconButton(
              onPressed: () => Navigator.of(context).pop(),
              icon: const Icon(
                Icons.chevron_left_rounded,
                size: 30,
                color: ColorConstants.textHeadline,
              ),
              splashRadius: 24,
            ),
          const Expanded(
            child: Text(
              TextConstants.notificationsTitle,
              style: TextStyle(
                fontSize: 24,
                fontWeight: FontWeight.w800,
                color: ColorConstants.textHeadline,
                letterSpacing: -0.5,
              ),
            ),
          ),
          if (isAuthenticated && unreadCount > 0)
            TextButton(
              key: const ValueKey('notifications-mark-all-read'),
              onPressed: isMarkingAll
                  ? null
                  : () {
                      ref
                          .read(notificationsInboxControllerProvider.notifier)
                          .markAllAsRead();
                    },
              style: TextButton.styleFrom(
                foregroundColor: ColorConstants.primaryBlue,
                padding: const EdgeInsets.symmetric(horizontal: 10),
                textStyle: const TextStyle(
                  fontSize: 12,
                  fontWeight: FontWeight.w700,
                ),
              ),
              child: isMarkingAll
                  ? const SizedBox(
                      width: 14,
                      height: 14,
                      child: CircularProgressIndicator(strokeWidth: 2),
                    )
                  : const Text('Mark all read'),
            ),
          if (isAuthenticated)
            IconButton(
              key: const ValueKey('notifications-preferences-button'),
              tooltip: 'Notification Preferences',
              onPressed: () {
                Navigator.of(context).push(
                  MaterialPageRoute(
                    builder: (_) => const NotificationPreferencesScreen(),
                  ),
                );
              },
              icon: const Icon(
                Icons.tune_rounded,
                color: ColorConstants.textHeadline,
                size: 22,
              ),
            ),
        ],
      ),
    );
  }
}
