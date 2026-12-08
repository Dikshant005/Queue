import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../constant/asset_constants.dart';
import '../../../constant/color_constants.dart';
import '../../../constant/dimen_constants.dart';
import '../../../core/location/location_service.dart';
import '../../notifications_screen/notifications_screen.dart';
import '../../notifications_screen/providers/notifications_provider.dart';
import '../../select_location_screen/providers/location_provider.dart';
import '../providers/home_provider.dart';

class HomeHeader extends ConsumerWidget {
  const HomeHeader({super.key});

  Future<void> _onLocationTap(BuildContext context, WidgetRef ref) async {
    final locationState = ref.read(locationControllerProvider);
    final notifier = ref.read(locationControllerProvider.notifier);

    if (locationState.permission == AppLocationPermission.deniedForever) {
      await notifier.openAppSettings();
      return;
    }
    if (locationState.permission == AppLocationPermission.serviceDisabled) {
      await notifier.openLocationSettings();
      return;
    }

    final result = await notifier.requestPermissionAndFetch();
    if (!context.mounted) return;
    if (result.hasCoordinates) {
      await ref
          .read(homeControllerProvider.notifier)
          .loadHome(forceRefresh: true, skipLocationCheck: true);
    } else if (result.statusMessage != null) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(result.statusMessage!),
          behavior: SnackBarBehavior.floating,
          duration: const Duration(seconds: 2),
        ),
      );
    }
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final locationState = ref.watch(locationControllerProvider);
    final unreadCount = ref.watch(unreadNotificationCountProvider);

    return Row(
      mainAxisAlignment: MainAxisAlignment.spaceBetween,
      children: [
        // Left: FlowGuard mini ribbon logo + Location permission/status action
        InkWell(
          onTap: () => _onLocationTap(context, ref),
          borderRadius: BorderRadius.circular(DimenConstants.radiusSmall),
          child: Padding(
            padding: const EdgeInsets.symmetric(
              vertical: DimenConstants.spacingExtraSmall,
              horizontal: DimenConstants.spacingExtraSmall,
            ),
            child: Row(
              children: [
                Image.asset(
                  AssetConstants.logo,
                  height: DimenConstants.homeHeaderLogoSize,
                  width: DimenConstants.homeHeaderLogoSize,
                  fit: BoxFit.contain,
                  errorBuilder: (context, error, stackTrace) {
                    return const Icon(
                      Icons.waves_rounded,
                      size: DimenConstants.homeHeaderLogoSize,
                      color: ColorConstants.primaryBlue,
                    );
                  },
                ),
                const SizedBox(width: DimenConstants.spacingSmall),
                Text(
                  locationState.headerLabel,
                  style: const TextStyle(
                    fontSize: DimenConstants.fontSizeCardTitle,
                    fontWeight: FontWeight.w700,
                    color: ColorConstants.textHeadline,
                  ),
                ),
                const SizedBox(width: DimenConstants.spacingExtraSmall),
                Icon(
                  locationState.hasCoordinates
                      ? Icons.my_location_rounded
                      : Icons.keyboard_arrow_down_rounded,
                  size: 18,
                  color: locationState.hasCoordinates
                      ? ColorConstants.primaryBlue
                      : ColorConstants.textHeadline,
                ),
              ],
            ),
          ),
        ),

        // Right: Notification Bell Action
        Stack(
          clipBehavior: Clip.none,
          children: [
            IconButton(
              onPressed: () {
                Navigator.of(context).push(
                  MaterialPageRoute(
                    builder: (_) => const NotificationsScreen(),
                  ),
                );
              },
              icon: const Icon(
                Icons.notifications_none_rounded,
                size: 26,
                color: ColorConstants.textHeadline,
              ),
              splashRadius: 24,
            ),
            if (unreadCount > 0)
              Positioned(
                right: 6,
                top: 6,
                child: Container(
                  key: const ValueKey('home-unread-badge'),
                  padding: const EdgeInsets.symmetric(
                    horizontal: 5,
                    vertical: 1.5,
                  ),
                  constraints: const BoxConstraints(minWidth: 16, minHeight: 16),
                  decoration: BoxDecoration(
                    color: const Color(0xFFEF4444),
                    borderRadius: BorderRadius.circular(10),
                  ),
                  child: Text(
                    unreadCount > 99 ? '99+' : '$unreadCount',
                    textAlign: TextAlign.center,
                    style: const TextStyle(
                      color: Colors.white,
                      fontSize: 10,
                      fontWeight: FontWeight.w800,
                      height: 1.1,
                    ),
                  ),
                ),
              ),
          ],
        ),
      ],
    );
  }
}

