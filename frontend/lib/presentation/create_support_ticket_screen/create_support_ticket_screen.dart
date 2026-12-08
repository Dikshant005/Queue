import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../constant/color_constants.dart';
import '../../constant/text_constants.dart';
import '../../data/models/support_models.dart';
import '../auth_screens/providers/auth_provider.dart';
import '../help_support_screen/providers/support_provider.dart';
import '../ticket_details_screen/ticket_details_screen.dart';

class CreateSupportTicketScreen extends ConsumerStatefulWidget {
  final SupportCategory? defaultCategory;
  final String? queueEntryId;
  final String? appointmentId;
  final String? reviewId;
  final String? relatedEntityLabel;

  const CreateSupportTicketScreen({
    super.key,
    this.defaultCategory,
    this.queueEntryId,
    this.appointmentId,
    this.reviewId,
    this.relatedEntityLabel,
  });

  @override
  ConsumerState<CreateSupportTicketScreen> createState() =>
      _CreateSupportTicketScreenState();
}

class _CreateSupportTicketScreenState
    extends ConsumerState<CreateSupportTicketScreen> {
  late SupportCategory _selectedCategory;
  final TextEditingController _subjectController = TextEditingController();
  final TextEditingController _descController = TextEditingController();

  @override
  void initState() {
    super.initState();
    _selectedCategory =
        widget.defaultCategory ?? SupportCategory.generalInquiry;
  }

  @override
  void dispose() {
    _subjectController.dispose();
    _descController.dispose();
    super.dispose();
  }

  Future<void> _onSubmit() async {
    final created =
        await ref.read(createSupportTicketControllerProvider.notifier).submit(
              subject: _subjectController.text,
              description: _descController.text,
              category: _selectedCategory,
              queueEntryId: widget.queueEntryId,
              appointmentId: widget.appointmentId,
              reviewId: widget.reviewId,
            );

    if (!mounted) return;
    if (created != null) {
      Navigator.of(context).pushReplacement(
        MaterialPageRoute(
          builder: (_) => TicketDetailsScreen(
            ticketId: created.ticket.id,
            initialDetail: created,
          ),
        ),
      );
    }
  }

  @override
  Widget build(BuildContext context) {
    final authState = ref.watch(authControllerProvider);
    final createState = ref.watch(createSupportTicketControllerProvider);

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
          TextConstants.createSupportTicketTitle,
          style: TextStyle(
            fontSize: 18,
            fontWeight: FontWeight.w800,
            color: ColorConstants.textHeadline,
            letterSpacing: -0.4,
          ),
        ),
        centerTitle: false,
      ),
      body: SafeArea(
        child: !authState.isAuthenticated
            ? const Center(
                child: Padding(
                  padding: EdgeInsets.symmetric(horizontal: 24),
                  child: Text(
                    'Please log in to create a support ticket.',
                    textAlign: TextAlign.center,
                    style: TextStyle(color: ColorConstants.textBody),
                  ),
                ),
              )
            : SingleChildScrollView(
                physics: const BouncingScrollPhysics(),
                padding: const EdgeInsets.symmetric(horizontal: 20),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const SizedBox(height: 12),
                    if (_hasSingleRelatedEntity()) ...[
                      Container(
                        margin: const EdgeInsets.only(bottom: 16),
                        padding: const EdgeInsets.symmetric(
                          horizontal: 12,
                          vertical: 10,
                        ),
                        decoration: BoxDecoration(
                          color: const Color(0xFFEFF6FF),
                          borderRadius: BorderRadius.circular(12),
                          border: Border.all(color: const Color(0xFFBFDBFE)),
                        ),
                        child: Row(
                          children: [
                            const Icon(
                              Icons.link_rounded,
                              size: 18,
                              color: ColorConstants.primaryBlue,
                            ),
                            const SizedBox(width: 8),
                            Expanded(
                              child: Text(
                                widget.relatedEntityLabel ??
                                    _defaultRelatedLabel(),
                                style: const TextStyle(
                                  fontSize: 12,
                                  fontWeight: FontWeight.w700,
                                  color: ColorConstants.primaryBlue,
                                ),
                              ),
                            ),
                          ],
                        ),
                      ),
                    ],
                    const Text(
                      'Subject',
                      style: TextStyle(
                        fontSize: 14,
                        fontWeight: FontWeight.w700,
                        color: ColorConstants.textHeadline,
                      ),
                    ),
                    const SizedBox(height: 8),
                    TextField(
                      key: const ValueKey('support-subject-field'),
                      controller: _subjectController,
                      enabled: !createState.isSubmitting,
                      maxLength: 160,
                      decoration: InputDecoration(
                        hintText: 'Brief summary of your issue',
                        filled: true,
                        fillColor: const Color(0xFFF8FAFC),
                        counterText: '',
                        border: OutlineInputBorder(
                          borderRadius: BorderRadius.circular(12),
                          borderSide:
                              const BorderSide(color: Color(0xFFE2E8F0)),
                        ),
                        enabledBorder: OutlineInputBorder(
                          borderRadius: BorderRadius.circular(12),
                          borderSide:
                              const BorderSide(color: Color(0xFFE2E8F0)),
                        ),
                      ),
                    ),
                    const SizedBox(height: 20),
                    const Text(
                      TextConstants.issueCategoryLabel,
                      style: TextStyle(
                        fontSize: 14,
                        fontWeight: FontWeight.w700,
                        color: ColorConstants.textHeadline,
                      ),
                    ),
                    const SizedBox(height: 8),
                    Container(
                      padding: const EdgeInsets.symmetric(horizontal: 14),
                      decoration: BoxDecoration(
                        color: const Color(0xFFF8FAFC),
                        borderRadius: BorderRadius.circular(12),
                        border: Border.all(
                          color: const Color(0xFFE2E8F0),
                          width: 1,
                        ),
                      ),
                      child: Row(
                        children: [
                          const Icon(
                            Icons.headset_mic_outlined,
                            color: ColorConstants.primaryBlue,
                            size: 20,
                          ),
                          const SizedBox(width: 12),
                          Expanded(
                            child: DropdownButtonHideUnderline(
                              child: DropdownButton<SupportCategory>(
                                key: const ValueKey('support-category-dropdown'),
                                value: _selectedCategory,
                                isExpanded: true,
                                icon: const Icon(
                                  Icons.keyboard_arrow_down_rounded,
                                  color: Color(0xFF64748B),
                                ),
                                items: SupportCategory.values.map((category) {
                                  return DropdownMenuItem(
                                    value: category,
                                    child: Text(
                                      category.displayLabel,
                                      style: const TextStyle(
                                        fontSize: 14,
                                        fontWeight: FontWeight.w500,
                                        color: ColorConstants.textHeadline,
                                      ),
                                    ),
                                  );
                                }).toList(),
                                onChanged: createState.isSubmitting
                                    ? null
                                    : (val) {
                                        if (val != null) {
                                          setState(
                                            () => _selectedCategory = val,
                                          );
                                        }
                                      },
                              ),
                            ),
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(height: 20),
                    const Text(
                      TextConstants.descriptionLabel,
                      style: TextStyle(
                        fontSize: 14,
                        fontWeight: FontWeight.w700,
                        color: ColorConstants.textHeadline,
                      ),
                    ),
                    const SizedBox(height: 8),
                    Container(
                      decoration: BoxDecoration(
                        color: const Color(0xFFF8FAFC),
                        borderRadius: BorderRadius.circular(14),
                        border: Border.all(
                          color: const Color(0xFFE2E8F0),
                          width: 1,
                        ),
                      ),
                      padding: const EdgeInsets.all(14),
                      child: Column(
                        children: [
                          TextField(
                            key: const ValueKey('support-description-field'),
                            controller: _descController,
                            enabled: !createState.isSubmitting,
                            maxLines: 5,
                            maxLength: 4000,
                            onChanged: (_) => setState(() {}),
                            style: const TextStyle(
                              fontSize: 14,
                              color: ColorConstants.textHeadline,
                            ),
                            decoration: const InputDecoration(
                              border: InputBorder.none,
                              hintText: TextConstants.describeIssueHint,
                              hintStyle: TextStyle(
                                fontSize: 14,
                                color: Color(0xFF94A3B8),
                              ),
                              counterText: '',
                            ),
                          ),
                          Align(
                            alignment: Alignment.bottomRight,
                            child: Text(
                              '${_descController.text.length}/4000',
                              style: const TextStyle(
                                fontSize: 12,
                                color: Color(0xFF94A3B8),
                              ),
                            ),
                          ),
                        ],
                      ),
                    ),
                    const SizedBox(height: 12),
                    const Text(
                      'Priority is assigned automatically by support based on issue type.',
                      style: TextStyle(
                        fontSize: 12,
                        color: ColorConstants.textLight,
                      ),
                    ),
                    if (createState.errorMessage != null) ...[
                      const SizedBox(height: 16),
                      Container(
                        width: double.infinity,
                        padding: const EdgeInsets.all(12),
                        decoration: BoxDecoration(
                          color: const Color(0xFFFEF2F2),
                          borderRadius: BorderRadius.circular(12),
                          border: Border.all(color: const Color(0xFFFECACA)),
                        ),
                        child: Text(
                          createState.errorMessage!,
                          style: const TextStyle(
                            fontSize: 13,
                            fontWeight: FontWeight.w600,
                            color: Color(0xFFB91C1C),
                          ),
                        ),
                      ),
                    ],
                    const SizedBox(height: 28),
                    SizedBox(
                      width: double.infinity,
                      height: 54,
                      child: ElevatedButton(
                        onPressed: createState.isSubmitting ? null : _onSubmit,
                        style: ElevatedButton.styleFrom(
                          backgroundColor: const Color(0xFF0B132B),
                          foregroundColor: Colors.white,
                          elevation: 0,
                          shape: RoundedRectangleBorder(
                            borderRadius: BorderRadius.circular(27),
                          ),
                        ),
                        child: createState.isSubmitting
                            ? const SizedBox(
                                width: 22,
                                height: 22,
                                child: CircularProgressIndicator(
                                  strokeWidth: 2.2,
                                  color: Colors.white,
                                ),
                              )
                            : const Text(
                                TextConstants.submitTicketButton,
                                style: TextStyle(
                                  fontSize: 16,
                                  fontWeight: FontWeight.w700,
                                ),
                              ),
                      ),
                    ),
                    const SizedBox(height: 20),
                  ],
                ),
              ),
      ),
    );
  }

  bool _hasSingleRelatedEntity() {
    return (widget.queueEntryId != null && widget.queueEntryId!.isNotEmpty) ||
        (widget.appointmentId != null && widget.appointmentId!.isNotEmpty) ||
        (widget.reviewId != null && widget.reviewId!.isNotEmpty);
  }

  String _defaultRelatedLabel() {
    if (widget.queueEntryId != null && widget.queueEntryId!.isNotEmpty) {
      return 'Linked Queue Entry';
    }
    if (widget.appointmentId != null && widget.appointmentId!.isNotEmpty) {
      return 'Linked Appointment';
    }
    return 'Linked Review';
  }
}
