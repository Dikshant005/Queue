import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../constant/color_constants.dart';
import '../../data/models/queue_models.dart';
import '../active_queues_screen/active_queues_screen.dart';
import '../auth_screens/providers/auth_provider.dart';
import '../home_screen/providers/home_nav_provider.dart';
import '../queue_history_screen/queue_history_screen.dart';
import '../your_turn_screen/your_turn_screen.dart';
import 'providers/queue_provider.dart';
import 'widgets/circular_token_gauge.dart';
import 'widgets/queue_bottom_actions.dart';
import 'widgets/queue_business_card.dart';
import 'widgets/queue_stepper_timeline.dart';
import 'widgets/queue_tracker_header.dart';
import 'widgets/queue_wait_info.dart';

class QueueTrackerScreen extends ConsumerStatefulWidget {
  final String? entryId;

  const QueueTrackerScreen({
    super.key,
    this.entryId,
  });

  @override
  ConsumerState<QueueTrackerScreen> createState() => _QueueTrackerScreenState();
}

class _QueueTrackerScreenState extends ConsumerState<QueueTrackerScreen>
    with WidgetsBindingObserver {
  String? _resolvedEntryId;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _resolvedEntryId = (widget.entryId != null && widget.entryId!.isNotEmpty)
        ? widget.entryId
        : null;

    if (_resolvedEntryId == null) {
      WidgetsBinding.instance.addPostFrameCallback((_) {
        if (!mounted) return;
        ref.read(activeQueuesControllerProvider.notifier).ensureLoaded();
      });
    }
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    final targetId = _resolvedEntryId;
    if (!mounted || targetId == null) return;
    final isForeground = state == AppLifecycleState.resumed;
    ref
        .read(queueEntryDetailProvider(targetId).notifier)
        .setForegroundActive(isForeground);
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final authState = ref.watch(authControllerProvider);
    if (!authState.isAuthenticated) {
      return Scaffold(
        backgroundColor: ColorConstants.scaffoldBackground,
        body: SafeArea(
          child: Column(
            children: [
              const QueueTrackerHeader(),
              const Expanded(
                child: Center(
                  child: Padding(
                    padding: EdgeInsets.symmetric(horizontal: 24),
                    child: Text(
                      'Please log in to track your queue entry.',
                      textAlign: TextAlign.center,
                      style: TextStyle(color: ColorConstants.textBody),
                    ),
                  ),
                ),
              ),
            ],
          ),
        ),
      );
    }

    var effectiveEntryId = widget.entryId;
    if (effectiveEntryId == null || effectiveEntryId.isEmpty) {
      final activeState = ref.watch(activeQueuesControllerProvider);
      if (activeState.isLoading && activeState.items.isEmpty) {
        return Scaffold(
          backgroundColor: ColorConstants.scaffoldBackground,
          body: SafeArea(
            child: Column(
              children: const [
                QueueTrackerHeader(),
                Expanded(child: Center(child: CircularProgressIndicator())),
              ],
            ),
          ),
        );
      }

      if (activeState.items.isEmpty) {
        return _buildNoActiveEntryView(context, activeState.errorMessage);
      }
      effectiveEntryId = activeState.items.first.id;
    }

    _resolvedEntryId = effectiveEntryId;
    final detailState = ref.watch(queueEntryDetailProvider(effectiveEntryId));

    ref.listen<String?>(
      queueEntryDetailProvider(effectiveEntryId).select((s) => s.cancelError),
      (previous, next) {
        if (next != null && next != previous && context.mounted) {
          ScaffoldMessenger.of(context).showSnackBar(
            SnackBar(
              content: Text(next),
              behavior: SnackBarBehavior.floating,
            ),
          );
        }
      },
    );

    if (detailState.isLoading && detailState.entry == null) {
      return Scaffold(
        backgroundColor: ColorConstants.scaffoldBackground,
        body: SafeArea(
          child: Column(
            children: [
              QueueTrackerHeader(entryId: effectiveEntryId),
              const Expanded(
                child: Center(child: CircularProgressIndicator()),
              ),
            ],
          ),
        ),
      );
    }

    if (detailState.errorMessage != null && detailState.entry == null) {
      return Scaffold(
        backgroundColor: ColorConstants.scaffoldBackground,
        body: SafeArea(
          child: Column(
            children: [
              QueueTrackerHeader(entryId: effectiveEntryId),
              Expanded(
                child: Center(
                  child: Padding(
                    padding: const EdgeInsets.symmetric(horizontal: 24),
                    child: Column(
                      mainAxisSize: MainAxisSize.min,
                      children: [
                        Text(
                          detailState.errorMessage!,
                          textAlign: TextAlign.center,
                          style: const TextStyle(color: ColorConstants.textBody),
                        ),
                        const SizedBox(height: 12),
                        ElevatedButton(
                          onPressed: () => ref
                              .read(
                                queueEntryDetailProvider(effectiveEntryId!)
                                    .notifier,
                              )
                              .refresh(),
                          child: const Text('Retry'),
                        ),
                      ],
                    ),
                  ),
                ),
              ),
            ],
          ),
        ),
      );
    }

    final entry = detailState.entry;
    if (entry == null) {
      return const Scaffold(
        backgroundColor: ColorConstants.scaffoldBackground,
        body: SafeArea(child: Center(child: CircularProgressIndicator())),
      );
    }

    final isTurnReady = (entry.status == QueueEntryStatus.called ||
            entry.status == QueueEntryStatus.readyForService) &&
        entry.hasIssuedToken;

    return Scaffold(
      backgroundColor: ColorConstants.scaffoldBackground,
      body: SafeArea(
        child: LayoutBuilder(
          builder: (context, constraints) {
            return RefreshIndicator(
              onRefresh: () => ref
                  .read(queueEntryDetailProvider(entry.id).notifier)
                  .refresh(),
              child: SingleChildScrollView(
                physics: const AlwaysScrollableScrollPhysics(),
                child: ConstrainedBox(
                  constraints: BoxConstraints(
                    minHeight: constraints.maxHeight,
                  ),
                  child: IntrinsicHeight(
                    child: Column(
                      children: [
                        QueueTrackerHeader(
                          entryId: entry.id,
                          isRefreshing: detailState.isRefreshing,
                          onOpenAllActive: () {
                            Navigator.of(context).push(
                              MaterialPageRoute(
                                builder: (_) => const ActiveQueuesScreen(),
                              ),
                            );
                          },
                        ),
                        if (detailState.refreshWarning != null)
                          Padding(
                            padding: const EdgeInsets.symmetric(
                              horizontal: 20,
                              vertical: 4,
                            ),
                            child: Container(
                              width: double.infinity,
                              padding: const EdgeInsets.symmetric(
                                horizontal: 12,
                                vertical: 8,
                              ),
                              decoration: BoxDecoration(
                                color: const Color(0xFFFFF7ED),
                                borderRadius: BorderRadius.circular(10),
                                border: Border.all(
                                  color: const Color(0xFFFED7AA),
                                ),
                              ),
                              child: Text(
                                detailState.refreshWarning!,
                                textAlign: TextAlign.center,
                                style: const TextStyle(
                                  fontSize: 12,
                                  color: Color(0xFFC2410C),
                                ),
                              ),
                            ),
                          ),
                        const SizedBox(height: 12),
                        CircularTokenGauge(entry: entry),
                        const SizedBox(height: 16),
                        QueueWaitInfo(entry: entry),
                        const SizedBox(height: 24),
                        QueueStepperTimeline(entry: entry),
                        const SizedBox(height: 24),
                        QueueBusinessCard(entry: entry),
                        const SizedBox(height: 16),
                        if (isTurnReady)
                          Padding(
                            padding: const EdgeInsets.symmetric(horizontal: 20),
                            child: SizedBox(
                              width: double.infinity,
                              height: 50,
                              child: ElevatedButton(
                                onPressed: () {
                                  Navigator.of(context).push(
                                    MaterialPageRoute(
                                      builder: (_) => YourTurnScreen(
                                        tokenNumber: entry.token!.tokenDisplay,
                                        businessName:
                                            entry.branch.business.name,
                                      ),
                                    ),
                                  );
                                },
                                style: ElevatedButton.styleFrom(
                                  backgroundColor: const Color(0xFF0B132B),
                                  foregroundColor: Colors.white,
                                  elevation: 0,
                                  shape: RoundedRectangleBorder(
                                    borderRadius: BorderRadius.circular(25),
                                  ),
                                ),
                                child: const Text(
                                  'View Turn Pass',
                                  style: TextStyle(
                                    fontSize: 15,
                                    fontWeight: FontWeight.w700,
                                  ),
                                ),
                              ),
                            ),
                          ),
                        const Spacer(),
                        const SizedBox(height: 14),
                        QueueBottomActions(
                          entry: entry,
                          isCancelling: detailState.isCancelling,
                        ),
                        const SizedBox(height: 16),
                      ],
                    ),
                  ),
                ),
              ),
            );
          },
        ),
      ),
    );
  }

  Widget _buildNoActiveEntryView(BuildContext context, String? error) {
    return Scaffold(
      backgroundColor: ColorConstants.scaffoldBackground,
      body: SafeArea(
        child: Column(
          children: [
            const QueueTrackerHeader(),
            Expanded(
              child: Center(
                child: Padding(
                  padding: const EdgeInsets.symmetric(horizontal: 24),
                  child: Column(
                    mainAxisSize: MainAxisSize.min,
                    children: [
                      const Icon(
                        Icons.confirmation_number_outlined,
                        size: 52,
                        color: ColorConstants.primaryBlue,
                      ),
                      const SizedBox(height: 14),
                      Text(
                        error ?? 'No active queue entry found.',
                        textAlign: TextAlign.center,
                        style: const TextStyle(
                          fontSize: 16,
                          fontWeight: FontWeight.w700,
                          color: ColorConstants.textHeadline,
                        ),
                      ),
                      const SizedBox(height: 20),
                      SizedBox(
                        width: double.infinity,
                        height: 48,
                        child: ElevatedButton(
                          onPressed: () {
                            ref
                                .read(homeNavProvider.notifier)
                                .selectTab(HomeNavTab.explore);
                            Navigator.of(context)
                                .popUntil((route) => route.isFirst);
                          },
                          style: ElevatedButton.styleFrom(
                            backgroundColor: const Color(0xFF0B132B),
                            foregroundColor: Colors.white,
                            shape: RoundedRectangleBorder(
                              borderRadius: BorderRadius.circular(24),
                            ),
                          ),
                          child: const Text('Explore Businesses'),
                        ),
                      ),
                      const SizedBox(height: 8),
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
              ),
            ),
          ],
        ),
      ),
    );
  }
}
