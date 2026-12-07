import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../constant/color_constants.dart';
import '../../data/models/queue_models.dart';
import '../auth_screens/providers/auth_provider.dart';
import '../home_screen/providers/home_nav_provider.dart';
import '../queue_history_screen/queue_history_screen.dart';
import '../queue_tracker_screen/providers/queue_provider.dart';
import '../queue_tracker_screen/queue_tracker_screen.dart';

class ActiveQueuesScreen extends ConsumerStatefulWidget {
  const ActiveQueuesScreen({super.key});

  @override
  ConsumerState<ActiveQueuesScreen> createState() =>
      _ActiveQueuesScreenState();
}

class _ActiveQueuesScreenState extends ConsumerState<ActiveQueuesScreen> {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      ref
          .read(activeQueuesControllerProvider.notifier)
          .loadActiveQueues(forceRefresh: true);
    });
  }

  @override
  Widget build(BuildContext context) {
    final authState = ref.watch(authControllerProvider);
    final activeState = ref.watch(activeQueuesControllerProvider);

    ref.listen<AuthState>(authControllerProvider, (previous, next) {
      if (previous?.isAuthenticated != true && next.isAuthenticated) {
        ref
            .read(activeQueuesControllerProvider.notifier)
            .loadActiveQueues(forceRefresh: true);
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
          'Active Queues',
          style: TextStyle(
            fontSize: 19,
            fontWeight: FontWeight.w800,
            color: ColorConstants.textHeadline,
          ),
        ),
        actions: [
          IconButton(
            tooltip: 'Queue History',
            onPressed: () {
              Navigator.of(context).push(
                MaterialPageRoute(builder: (_) => const QueueHistoryScreen()),
              );
            },
            icon: const Icon(
              Icons.history_rounded,
              color: ColorConstants.textHeadline,
            ),
          ),
          IconButton(
            tooltip: 'Refresh',
            onPressed: () => ref
                .read(activeQueuesControllerProvider.notifier)
                .loadActiveQueues(forceRefresh: true),
            icon: const Icon(
              Icons.refresh_rounded,
              color: ColorConstants.textHeadline,
            ),
          ),
        ],
      ),
      body: SafeArea(
        child: !authState.isAuthenticated
            ? const Center(
                child: Padding(
                  padding: EdgeInsets.symmetric(horizontal: 24),
                  child: Text(
                    'Please log in to view your active queue entries.',
                    textAlign: TextAlign.center,
                    style: TextStyle(
                      fontSize: 14,
                      color: ColorConstants.textBody,
                    ),
                  ),
                ),
              )
            : _buildBody(context, activeState),
      ),
    );
  }

  Widget _buildBody(BuildContext context, ActiveQueuesState activeState) {
    if (activeState.isLoading && activeState.items.isEmpty) {
      return const Center(child: CircularProgressIndicator());
    }

    if (activeState.errorMessage != null && activeState.items.isEmpty) {
      return Center(
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 24),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Text(
                activeState.errorMessage!,
                textAlign: TextAlign.center,
                style: const TextStyle(color: ColorConstants.textBody),
              ),
              const SizedBox(height: 12),
              ElevatedButton(
                onPressed: () => ref
                    .read(activeQueuesControllerProvider.notifier)
                    .loadActiveQueues(forceRefresh: true),
                child: const Text('Retry'),
              ),
            ],
          ),
        ),
      );
    }

    if (activeState.items.isEmpty) {
      return Center(
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 28),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Container(
                width: 72,
                height: 72,
                decoration: const BoxDecoration(
                  color: Color(0xFFEFF6FF),
                  shape: BoxShape.circle,
                ),
                child: const Icon(
                  Icons.confirmation_number_outlined,
                  size: 34,
                  color: ColorConstants.primaryBlue,
                ),
              ),
              const SizedBox(height: 16),
              const Text(
                'No Active Queue Entries',
                style: TextStyle(
                  fontSize: 18,
                  fontWeight: FontWeight.w800,
                  color: ColorConstants.textHeadline,
                ),
              ),
              const SizedBox(height: 8),
              const Text(
                'Explore nearby businesses to join a live queue.',
                textAlign: TextAlign.center,
                style: TextStyle(
                  fontSize: 14,
                  color: ColorConstants.textBody,
                ),
              ),
              const SizedBox(height: 22),
              SizedBox(
                width: double.infinity,
                height: 48,
                child: ElevatedButton(
                  onPressed: () {
                    ref
                        .read(homeNavProvider.notifier)
                        .selectTab(HomeNavTab.explore);
                    Navigator.of(context).popUntil((route) => route.isFirst);
                  },
                  style: ElevatedButton.styleFrom(
                    backgroundColor: const Color(0xFF0B132B),
                    foregroundColor: Colors.white,
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(24),
                    ),
                  ),
                  child: const Text(
                    'Explore Businesses',
                    style: TextStyle(fontWeight: FontWeight.w700),
                  ),
                ),
              ),
              const SizedBox(height: 10),
              TextButton(
                onPressed: () {
                  Navigator.of(context).push(
                    MaterialPageRoute(
                      builder: (_) => const QueueHistoryScreen(),
                    ),
                  );
                },
                child: const Text('View Queue History'),
              ),
            ],
          ),
        ),
      );
    }

    return RefreshIndicator(
      onRefresh: () => ref
          .read(activeQueuesControllerProvider.notifier)
          .loadActiveQueues(forceRefresh: true),
      child: ListView.builder(
        physics: const AlwaysScrollableScrollPhysics(),
        padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 10),
        itemCount: activeState.items.length,
        itemBuilder: (context, index) {
          final entry = activeState.items[index];
          return _ActiveQueueEntryCard(
            entry: entry,
            onTap: () async {
              await Navigator.of(context).push(
                MaterialPageRoute(
                  builder: (_) => QueueTrackerScreen(entryId: entry.id),
                ),
              );
              if (mounted) {
                ref
                    .read(activeQueuesControllerProvider.notifier)
                    .loadActiveQueues(forceRefresh: true);
              }
            },
          );
        },
      ),
    );
  }
}

class _ActiveQueueEntryCard extends StatelessWidget {
  final CustomerQueueEntryDto entry;
  final VoidCallback onTap;

  const _ActiveQueueEntryCard({
    required this.entry,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    final hasToken = entry.hasIssuedToken;
    final servicesLabel = entry.services.map((s) => s.name).join(' • ');

    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(16),
      child: Container(
        margin: const EdgeInsets.only(bottom: 14),
        padding: const EdgeInsets.all(16),
        decoration: BoxDecoration(
          color: Colors.white,
          borderRadius: BorderRadius.circular(16),
          border: Border.all(color: const Color(0xFFE2E8F0)),
          boxShadow: const [
            BoxShadow(
              color: Color(0x060F172A),
              blurRadius: 8,
              offset: Offset(0, 2),
            ),
          ],
        ),
        child: Row(
          children: [
            Container(
              width: 58,
              height: 58,
              decoration: BoxDecoration(
                color: hasToken
                    ? const Color(0xFF0B132B)
                    : const Color(0xFFFFF7ED),
                borderRadius: BorderRadius.circular(14),
              ),
              child: Center(
                child: hasToken
                    ? Text(
                        entry.token!.tokenDisplay,
                        textAlign: TextAlign.center,
                        style: const TextStyle(
                          fontSize: 15,
                          fontWeight: FontWeight.w900,
                          color: Colors.white,
                        ),
                      )
                    : const Icon(
                        Icons.hourglass_top_rounded,
                        color: Color(0xFFC2410C),
                        size: 24,
                      ),
              ),
            ),
            const SizedBox(width: 14),
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      _StatusChip(status: entry.status),
                      const SizedBox(width: 8),
                      Expanded(
                        child: Text(
                          entry.lane.displayName,
                          overflow: TextOverflow.ellipsis,
                          style: const TextStyle(
                            fontSize: 11,
                            fontWeight: FontWeight.w600,
                            color: ColorConstants.textLight,
                          ),
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 6),
                  Text(
                    entry.branch.business.name,
                    style: const TextStyle(
                      fontSize: 15,
                      fontWeight: FontWeight.w700,
                      color: ColorConstants.textHeadline,
                    ),
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                  ),
                  const SizedBox(height: 2),
                  Text(
                    entry.branch.name,
                    style: const TextStyle(
                      fontSize: 12,
                      fontWeight: FontWeight.w500,
                      color: ColorConstants.textBody,
                    ),
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                  ),
                  if (servicesLabel.isNotEmpty) ...[
                    const SizedBox(height: 4),
                    Text(
                      servicesLabel,
                      style: const TextStyle(
                        fontSize: 12,
                        color: Color(0xFF64748B),
                      ),
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                    ),
                  ],
                ],
              ),
            ),
            const Icon(
              Icons.chevron_right_rounded,
              color: ColorConstants.textLight,
            ),
          ],
        ),
      ),
    );
  }
}

class _StatusChip extends StatelessWidget {
  final QueueEntryStatus status;

  const _StatusChip({required this.status});

  @override
  Widget build(BuildContext context) {
    final (bg, fg) = switch (status) {
      QueueEntryStatus.pendingApproval => (
          const Color(0xFFFFF7ED),
          const Color(0xFFC2410C),
        ),
      QueueEntryStatus.called || QueueEntryStatus.readyForService => (
          const Color(0xFFDCFCE7),
          const Color(0xFF15803D),
        ),
      QueueEntryStatus.inService => (
          const Color(0xFFDBEAFE),
          const Color(0xFF1D4ED8),
        ),
      _ => (
          const Color(0xFFEFF6FF),
          ColorConstants.primaryBlue,
        ),
    };

    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
      decoration: BoxDecoration(
        color: bg,
        borderRadius: BorderRadius.circular(8),
      ),
      child: Text(
        status.displayLabel,
        style: TextStyle(
          fontSize: 11,
          fontWeight: FontWeight.w700,
          color: fg,
        ),
      ),
    );
  }
}
