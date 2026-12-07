import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../constant/color_constants.dart';
import '../../constant/text_constants.dart';
import '../activity_screen/providers/activity_provider.dart';
import '../activity_screen/widgets/appointment_card.dart';
import '../activity_screen/widgets/no_appointments_empty_view.dart';
import '../auth_screens/providers/auth_provider.dart';
import '../book_appointment_screen/providers/appointment_provider.dart';

class MyAppointmentsScreen extends ConsumerStatefulWidget {
  const MyAppointmentsScreen({super.key});

  @override
  ConsumerState<MyAppointmentsScreen> createState() =>
      _MyAppointmentsScreenState();
}

class _MyAppointmentsScreenState extends ConsumerState<MyAppointmentsScreen> {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      if (ref.read(authControllerProvider).isAuthenticated) {
        ref.read(myAppointmentsControllerProvider.notifier).ensureLoaded();
        ref.read(appointmentHistoryControllerProvider.notifier).ensureLoaded();
      }
    });
  }

  @override
  Widget build(BuildContext context) {
    final authState = ref.watch(authControllerProvider);
    final currentTab = ref.watch(myAppointmentsTabProvider);
    final upcomingState = ref.watch(myAppointmentsControllerProvider);
    final historyState = ref.watch(appointmentHistoryControllerProvider);
    final activeState = currentTab.isUpcoming ? upcomingState : historyState;

    ref.listen<AuthState>(authControllerProvider, (previous, next) {
      if (previous?.isAuthenticated != true && next.isAuthenticated) {
        ref.read(myAppointmentsControllerProvider.notifier).ensureLoaded();
        ref.read(appointmentHistoryControllerProvider.notifier).ensureLoaded();
      }
    });

    ref.listen<MyAppointmentsTab>(myAppointmentsTabProvider, (previous, next) {
      if (!ref.read(authControllerProvider).isAuthenticated) return;
      if (next.isUpcoming) {
        ref.read(myAppointmentsControllerProvider.notifier).ensureLoaded();
      } else {
        ref.read(appointmentHistoryControllerProvider.notifier).ensureLoaded();
      }
    });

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
          TextConstants.myAppointments,
          style: TextStyle(
            fontSize: 19,
            fontWeight: FontWeight.w800,
            color: ColorConstants.textHeadline,
          ),
        ),
      ),
      body: SafeArea(
        child: Column(
          crossAxisAlignment: CrossAxisAlignment.start,
          children: [
            _buildTabsBar(currentTab),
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

  Widget _buildTabsBar(MyAppointmentsTab currentTab) {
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
              label: TextConstants.tabUpcoming,
              tab: MyAppointmentsTab.upcoming,
              isSelected: currentTab.isUpcoming,
            ),
            const SizedBox(width: 32),
            _buildTab(
              label: TextConstants.tabPast,
              tab: MyAppointmentsTab.past,
              isSelected: currentTab.isPast,
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildTab({
    required String label,
    required MyAppointmentsTab tab,
    required bool isSelected,
  }) {
    return InkWell(
      onTap: () {
        ref.read(myAppointmentsTabProvider.notifier).selectTab(tab);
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
            width: 80,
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

  Widget _buildTabBody(
    MyAppointmentsTab tab,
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
