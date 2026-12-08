import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../constant/color_constants.dart';
import '../../core/utils/branch_time.dart';
import '../../data/models/support_models.dart';
import '../auth_screens/providers/auth_provider.dart';
import '../create_support_ticket_screen/create_support_ticket_screen.dart';
import '../help_support_screen/providers/support_provider.dart';
import '../ticket_details_screen/ticket_details_screen.dart';

class SupportTicketsScreen extends ConsumerStatefulWidget {
  const SupportTicketsScreen({super.key});

  @override
  ConsumerState<SupportTicketsScreen> createState() =>
      _SupportTicketsScreenState();
}

class _SupportTicketsScreenState extends ConsumerState<SupportTicketsScreen> {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      if (ref.read(authControllerProvider).isAuthenticated) {
        ref.read(supportTicketsControllerProvider.notifier).ensureLoaded();
      }
    });
  }

  @override
  Widget build(BuildContext context) {
    final authState = ref.watch(authControllerProvider);
    final ticketsState = ref.watch(supportTicketsControllerProvider);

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
          'My Support Tickets',
          style: TextStyle(
            fontSize: 19,
            fontWeight: FontWeight.w800,
            color: ColorConstants.textHeadline,
          ),
        ),
        actions: [
          if (authState.isAuthenticated)
            IconButton(
              tooltip: 'New Ticket',
              onPressed: () {
                Navigator.of(context).push(
                  MaterialPageRoute(
                    builder: (_) => const CreateSupportTicketScreen(),
                  ),
                );
              },
              icon: const Icon(
                Icons.add_circle_outline_rounded,
                color: ColorConstants.primaryBlue,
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
                    'Please log in to view your support tickets.',
                    textAlign: TextAlign.center,
                    style: TextStyle(color: ColorConstants.textBody),
                  ),
                ),
              )
            : Column(
                children: [
                  _buildStatusFilterBar(ticketsState.statusFilter),
                  const SizedBox(height: 10),
                  Expanded(child: _buildBody(ticketsState)),
                ],
              ),
      ),
    );
  }

  Widget _buildStatusFilterBar(SupportTicketStatus? selected) {
    return SizedBox(
      height: 40,
      child: ListView(
        scrollDirection: Axis.horizontal,
        padding: const EdgeInsets.symmetric(horizontal: 20),
        children: [
          _StatusChip(
            label: 'All',
            isSelected: selected == null,
            onTap: () => ref
                .read(supportTicketsControllerProvider.notifier)
                .selectStatusFilter(null),
          ),
          for (final status in SupportTicketStatus.values) ...[
            const SizedBox(width: 8),
            _StatusChip(
              key: ValueKey('ticket-filter-${status.apiValue}'),
              label: status.displayLabel,
              isSelected: selected == status,
              onTap: () => ref
                  .read(supportTicketsControllerProvider.notifier)
                  .selectStatusFilter(selected == status ? null : status),
            ),
          ],
        ],
      ),
    );
  }

  Widget _buildBody(SupportTicketsState state) {
    if (state.isLoading && state.items.isEmpty) {
      return const Center(child: CircularProgressIndicator());
    }

    if (state.errorMessage != null && state.items.isEmpty) {
      return Center(
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 24),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Text(
                state.errorMessage!,
                textAlign: TextAlign.center,
                style: const TextStyle(color: ColorConstants.textBody),
              ),
              const SizedBox(height: 12),
              ElevatedButton(
                onPressed: () => ref
                    .read(supportTicketsControllerProvider.notifier)
                    .load(forceRefresh: true),
                child: const Text('Retry'),
              ),
            ],
          ),
        ),
      );
    }

    if (state.items.isEmpty) {
      return Center(
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 28),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              const Text(
                'No support tickets found.',
                style: TextStyle(
                  fontSize: 15,
                  fontWeight: FontWeight.w700,
                  color: ColorConstants.textHeadline,
                ),
              ),
              const SizedBox(height: 12),
              ElevatedButton(
                onPressed: () {
                  Navigator.of(context).push(
                    MaterialPageRoute(
                      builder: (_) => const CreateSupportTicketScreen(),
                    ),
                  );
                },
                style: ElevatedButton.styleFrom(
                  backgroundColor: ColorConstants.primaryDark,
                  foregroundColor: Colors.white,
                ),
                child: const Text('Create Support Ticket'),
              ),
            ],
          ),
        ),
      );
    }

    return RefreshIndicator(
      onRefresh: () => ref
          .read(supportTicketsControllerProvider.notifier)
          .load(forceRefresh: true),
      child: ListView.builder(
        physics: const AlwaysScrollableScrollPhysics(),
        padding: const EdgeInsets.symmetric(horizontal: 20, vertical: 6),
        itemCount: state.items.length + (state.hasNext ? 1 : 0),
        itemBuilder: (context, index) {
          if (index == state.items.length) {
            return Padding(
              padding: const EdgeInsets.symmetric(vertical: 12),
              child: Center(
                child: state.isLoadingMore
                    ? const CircularProgressIndicator()
                    : OutlinedButton(
                        onPressed: () => ref
                            .read(supportTicketsControllerProvider.notifier)
                            .loadMore(),
                        child: const Text('Load More'),
                      ),
              ),
            );
          }

          final ticket = state.items[index];
          return _SupportTicketCard(
            ticket: ticket,
            onTap: () {
              Navigator.of(context).push(
                MaterialPageRoute(
                  builder: (_) => TicketDetailsScreen(ticketId: ticket.id),
                ),
              );
            },
          );
        },
      ),
    );
  }
}

class _StatusChip extends StatelessWidget {
  final String label;
  final bool isSelected;
  final VoidCallback onTap;

  const _StatusChip({
    super.key,
    required this.label,
    required this.isSelected,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    return GestureDetector(
      onTap: onTap,
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 8),
        decoration: BoxDecoration(
          color: isSelected
              ? ColorConstants.primaryBlue
              : const Color(0xFFF1F5F9),
          borderRadius: BorderRadius.circular(20),
        ),
        child: Center(
          child: Text(
            label,
            style: TextStyle(
              fontSize: 12,
              fontWeight: FontWeight.w700,
              color: isSelected ? Colors.white : ColorConstants.textHeadline,
            ),
          ),
        ),
      ),
    );
  }
}

class _SupportTicketCard extends StatelessWidget {
  final SupportTicketSummaryDto ticket;
  final VoidCallback onTap;

  const _SupportTicketCard({
    required this.ticket,
    required this.onTap,
  });

  @override
  Widget build(BuildContext context) {
    final (bg, fg) = switch (ticket.status) {
      SupportTicketStatus.open => (
          const Color(0xFFEFF6FF),
          ColorConstants.primaryBlue,
        ),
      SupportTicketStatus.inProgress => (
          const Color(0xFFFEF3C7),
          const Color(0xFFB45309),
        ),
      SupportTicketStatus.waitingForCustomer => (
          const Color(0xFFDCFCE7),
          const Color(0xFF15803D),
        ),
      SupportTicketStatus.resolved || SupportTicketStatus.closed => (
          const Color(0xFFF1F5F9),
          const Color(0xFF475569),
        ),
    };

    return Container(
      margin: const EdgeInsets.only(bottom: 12),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: const Color(0xFFF1F5F9)),
      ),
      child: InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(16),
        child: Padding(
          padding: const EdgeInsets.all(16),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              Row(
                children: [
                  Container(
                    padding:
                        const EdgeInsets.symmetric(horizontal: 8, vertical: 3),
                    decoration: BoxDecoration(
                      color: bg,
                      borderRadius: BorderRadius.circular(8),
                    ),
                    child: Text(
                      ticket.status.displayLabel,
                      style: TextStyle(
                        fontSize: 11,
                        fontWeight: FontWeight.w700,
                        color: fg,
                      ),
                    ),
                  ),
                  const SizedBox(width: 8),
                  Expanded(
                    child: Text(
                      '#${ticket.ticketNumber}',
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: const TextStyle(
                        fontSize: 11,
                        fontWeight: FontWeight.w600,
                        color: ColorConstants.textLight,
                      ),
                    ),
                  ),
                  Text(
                    ticket.priority.displayLabel,
                    style: const TextStyle(
                      fontSize: 11,
                      fontWeight: FontWeight.w700,
                      color: ColorConstants.textBody,
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 8),
              Text(
                ticket.subject,
                style: const TextStyle(
                  fontSize: 15,
                  fontWeight: FontWeight.w700,
                  color: ColorConstants.textHeadline,
                ),
              ),
              const SizedBox(height: 4),
              Text(
                '${ticket.category.displayLabel} • ${ticket.messageCount} ${ticket.messageCount == 1 ? 'message' : 'messages'} • ${BranchTimeHelper.formatShortDateTime(ticket.lastMessageAt ?? ticket.createdAt, null)}',
                style: const TextStyle(
                  fontSize: 12,
                  color: ColorConstants.textBody,
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
