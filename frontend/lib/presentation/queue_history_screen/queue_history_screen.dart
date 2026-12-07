import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../constant/color_constants.dart';
import '../../data/models/queue_models.dart';
import '../auth_screens/providers/auth_provider.dart';
import '../queue_tracker_screen/providers/queue_provider.dart';
import '../queue_tracker_screen/queue_tracker_screen.dart';

class QueueHistoryScreen extends ConsumerStatefulWidget {
  const QueueHistoryScreen({super.key});

  @override
  ConsumerState<QueueHistoryScreen> createState() => _QueueHistoryScreenState();
}

class _QueueHistoryScreenState extends ConsumerState<QueueHistoryScreen> {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      ref.read(queueHistoryControllerProvider.notifier).ensureLoaded();
    });
  }

  @override
  Widget build(BuildContext context) {
    final authState = ref.watch(authControllerProvider);
    final historyState = ref.watch(queueHistoryControllerProvider);

    ref.listen<AuthState>(authControllerProvider, (previous, next) {
      if (previous?.isAuthenticated != true && next.isAuthenticated) {
        ref
            .read(queueHistoryControllerProvider.notifier)
            .loadHistory(forceRefresh: true);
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
          'Queue History',
          style: TextStyle(
            fontSize: 19,
            fontWeight: FontWeight.w800,
            color: ColorConstants.textHeadline,
          ),
        ),
      ),
      body: SafeArea(
        child: !authState.isAuthenticated
            ? const Center(
                child: Text(
                  'Please log in to view your queue history.',
                  style: TextStyle(
                    fontSize: 14,
                    color: ColorConstants.textBody,
                  ),
                ),
              )
            : _buildBody(context, historyState),
      ),
    );
  }

  Widget _buildBody(BuildContext context, QueueHistoryState historyState) {
    if (historyState.isLoading && historyState.items.isEmpty) {
      return const Center(child: CircularProgressIndicator());
    }

    if (historyState.errorMessage != null && historyState.items.isEmpty) {
      return Center(
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 24),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Text(
                historyState.errorMessage!,
                textAlign: TextAlign.center,
                style: const TextStyle(color: ColorConstants.textBody),
              ),
              const SizedBox(height: 12),
              ElevatedButton(
                onPressed: () => ref
                    .read(queueHistoryControllerProvider.notifier)
                    .loadHistory(forceRefresh: true),
                child: const Text('Retry'),
              ),
            ],
          ),
        ),
      );
    }

    if (historyState.items.isEmpty) {
      return const Center(
        child: Padding(
          padding: EdgeInsets.symmetric(horizontal: 24),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Icon(
                Icons.history_rounded,
                size: 48,
                color: ColorConstants.textLight,
              ),
              SizedBox(height: 12),
              Text(
                'No Queue History Yet',
                style: TextStyle(
                  fontSize: 17,
                  fontWeight: FontWeight.w700,
                  color: ColorConstants.textHeadline,
                ),
              ),
              SizedBox(height: 6),
              Text(
                'Completed, cancelled, declined, and no-show queue entries appear here.',
                textAlign: TextAlign.center,
                style: TextStyle(
                  fontSize: 13,
                  color: ColorConstants.textBody,
                ),
              ),
            ],
          ),
        ),
      );
    }

    return RefreshIndicator(
      onRefresh: () => ref
          .read(queueHistoryControllerProvider.notifier)
          .loadHistory(forceRefresh: true),
      child: ListView.builder(
        physics: const AlwaysScrollableScrollPhysics(),
        padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 10),
        itemCount:
            historyState.items.length + (historyState.hasNext ? 1 : 0),
        itemBuilder: (context, index) {
          if (index == historyState.items.length) {
            return Padding(
              padding: const EdgeInsets.symmetric(vertical: 12),
              child: Center(
                child: historyState.isLoadingMore
                    ? const CircularProgressIndicator()
                    : OutlinedButton(
                        onPressed: () => ref
                            .read(queueHistoryControllerProvider.notifier)
                            .loadMore(),
                        child: const Text('Load More'),
                      ),
              ),
            );
          }

          final entry = historyState.items[index];
          return _HistoryEntryCard(
            entry: entry,
            onTap: () {
              Navigator.of(context).push(
                MaterialPageRoute(
                  builder: (_) => QueueTrackerScreen(entryId: entry.id),
                ),
              );
            },
          );
        },
      ),
    );
  }
}

class _HistoryEntryCard extends StatelessWidget {
  final CustomerQueueEntryDto entry;
  final VoidCallback onTap;

  const _HistoryEntryCard({
    required this.entry,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    final timestamp = entry.completedAt ??
        entry.cancelledAt ??
        entry.noShowAt ??
        entry.declinedAt ??
        entry.updatedAt ??
        entry.createdAt;
    final servicesLabel = entry.services.map((s) => s.name).join(' • ');

    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(14),
      child: Container(
        margin: const EdgeInsets.only(bottom: 12),
        padding: const EdgeInsets.all(14),
        decoration: BoxDecoration(
          color: Colors.white,
          borderRadius: BorderRadius.circular(14),
          border: Border.all(color: const Color(0xFFE2E8F0)),
        ),
        child: Row(
          children: [
            Expanded(
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: [
                  Row(
                    children: [
                      _TerminalStatusPill(status: entry.status),
                      if (entry.hasIssuedToken) ...[
                        const SizedBox(width: 8),
                        Text(
                          'Token ${entry.token!.tokenDisplay}',
                          style: const TextStyle(
                            fontSize: 12,
                            fontWeight: FontWeight.w700,
                            color: ColorConstants.textHeadline,
                          ),
                        ),
                      ],
                    ],
                  ),
                  const SizedBox(height: 8),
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
                    '${entry.branch.name} • ${entry.lane.displayName}',
                    style: const TextStyle(
                      fontSize: 12,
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
                  if (timestamp != null) ...[
                    const SizedBox(height: 6),
                    Text(
                      _formatDateTime(timestamp),
                      style: const TextStyle(
                        fontSize: 11,
                        color: ColorConstants.textLight,
                      ),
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

  String _formatDateTime(DateTime dt) {
    final m = dt.month.toString().padLeft(2, '0');
    final d = dt.day.toString().padLeft(2, '0');
    final hh = dt.hour.toString().padLeft(2, '0');
    final mm = dt.minute.toString().padLeft(2, '0');
    return '${dt.year}-$m-$d $hh:$mm';
  }
}

class _TerminalStatusPill extends StatelessWidget {
  final QueueEntryStatus status;

  const _TerminalStatusPill({required this.status});

  @override
  Widget build(BuildContext context) {
    final (bg, fg) = switch (status) {
      QueueEntryStatus.completed => (
          const Color(0xFFDCFCE7),
          const Color(0xFF15803D),
        ),
      QueueEntryStatus.cancelled => (
          const Color(0xFFF1F5F9),
          const Color(0xFF475569),
        ),
      QueueEntryStatus.declined || QueueEntryStatus.noShow => (
          const Color(0xFFFEE2E2),
          const Color(0xFFB91C1C),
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
