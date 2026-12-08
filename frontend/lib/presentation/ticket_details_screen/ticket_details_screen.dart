import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../constant/color_constants.dart';
import '../../constant/text_constants.dart';
import '../../core/utils/branch_time.dart';
import '../../data/models/support_models.dart';
import '../auth_screens/providers/auth_provider.dart';
import '../help_support_screen/providers/support_provider.dart';

class TicketDetailsScreen extends ConsumerStatefulWidget {
  final String? ticketId;
  final SupportTicketDetailDto? initialDetail;

  const TicketDetailsScreen({
    super.key,
    this.ticketId,
    this.initialDetail,
  });

  @override
  ConsumerState<TicketDetailsScreen> createState() =>
      _TicketDetailsScreenState();
}

class _TicketDetailsScreenState extends ConsumerState<TicketDetailsScreen> {
  final TextEditingController _messageController = TextEditingController();
  final ScrollController _scrollController = ScrollController();

  @override
  void dispose() {
    _messageController.dispose();
    _scrollController.dispose();
    super.dispose();
  }

  Future<void> _sendMessage(String ticketId) async {
    final text = _messageController.text.trim();
    if (text.isEmpty) return;

    final sent =
        await ref.read(ticketDetailProvider(ticketId).notifier).sendReply(text);
    if (!mounted) return;
    if (sent) {
      _messageController.clear();
      Future.delayed(const Duration(milliseconds: 100), () {
        if (mounted && _scrollController.hasClients) {
          _scrollController.animateTo(
            _scrollController.position.maxScrollExtent,
            duration: const Duration(milliseconds: 250),
            curve: Curves.easeOut,
          );
        }
      });
    } else {
      final err = ref.read(ticketDetailProvider(ticketId)).actionError;
      if (err != null) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(err)),
        );
      }
    }
  }

  Future<void> _promptTransition({
    required String ticketId,
    required bool isClosing,
  }) async {
    final result = await showDialog<({bool confirmed, String reason})>(
      context: context,
      builder: (_) => _TicketTransitionDialog(isClosing: isClosing),
    );

    if (result == null || !result.confirmed || !mounted) return;
    final reason = result.reason;
    final notifier = ref.read(ticketDetailProvider(ticketId).notifier);
    final ok = isClosing
        ? await notifier.closeTicket(reason: reason.isEmpty ? null : reason)
        : await notifier.reopenTicket(reason: reason.isEmpty ? null : reason);

    if (!mounted) return;
    if (!ok) {
      final err = ref.read(ticketDetailProvider(ticketId)).actionError;
      if (err != null) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(content: Text(err)),
        );
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final id = widget.ticketId;
    if (id == null || id.isEmpty) {
      return Scaffold(
        backgroundColor: ColorConstants.scaffoldBackground,
        appBar: _buildSimpleAppBar(),
        body: const Center(
          child: Padding(
            padding: EdgeInsets.symmetric(horizontal: 24),
            child: Text(
              'Select a support ticket from your list to view conversation details.',
              textAlign: TextAlign.center,
              style: TextStyle(color: ColorConstants.textBody),
            ),
          ),
        ),
      );
    }

    final authState = ref.watch(authControllerProvider);
    if (!authState.isAuthenticated) {
      return Scaffold(
        backgroundColor: ColorConstants.scaffoldBackground,
        appBar: _buildSimpleAppBar(),
        body: const Center(
          child: Padding(
            padding: EdgeInsets.symmetric(horizontal: 24),
            child: Text(
              'Please log in to view support ticket details.',
              textAlign: TextAlign.center,
              style: TextStyle(color: ColorConstants.textBody),
            ),
          ),
        ),
      );
    }

    final state = ref.watch(ticketDetailProvider(id));
    final detail = state.detail ?? widget.initialDetail;

    if (state.isLoading && detail == null) {
      return Scaffold(
        backgroundColor: ColorConstants.scaffoldBackground,
        appBar: _buildSimpleAppBar(),
        body: const Center(child: CircularProgressIndicator()),
      );
    }

    if (state.errorMessage != null && detail == null) {
      return Scaffold(
        backgroundColor: ColorConstants.scaffoldBackground,
        appBar: _buildSimpleAppBar(),
        body: Center(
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
                  onPressed: () =>
                      ref.read(ticketDetailProvider(id).notifier).refresh(),
                  child: const Text('Retry'),
                ),
              ],
            ),
          ),
        ),
      );
    }

    if (detail == null) {
      return Scaffold(
        backgroundColor: ColorConstants.scaffoldBackground,
        appBar: _buildSimpleAppBar(),
        body: const SizedBox.shrink(),
      );
    }

    final ticket = detail.ticket;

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
          TextConstants.ticketDetailsTitle,
          style: TextStyle(
            fontSize: 18,
            fontWeight: FontWeight.w800,
            color: ColorConstants.textHeadline,
            letterSpacing: -0.4,
          ),
        ),
        centerTitle: false,
        actions: [
          if (ticket.status.allowsClose)
            TextButton(
              key: const ValueKey('ticket-close-btn'),
              onPressed: state.isTransitioning
                  ? null
                  : () => _promptTransition(ticketId: id, isClosing: true),
              child: const Text('Close'),
            )
          else if (ticket.status.allowsReopen)
            TextButton(
              key: const ValueKey('ticket-reopen-btn'),
              onPressed: state.isTransitioning
                  ? null
                  : () => _promptTransition(ticketId: id, isClosing: false),
              child: const Text('Reopen'),
            ),
        ],
      ),
      body: SafeArea(
        child: Column(
          children: [
            Expanded(
              child: RefreshIndicator(
                onRefresh: () =>
                    ref.read(ticketDetailProvider(id).notifier).refresh(),
                child: ListView(
                  controller: _scrollController,
                  physics: const AlwaysScrollableScrollPhysics(),
                  padding:
                      const EdgeInsets.symmetric(horizontal: 20, vertical: 8),
                  children: [
                    _TicketSummaryCard(ticket: ticket),
                    const SizedBox(height: 18),
                    const Text(
                      TextConstants.issueTitle,
                      style: TextStyle(
                        fontSize: 14,
                        fontWeight: FontWeight.w800,
                        color: ColorConstants.textHeadline,
                      ),
                    ),
                    const SizedBox(height: 6),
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
                      ticket.description,
                      style: const TextStyle(
                        fontSize: 14,
                        fontWeight: FontWeight.w500,
                        color: Color(0xFF64748B),
                        height: 1.35,
                      ),
                    ),
                    const SizedBox(height: 20),
                    const Divider(color: Color(0xFFF1F5F9), height: 1),
                    const SizedBox(height: 16),
                    ...detail.messages.map((msg) => _buildChatBubble(msg)),
                    const SizedBox(height: 12),
                  ],
                ),
              ),
            ),
            if (ticket.status.allowsMessages)
              _buildReplyBar(id, state.isSendingReply)
            else
              Container(
                width: double.infinity,
                padding:
                    const EdgeInsets.symmetric(horizontal: 20, vertical: 14),
                decoration: const BoxDecoration(
                  color: Color(0xFFF8FAFC),
                  border: Border(top: BorderSide(color: Color(0xFFE2E8F0))),
                ),
                child: Text(
                  ticket.status == SupportTicketStatus.closed
                      ? 'This ticket is closed. Reopen it within the reopen window to reply.'
                      : 'This ticket is marked resolved. Close it if resolved or wait for support.',
                  textAlign: TextAlign.center,
                  style: const TextStyle(
                    fontSize: 12,
                    fontWeight: FontWeight.w600,
                    color: ColorConstants.textBody,
                  ),
                ),
              ),
          ],
        ),
      ),
    );
  }

  AppBar _buildSimpleAppBar() {
    return AppBar(
      backgroundColor: Colors.transparent,
      elevation: 0,
      leading: IconButton(
        onPressed: () => Navigator.of(context).pop(),
        icon: const Icon(
          Icons.chevron_left_rounded,
          size: 32,
          color: ColorConstants.textHeadline,
        ),
      ),
      title: const Text(
        TextConstants.ticketDetailsTitle,
        style: TextStyle(
          fontSize: 18,
          fontWeight: FontWeight.w800,
          color: ColorConstants.textHeadline,
        ),
      ),
    );
  }

  Widget _buildReplyBar(String ticketId, bool isSending) {
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 10),
      decoration: const BoxDecoration(
        color: Colors.white,
        border: Border(
          top: BorderSide(color: Color(0xFFF1F5F9), width: 1.2),
        ),
      ),
      child: Row(
        children: [
          Expanded(
            child: Container(
              decoration: BoxDecoration(
                color: const Color(0xFFF8FAFC),
                borderRadius: BorderRadius.circular(24),
                border: Border.all(
                  color: const Color(0xFFE2E8F0),
                  width: 1,
                ),
              ),
              padding: const EdgeInsets.symmetric(horizontal: 16),
              child: TextField(
                key: const ValueKey('ticket-reply-input'),
                controller: _messageController,
                enabled: !isSending,
                onSubmitted: (_) => _sendMessage(ticketId),
                style: const TextStyle(
                  fontSize: 14,
                  color: ColorConstants.textHeadline,
                ),
                decoration: const InputDecoration(
                  hintText: TextConstants.addMessageHint,
                  hintStyle: TextStyle(
                    fontSize: 14,
                    color: Color(0xFF94A3B8),
                  ),
                  border: InputBorder.none,
                ),
              ),
            ),
          ),
          const SizedBox(width: 10),
          GestureDetector(
            key: const ValueKey('ticket-send-btn'),
            onTap: isSending ? null : () => _sendMessage(ticketId),
            child: Container(
              width: 44,
              height: 44,
              decoration: const BoxDecoration(
                color: ColorConstants.primaryBlue,
                shape: BoxShape.circle,
              ),
              child: Center(
                child: isSending
                    ? const SizedBox(
                        width: 18,
                        height: 18,
                        child: CircularProgressIndicator(
                          strokeWidth: 2,
                          color: Colors.white,
                        ),
                      )
                    : const Icon(
                        Icons.send_rounded,
                        color: Colors.white,
                        size: 20,
                      ),
              ),
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildChatBubble(SupportMessageDto msg) {
    final isCustomer = msg.isCustomer;
    final timeStr = BranchTimeHelper.formatShortDateTime(msg.createdAt, null);

    return Padding(
      padding: const EdgeInsets.only(bottom: 16),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Container(
                width: 28,
                height: 28,
                decoration: BoxDecoration(
                  color: isCustomer
                      ? const Color(0xFFBFDBFE)
                      : const Color(0xFFEFF6FF),
                  shape: BoxShape.circle,
                ),
                child: Center(
                  child: isCustomer
                      ? const Text(
                          'Y',
                          style: TextStyle(
                            fontSize: 12,
                            fontWeight: FontWeight.w800,
                            color: ColorConstants.primaryBlue,
                          ),
                        )
                      : const Icon(
                          Icons.headset_mic_rounded,
                          color: ColorConstants.primaryBlue,
                          size: 15,
                        ),
                ),
              ),
              const SizedBox(width: 8),
              Text(
                '${msg.senderLabel} • $timeStr',
                style: const TextStyle(
                  fontSize: 12,
                  fontWeight: FontWeight.w600,
                  color: Color(0xFF64748B),
                ),
              ),
            ],
          ),
          const SizedBox(height: 6),
          Container(
            margin: const EdgeInsets.only(left: 36),
            padding: const EdgeInsets.all(12),
            decoration: BoxDecoration(
              color: const Color(0xFFF8FAFC),
              borderRadius: BorderRadius.circular(14),
              border: Border.all(color: const Color(0xFFE2E8F0), width: 1),
            ),
            child: Text(
              msg.message,
              style: const TextStyle(
                fontSize: 14,
                fontWeight: FontWeight.w500,
                color: ColorConstants.textHeadline,
                height: 1.35,
              ),
            ),
          ),
        ],
      ),
    );
  }
}

class _TicketSummaryCard extends StatelessWidget {
  final SupportTicketSummaryDto ticket;

  const _TicketSummaryCard({required this.ticket});

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: const Color(0xFFF1F5F9), width: 1.2),
        boxShadow: const [
          BoxShadow(
            color: Color(0x060F172A),
            blurRadius: 8,
            offset: Offset(0, 2),
          ),
        ],
      ),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Container(
            width: 48,
            height: 48,
            decoration: const BoxDecoration(
              color: Color(0xFFEFF6FF),
              shape: BoxShape.circle,
            ),
            child: const Center(
              child: Icon(
                Icons.headset_mic_rounded,
                color: ColorConstants.primaryBlue,
                size: 24,
              ),
            ),
          ),
          const SizedBox(width: 14),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  '#${ticket.ticketNumber}',
                  style: const TextStyle(
                    fontSize: 16,
                    fontWeight: FontWeight.w800,
                    color: ColorConstants.textHeadline,
                  ),
                ),
                const SizedBox(height: 6),
                Wrap(
                  spacing: 6,
                  runSpacing: 6,
                  children: [
                    Container(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 8,
                        vertical: 3,
                      ),
                      decoration: BoxDecoration(
                        color: const Color(0xFFEFF6FF),
                        borderRadius: BorderRadius.circular(8),
                      ),
                      child: Text(
                        ticket.status.displayLabel,
                        style: const TextStyle(
                          fontSize: 11,
                          fontWeight: FontWeight.w700,
                          color: ColorConstants.primaryBlue,
                        ),
                      ),
                    ),
                    Container(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 8,
                        vertical: 3,
                      ),
                      decoration: BoxDecoration(
                        color: const Color(0xFFF1F5F9),
                        borderRadius: BorderRadius.circular(8),
                      ),
                      child: Text(
                        '${ticket.priority.displayLabel} Priority',
                        style: const TextStyle(
                          fontSize: 11,
                          fontWeight: FontWeight.w600,
                          color: ColorConstants.textBody,
                        ),
                      ),
                    ),
                    Container(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 8,
                        vertical: 3,
                      ),
                      decoration: BoxDecoration(
                        color: const Color(0xFFF1F5F9),
                        borderRadius: BorderRadius.circular(8),
                      ),
                      child: Text(
                        ticket.category.displayLabel,
                        style: const TextStyle(
                          fontSize: 11,
                          fontWeight: FontWeight.w600,
                          color: ColorConstants.textBody,
                        ),
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 6),
                Text(
                  'Created ${BranchTimeHelper.formatShortDateTime(ticket.createdAt, null)}',
                  style: const TextStyle(
                    fontSize: 11,
                    fontWeight: FontWeight.w500,
                    color: Color(0xFF94A3B8),
                  ),
                ),
                if (ticket.relatedEntity != null) ...[
                  const SizedBox(height: 4),
                  Text(
                    'Related: ${ticket.relatedEntity!.type.displayLabel}',
                    style: const TextStyle(
                      fontSize: 11,
                      fontWeight: FontWeight.w600,
                      color: ColorConstants.primaryBlue,
                    ),
                  ),
                ],
              ],
            ),
          ),
        ],
      ),
    );
  }
}

class _TicketTransitionDialog extends StatefulWidget {
  final bool isClosing;

  const _TicketTransitionDialog({required this.isClosing});

  @override
  State<_TicketTransitionDialog> createState() =>
      _TicketTransitionDialogState();
}

class _TicketTransitionDialogState extends State<_TicketTransitionDialog> {
  final TextEditingController _reasonController = TextEditingController();

  @override
  void dispose() {
    _reasonController.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return AlertDialog(
      title: Text(widget.isClosing ? 'Close Ticket?' : 'Reopen Ticket?'),
      content: TextField(
        controller: _reasonController,
        maxLength: 500,
        decoration: const InputDecoration(
          labelText: 'Reason (optional)',
        ),
      ),
      actions: [
        TextButton(
          onPressed: () =>
              Navigator.of(context).pop((confirmed: false, reason: '')),
          child: const Text('Cancel'),
        ),
        TextButton(
          onPressed: () => Navigator.of(context).pop(
            (confirmed: true, reason: _reasonController.text.trim()),
          ),
          child: Text(widget.isClosing ? 'Close' : 'Reopen'),
        ),
      ],
    );
  }
}
