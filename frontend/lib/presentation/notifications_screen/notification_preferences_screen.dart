import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../constant/color_constants.dart';
import '../../core/providers/core_providers.dart';
import '../auth_screens/providers/auth_provider.dart';
import 'providers/notifications_provider.dart';

class NotificationPreferencesScreen extends ConsumerStatefulWidget {
  const NotificationPreferencesScreen({super.key});

  @override
  ConsumerState<NotificationPreferencesScreen> createState() =>
      _NotificationPreferencesScreenState();
}

class _NotificationPreferencesScreenState
    extends ConsumerState<NotificationPreferencesScreen> {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      if (ref.read(authControllerProvider).isAuthenticated) {
        ref
            .read(notificationPreferencesControllerProvider.notifier)
            .ensureLoaded();
      }
    });
  }

  Future<void> _updatePreference({
    bool? pushEnabled,
    bool? queueEnabled,
    bool? appointmentEnabled,
  }) async {
    final ok = await ref
        .read(notificationPreferencesControllerProvider.notifier)
        .updatePreference(
          pushEnabled: pushEnabled,
          queueEnabled: queueEnabled,
          appointmentEnabled: appointmentEnabled,
        );
    if (!mounted || ok) return;
    final error =
        ref.read(notificationPreferencesControllerProvider).saveError;
    if (error != null) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(content: Text(error)),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    final authState = ref.watch(authControllerProvider);
    final prefState = ref.watch(notificationPreferencesControllerProvider);
    final tokenProvider = ref.watch(pushTokenProvider);

    return Scaffold(
      backgroundColor: ColorConstants.scaffoldBackground,
      appBar: AppBar(
        backgroundColor: Colors.transparent,
        elevation: 0,
        leading: IconButton(
          onPressed: () => Navigator.of(context).pop(),
          icon: const Icon(
            Icons.chevron_left_rounded,
            size: 32,
            color: ColorConstants.textHeadline,
          ),
          splashRadius: 24,
        ),
        title: const Text(
          'Notification Preferences',
          style: TextStyle(
            fontSize: 18,
            fontWeight: FontWeight.w800,
            color: ColorConstants.textHeadline,
            letterSpacing: -0.4,
          ),
        ),
      ),
      body: SafeArea(
        child: !authState.isAuthenticated
            ? const Center(
                child: Padding(
                  padding: EdgeInsets.symmetric(horizontal: 24),
                  child: Text(
                    'Please log in to manage notification preferences.',
                    textAlign: TextAlign.center,
                    style: TextStyle(color: ColorConstants.textBody),
                  ),
                ),
              )
            : _buildBody(prefState, tokenProvider.isConfigured),
      ),
    );
  }

  Widget _buildBody(
    NotificationPreferencesState prefState,
    bool isPushSdkConfigured,
  ) {
    if (prefState.isLoading && prefState.preferences == null) {
      return const Center(child: CircularProgressIndicator());
    }

    if (prefState.errorMessage != null && prefState.preferences == null) {
      return Center(
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 24),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Text(
                prefState.errorMessage!,
                textAlign: TextAlign.center,
                style: const TextStyle(color: ColorConstants.textBody),
              ),
              const SizedBox(height: 12),
              ElevatedButton(
                onPressed: () {
                  ref
                      .read(notificationPreferencesControllerProvider.notifier)
                      .load(forceRefresh: true);
                },
                child: const Text('Retry'),
              ),
            ],
          ),
        ),
      );
    }

    final prefs = prefState.preferences;
    if (prefs == null) {
      return const SizedBox.shrink();
    }

    return ListView(
      padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 12),
      children: [
        if (!isPushSdkConfigured) ...[
          Container(
            margin: const EdgeInsets.only(bottom: 16),
            padding: const EdgeInsets.all(14),
            decoration: BoxDecoration(
              color: const Color(0xFFF8FAFC),
              borderRadius: BorderRadius.circular(14),
              border: Border.all(color: const Color(0xFFE2E8F0)),
            ),
            child: const Row(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Icon(
                  Icons.info_outline_rounded,
                  size: 18,
                  color: ColorConstants.textBody,
                ),
                SizedBox(width: 10),
                Expanded(
                  child: Text(
                    'Push notification delivery (FCM) is not configured in this build. Your preferences below are saved to your account and your in-app inbox stays active.',
                    style: TextStyle(
                      fontSize: 12,
                      fontWeight: FontWeight.w500,
                      color: ColorConstants.textBody,
                    ),
                  ),
                ),
              ],
            ),
          ),
        ],
        _PreferenceTile(
          key: const ValueKey('pref-push-switch'),
          icon: Icons.notifications_active_outlined,
          title: 'Push Notifications',
          subtitle: 'Allow push delivery when configured on this device',
          value: prefs.pushEnabled,
          enabled: !prefState.isSaving,
          onChanged: (next) => _updatePreference(pushEnabled: next),
        ),
        _PreferenceTile(
          key: const ValueKey('pref-queue-switch'),
          icon: Icons.confirmation_number_outlined,
          title: 'Queue Updates',
          subtitle: 'Token issuance, calls, skip alerts, and status changes',
          value: prefs.queueEnabled,
          enabled: !prefState.isSaving,
          onChanged: (next) => _updatePreference(queueEnabled: next),
        ),
        _PreferenceTile(
          key: const ValueKey('pref-appointment-switch'),
          icon: Icons.calendar_month_outlined,
          title: 'Appointment Updates',
          subtitle: 'Booking confirmations, reschedules, and cancellations',
          value: prefs.appointmentEnabled,
          enabled: !prefState.isSaving,
          onChanged: (next) => _updatePreference(appointmentEnabled: next),
        ),
      ],
    );
  }
}

class _PreferenceTile extends StatelessWidget {
  final IconData icon;
  final String title;
  final String subtitle;
  final bool value;
  final bool enabled;
  final ValueChanged<bool> onChanged;

  const _PreferenceTile({
    super.key,
    required this.icon,
    required this.title,
    required this.subtitle,
    required this.value,
    required this.enabled,
    required this.onChanged,
  });

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.only(bottom: 12),
      child: Material(
        color: Colors.white,
        clipBehavior: Clip.antiAlias,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(14),
          side: const BorderSide(color: Color(0xFFF1F5F9)),
        ),
        child: SwitchListTile(
        secondary: Container(
          width: 40,
          height: 40,
          decoration: BoxDecoration(
            color: const Color(0xFFF8FAFC),
            borderRadius: BorderRadius.circular(10),
          ),
          child: Icon(icon, color: const Color(0xFF64748B), size: 20),
        ),
        title: Text(
          title,
          style: const TextStyle(
            fontSize: 15,
            fontWeight: FontWeight.w700,
            color: ColorConstants.textHeadline,
          ),
        ),
        subtitle: Text(
          subtitle,
          style: const TextStyle(
            fontSize: 12,
            fontWeight: FontWeight.w500,
            color: ColorConstants.textLight,
          ),
        ),
        value: value,
        activeThumbColor: ColorConstants.primaryBlue,
        onChanged: enabled ? onChanged : null,
      ),
      ),
    );
  }
}
