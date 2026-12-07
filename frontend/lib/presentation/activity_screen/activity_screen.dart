import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../constant/color_constants.dart';
import '../auth_screens/providers/auth_provider.dart';
import '../book_appointment_screen/providers/appointment_provider.dart';
import '../home_screen/providers/home_nav_provider.dart';
import 'providers/activity_provider.dart';
import 'widgets/activity_header.dart';
import 'widgets/activity_tabs_bar.dart';
import 'widgets/appointment_card.dart';
import 'widgets/no_appointments_empty_view.dart';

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
  @override
  void initState() {
    super.initState();
    if (widget.autoLoad) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (!mounted) return;
        if (ref.read(authControllerProvider).isAuthenticated) {
          ref.read(myAppointmentsControllerProvider.notifier).ensureLoaded();
          ref
              .read(appointmentHistoryControllerProvider.notifier)
              .ensureLoaded();
        }
      });
    }
  }

  @override
  Widget build(BuildContext context) {
    final authState = ref.watch(authControllerProvider);
    final currentTab = ref.watch(activityTabProvider);
    final upcomingState = ref.watch(myAppointmentsControllerProvider);
    final historyState = ref.watch(appointmentHistoryControllerProvider);
    final activeState = currentTab.isUpcoming ? upcomingState : historyState;

    ref.listen<AuthState>(authControllerProvider, (previous, next) {
      if (previous?.isAuthenticated != true &&
          next.isAuthenticated &&
          (widget.autoLoad || ref.read(homeNavProvider).isActivity)) {
        ref.read(myAppointmentsControllerProvider.notifier).ensureLoaded();
        ref.read(appointmentHistoryControllerProvider.notifier).ensureLoaded();
      }
    });

    ref.listen<ActivityTab>(activityTabProvider, (previous, next) {
      if (!ref.read(authControllerProvider).isAuthenticated) return;
      if (next.isUpcoming) {
        ref.read(myAppointmentsControllerProvider.notifier).ensureLoaded();
      } else {
        ref.read(appointmentHistoryControllerProvider.notifier).ensureLoaded();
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
            const SizedBox(height: 16),
            Expanded(
              child: !authState.isAuthenticated
                  ? const Center(
                      child: Padding(
                        padding: EdgeInsets.symmetric(horizontal: 24),
                        child: Text(
                          'Log in to view and manage your appointments.',
                          textAlign: TextAlign.center,
                          style: TextStyle(color: ColorConstants.textBody),
                        ),
                      ),
                    )
                  : _buildTabBody(currentTab, activeState),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildTabBody(
    ActivityTab tab,
    AppointmentListState listState,
  ) {
    if (listState.isLoading && listState.items.isEmpty) {
      return const Center(child: CircularProgressIndicator());
    }

    if (listState.errorMessage != null && listState.items.isEmpty) {
      return Center(
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 24),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Text(
                listState.errorMessage!,
                textAlign: TextAlign.center,
                style: const TextStyle(color: ColorConstants.textBody),
              ),
              const SizedBox(height: 12),
              ElevatedButton(
                onPressed: () {
                  if (tab.isUpcoming) {
                    ref
                        .read(myAppointmentsControllerProvider.notifier)
                        .load(forceRefresh: true);
                  } else {
                    ref
                        .read(appointmentHistoryControllerProvider.notifier)
                        .load(forceRefresh: true);
                  }
                },
                child: const Text('Retry'),
              ),
            ],
          ),
        ),
      );
    }

    if (listState.items.isEmpty) {
      return const NoAppointmentsEmptyView();
    }

    return RefreshIndicator(
      onRefresh: () {
        if (tab.isUpcoming) {
          return ref
              .read(myAppointmentsControllerProvider.notifier)
              .load(forceRefresh: true);
        }
        return ref
            .read(appointmentHistoryControllerProvider.notifier)
            .load(forceRefresh: true);
      },
      child: ListView.builder(
        physics: const AlwaysScrollableScrollPhysics(),
        padding: const EdgeInsets.symmetric(horizontal: 20),
        itemCount: listState.items.length + (listState.hasNext ? 1 : 0),
        itemBuilder: (context, index) {
          if (index == listState.items.length) {
            return Padding(
              padding: const EdgeInsets.symmetric(vertical: 12),
              child: Center(
                child: listState.isLoadingMore
                    ? const CircularProgressIndicator()
                    : OutlinedButton(
                        onPressed: () {
                          if (tab.isUpcoming) {
                            ref
                                .read(myAppointmentsControllerProvider.notifier)
                                .loadMore();
                          } else {
                            ref
                                .read(appointmentHistoryControllerProvider
                                    .notifier)
                                .loadMore();
                          }
                        },
                        child: const Text('Load More'),
                      ),
              ),
            );
          }
          return AppointmentCard(appointment: listState.items[index]);
        },
      ),
    );
  }
}
