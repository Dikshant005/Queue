import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../constant/asset_constants.dart';
import '../../constant/color_constants.dart';
import '../../constant/text_constants.dart';
import '../../data/models/review_models.dart';
import '../auth_screens/providers/auth_provider.dart';
import 'providers/review_provider.dart';

class ReviewServiceOption {
  final String id;
  final String name;

  const ReviewServiceOption({
    required this.id,
    required this.name,
  });
}

class RateReviewScreen extends ConsumerStatefulWidget {
  final String? queueEntryId;
  final String? appointmentId;
  final String? businessId;
  final String clinicName;
  final String? ratingLabel;
  final List<ReviewServiceOption> serviceOptions;
  final CustomerReviewDto? existingReview;

  const RateReviewScreen({
    super.key,
    this.queueEntryId,
    this.appointmentId,
    this.businessId,
    this.clinicName = '',
    this.ratingLabel,
    this.serviceOptions = const [],
    this.existingReview,
  });

  @override
  ConsumerState<RateReviewScreen> createState() => _RateReviewScreenState();
}

class _RateReviewScreenState extends ConsumerState<RateReviewScreen> {
  late int _selectedStars;
  late final TextEditingController _reviewController;
  late final Set<String> _selectedTags;
  String? _selectedServiceId;

  final List<String> _tags = const [
    TextConstants.chipCleanliness,
    TextConstants.chipStaffBehavior,
    TextConstants.chipServiceQuality,
    TextConstants.chipShortWaitTime,
  ];

  bool get _isEditMode => widget.existingReview != null;

  bool get _hasSingleValidCreateSource {
    final hasQueue =
        widget.queueEntryId != null && widget.queueEntryId!.trim().isNotEmpty;
    final hasAppt =
        widget.appointmentId != null && widget.appointmentId!.trim().isNotEmpty;
    return hasQueue != hasAppt;
  }

  bool get _isEligible => _isEditMode || _hasSingleValidCreateSource;

  @override
  void initState() {
    super.initState();
    final existing = widget.existingReview;
    _selectedStars = existing?.rating ?? 4;
    _reviewController = TextEditingController(text: existing?.comment ?? '');
    _selectedTags = existing != null
        ? Set<String>.from(existing.tags)
        : <String>{};
    if (widget.serviceOptions.length == 1) {
      _selectedServiceId = widget.serviceOptions.first.id;
    }
  }

  @override
  void dispose() {
    _reviewController.dispose();
    super.dispose();
  }

  Future<void> _onSubmit() async {
    if (!_isEligible) return;
    final notifier = ref.read(reviewMutationControllerProvider.notifier);

    CustomerReviewDto? saved;
    if (_isEditMode) {
      saved = await notifier.updateReview(
        existing: widget.existingReview!,
        rating: _selectedStars,
        comment: _reviewController.text,
        tags: _selectedTags.toList(),
      );
    } else {
      saved = await notifier.createReview(
        queueEntryId: widget.queueEntryId,
        appointmentId: widget.appointmentId,
        serviceId: _selectedServiceId,
        businessId: widget.businessId,
        rating: _selectedStars,
        comment: _reviewController.text,
        tags: _selectedTags.toList(),
      );
    }

    if (!mounted) return;
    if (saved != null) {
      ScaffoldMessenger.of(context).showSnackBar(
        SnackBar(
          content: Text(
            _isEditMode
                ? 'Your review has been updated.'
                : 'Thank you! Your review has been submitted.',
          ),
          behavior: SnackBarBehavior.floating,
          duration: const Duration(seconds: 2),
        ),
      );
      Navigator.of(context).pop(saved);
    } else {
      final error = ref.read(reviewMutationControllerProvider).errorMessage;
      if (error != null) {
        ScaffoldMessenger.of(context).showSnackBar(
          SnackBar(
            content: Text(error),
            behavior: SnackBarBehavior.floating,
          ),
        );
      }
    }
  }

  @override
  Widget build(BuildContext context) {
    final authState = ref.watch(authControllerProvider);
    final mutationState = ref.watch(reviewMutationControllerProvider);
    final headerName = _isEditMode
        ? widget.existingReview!.business.name
        : (widget.clinicName.isNotEmpty ? widget.clinicName : 'Business Review');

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
        title: Text(
          _isEditMode ? 'Edit Review' : TextConstants.rateReviewTitle,
          style: const TextStyle(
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
                    'Please log in to write or manage a review.',
                    textAlign: TextAlign.center,
                    style: TextStyle(color: ColorConstants.textBody),
                  ),
                ),
              )
            : !_isEligible
                ? _buildIneligibleView(context)
                : SingleChildScrollView(
                    physics: const BouncingScrollPhysics(),
                    padding: const EdgeInsets.symmetric(horizontal: 20),
                    child: Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: [
                        const SizedBox(height: 10),
                        _buildBusinessBanner(headerName),
                        if (!_isEditMode &&
                            widget.serviceOptions.length > 1) ...[
                          const SizedBox(height: 20),
                          const Text(
                            'Service Reviewed (Optional)',
                            style: TextStyle(
                              fontSize: 14,
                              fontWeight: FontWeight.w800,
                              color: ColorConstants.textHeadline,
                            ),
                          ),
                          const SizedBox(height: 8),
                          DropdownButtonFormField<String>(
                            initialValue: _selectedServiceId,
                            decoration: InputDecoration(
                              filled: true,
                              fillColor: const Color(0xFFF8FAFC),
                              border: OutlineInputBorder(
                                borderRadius: BorderRadius.circular(12),
                                borderSide: const BorderSide(
                                  color: Color(0xFFE2E8F0),
                                ),
                              ),
                            ),
                            hint: const Text('All services in this booking'),
                            items: widget.serviceOptions
                                .map(
                                  (opt) => DropdownMenuItem(
                                    value: opt.id,
                                    child: Text(opt.name),
                                  ),
                                )
                                .toList(),
                            onChanged: mutationState.isSubmitting
                                ? null
                                : (val) =>
                                    setState(() => _selectedServiceId = val),
                          ),
                        ],
                        const SizedBox(height: 24),
                        const Text(
                          TextConstants.yourRatingTitle,
                          style: TextStyle(
                            fontSize: 15,
                            fontWeight: FontWeight.w800,
                            color: ColorConstants.textHeadline,
                          ),
                        ),
                        const SizedBox(height: 14),
                        Center(
                          child: Column(
                            children: [
                              Row(
                                mainAxisAlignment: MainAxisAlignment.center,
                                children: List.generate(5, (index) {
                                  final starNumber = index + 1;
                                  final isFilled = starNumber <= _selectedStars;
                                  return GestureDetector(
                                    onTap: mutationState.isSubmitting
                                        ? null
                                        : () => setState(
                                              () => _selectedStars = starNumber,
                                            ),
                                    child: Padding(
                                      padding: const EdgeInsets.symmetric(
                                        horizontal: 6,
                                      ),
                                      child: Icon(
                                        isFilled
                                            ? Icons.star_rounded
                                            : Icons.star_border_rounded,
                                        color: isFilled
                                            ? const Color(0xFFF59E0B)
                                            : const Color(0xFFCBD5E1),
                                        size: 38,
                                      ),
                                    ),
                                  );
                                }),
                              ),
                              const SizedBox(height: 8),
                              Text(
                                '$_selectedStars out of 5',
                                style: const TextStyle(
                                  fontSize: 14,
                                  fontWeight: FontWeight.w700,
                                  color: ColorConstants.textHeadline,
                                ),
                              ),
                            ],
                          ),
                        ),
                        const SizedBox(height: 24),
                        const Text(
                          TextConstants.yourReviewOptional,
                          style: TextStyle(
                            fontSize: 15,
                            fontWeight: FontWeight.w800,
                            color: ColorConstants.textHeadline,
                          ),
                        ),
                        const SizedBox(height: 12),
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
                                controller: _reviewController,
                                enabled: !mutationState.isSubmitting,
                                maxLines: 4,
                                maxLength: 2000,
                                onChanged: (_) => setState(() {}),
                                style: const TextStyle(
                                  fontSize: 14,
                                  color: ColorConstants.textHeadline,
                                ),
                                decoration: const InputDecoration(
                                  border: InputBorder.none,
                                  hintText: TextConstants.shareExperienceHint,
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
                                  '${_reviewController.text.length}/2000',
                                  style: const TextStyle(
                                    fontSize: 12,
                                    color: Color(0xFF94A3B8),
                                  ),
                                ),
                              ),
                            ],
                          ),
                        ),
                        const SizedBox(height: 24),
                        const Text(
                          TextConstants.whatDidYouLike,
                          style: TextStyle(
                            fontSize: 15,
                            fontWeight: FontWeight.w800,
                            color: ColorConstants.textHeadline,
                          ),
                        ),
                        const SizedBox(height: 12),
                        Wrap(
                          spacing: 10,
                          runSpacing: 10,
                          children: _tags.map((tag) {
                            final isSelected = _selectedTags.contains(tag);
                            return GestureDetector(
                              onTap: mutationState.isSubmitting
                                  ? null
                                  : () {
                                      setState(() {
                                        if (isSelected) {
                                          _selectedTags.remove(tag);
                                        } else {
                                          _selectedTags.add(tag);
                                        }
                                      });
                                    },
                              child: AnimatedContainer(
                                duration: const Duration(milliseconds: 180),
                                padding: const EdgeInsets.symmetric(
                                  horizontal: 14,
                                  vertical: 8,
                                ),
                                decoration: BoxDecoration(
                                  color: isSelected
                                      ? const Color(0xFFEFF6FF)
                                      : const Color(0xFFF8FAFC),
                                  borderRadius: BorderRadius.circular(20),
                                  border: Border.all(
                                    color: isSelected
                                        ? ColorConstants.primaryBlue
                                        : const Color(0xFFE2E8F0),
                                    width: 1.2,
                                  ),
                                ),
                                child: Text(
                                  tag,
                                  style: TextStyle(
                                    fontSize: 13,
                                    fontWeight: isSelected
                                        ? FontWeight.w700
                                        : FontWeight.w500,
                                    color: isSelected
                                        ? ColorConstants.primaryBlue
                                        : const Color(0xFF64748B),
                                  ),
                                ),
                              ),
                            );
                          }).toList(),
                        ),
                        if (mutationState.errorMessage != null) ...[
                          const SizedBox(height: 16),
                          Container(
                            width: double.infinity,
                            padding: const EdgeInsets.all(12),
                            decoration: BoxDecoration(
                              color: const Color(0xFFFEF2F2),
                              borderRadius: BorderRadius.circular(12),
                              border:
                                  Border.all(color: const Color(0xFFFECACA)),
                            ),
                            child: Text(
                              mutationState.errorMessage!,
                              style: const TextStyle(
                                fontSize: 13,
                                fontWeight: FontWeight.w600,
                                color: Color(0xFFB91C1C),
                              ),
                            ),
                          ),
                        ],
                        const SizedBox(height: 32),
                        SizedBox(
                          width: double.infinity,
                          height: 54,
                          child: ElevatedButton(
                            onPressed:
                                mutationState.isSubmitting ? null : _onSubmit,
                            style: ElevatedButton.styleFrom(
                              backgroundColor: const Color(0xFF0B132B),
                              foregroundColor: Colors.white,
                              elevation: 0,
                              shape: RoundedRectangleBorder(
                                borderRadius: BorderRadius.circular(27),
                              ),
                            ),
                            child: mutationState.isSubmitting
                                ? const SizedBox(
                                    width: 22,
                                    height: 22,
                                    child: CircularProgressIndicator(
                                      strokeWidth: 2.2,
                                      color: Colors.white,
                                    ),
                                  )
                                : Text(
                                    _isEditMode
                                        ? 'Save Review Changes'
                                        : TextConstants.submitReviewButton,
                                    style: const TextStyle(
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

  Widget _buildBusinessBanner(String headerName) {
    final sourceLabel = _isEditMode
        ? widget.existingReview!.sourceType.displayLabel
        : (widget.queueEntryId != null && widget.queueEntryId!.isNotEmpty
            ? 'Completed Queue Visit'
            : 'Completed Appointment');

    return Container(
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: const Color(0xFFE2E8F0), width: 1),
      ),
      child: Row(
        children: [
          ClipRRect(
            borderRadius: BorderRadius.circular(10),
            child: Image.asset(
              AssetConstants.lobbyReception,
              width: 72,
              height: 52,
              fit: BoxFit.cover,
              errorBuilder: (ctx, err, stack) => Container(
                width: 72,
                height: 52,
                color: const Color(0xFFEFF6FF),
                child: const Icon(
                  Icons.local_hospital_rounded,
                  color: ColorConstants.primaryBlue,
                ),
              ),
            ),
          ),
          const SizedBox(width: 14),
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(
                  headerName,
                  style: const TextStyle(
                    fontSize: 15,
                    fontWeight: FontWeight.w700,
                    color: ColorConstants.textHeadline,
                  ),
                ),
                const SizedBox(height: 4),
                Text(
                  widget.ratingLabel ?? sourceLabel,
                  style: const TextStyle(
                    fontSize: 12,
                    fontWeight: FontWeight.w600,
                    color: ColorConstants.primaryBlue,
                  ),
                ),
              ],
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildIneligibleView(BuildContext context) {
    return Center(
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 28),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            const Icon(
              Icons.rate_review_outlined,
              size: 48,
              color: ColorConstants.textLight,
            ),
            const SizedBox(height: 14),
            const Text(
              'Verified Interaction Required',
              textAlign: TextAlign.center,
              style: TextStyle(
                fontSize: 18,
                fontWeight: FontWeight.w800,
                color: ColorConstants.textHeadline,
              ),
            ),
            const SizedBox(height: 8),
            const Text(
              'Reviews can only be submitted from a completed queue visit or a completed appointment.',
              textAlign: TextAlign.center,
              style: TextStyle(
                fontSize: 14,
                color: ColorConstants.textBody,
              ),
            ),
            const SizedBox(height: 20),
            OutlinedButton(
              onPressed: () => Navigator.of(context).pop(),
              child: const Text('Go Back'),
            ),
          ],
        ),
      ),
    );
  }
}
