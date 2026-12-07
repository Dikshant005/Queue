import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../constant/color_constants.dart';
import '../../constant/text_constants.dart';
import '../../core/network/api_exception.dart';
import '../../core/utils/branch_time.dart';
import '../../data/models/appointment_models.dart';
import '../../data/models/home_models.dart';
import '../appointment_booked_screen/appointment_booked_screen.dart';
import 'providers/appointment_provider.dart';

class BookAppointmentScreen extends ConsumerStatefulWidget {
  final String? branchId;
  final String? branchName;
  final String? businessId;
  final String businessName;
  final List<BranchServiceDto> selectedServices;

  const BookAppointmentScreen({
    super.key,
    this.branchId,
    this.branchName,
    this.businessId,
    this.businessName = TextConstants.sampleBusinessName,
    this.selectedServices = const [],
  });

  @override
  ConsumerState<BookAppointmentScreen> createState() =>
      _BookAppointmentScreenState();
}

class _BookAppointmentScreenState extends ConsumerState<BookAppointmentScreen> {
  late String _selectedDate;
  late List<String> _dateOptions;
  String? _knownBranchTimezone;
  bool _hasUserSelectedDate = false;
  AppointmentSlotDto? _selectedSlot;

  List<String> get _orderedBranchServiceIds => widget.selectedServices
      .map((s) => s.submissionServiceId)
      .where((id) => id.isNotEmpty)
      .toList(growable: false);

  @override
  void initState() {
    super.initState();
    _dateOptions = BranchTimeHelper.buildAdvanceCalendarDates(
      branchTimezone: null,
      maxAdvanceBookingDays: 14,
    );
    _selectedDate = _dateOptions.first;
  }

  void _syncBranchScheduleWindow(AppointmentAvailabilityDto availability) {
    final tzName = availability.branch.timezone;
    final maxDays = availability.branch.maxAdvanceBookingDays;
    final recomputed = BranchTimeHelper.buildAdvanceCalendarDates(
      branchTimezone: tzName,
      maxAdvanceBookingDays: maxDays,
    );

    if (_knownBranchTimezone == tzName &&
        recomputed.length == _dateOptions.length &&
        recomputed.firstOrNull == _dateOptions.firstOrNull) {
      return;
    }

    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      setState(() {
        _knownBranchTimezone = tzName;
        _dateOptions = recomputed;
        if (!_dateOptions.contains(_selectedDate) || !_hasUserSelectedDate) {
          final branchToday = _dateOptions.first;
          if (_selectedDate != branchToday) {
            _selectedDate = branchToday;
            _selectedSlot = null;
          }
        }
      });
    });
  }

  Future<void> _onConfirm(
    String branchId,
    String? branchTimezone,
  ) async {
    final slot = _selectedSlot;
    if (slot == null) return;

    final result = await ref
        .read(appointmentBookingControllerProvider(branchId).notifier)
        .book(
          orderedBranchServiceIds: _orderedBranchServiceIds,
          scheduledStartUtc: slot.scheduledStart,
          branchTimezone: branchTimezone,
        );
    if (result == null || !mounted) return;

    Navigator.of(context).pushReplacement(
      MaterialPageRoute(
        builder: (_) => AppointmentBookedScreen(
          appointment: result.appointment,
          businessName: result.appointment.branch.business.name.isNotEmpty
              ? result.appointment.branch.business.name
              : widget.businessName,
          appointmentDateTime: BranchTimeHelper.formatShortDateTime(
            result.appointment.scheduledStart,
            result.appointment.branch.timezone ?? branchTimezone,
          ),
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final branchId = widget.branchId;
    final serviceIds = _orderedBranchServiceIds;

    if (branchId == null || branchId.isEmpty || serviceIds.isEmpty) {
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
          ),
          title: const Text(
            TextConstants.bookAppointmentTitle,
            style: TextStyle(
              fontSize: 18,
              fontWeight: FontWeight.w800,
              color: ColorConstants.textHeadline,
            ),
          ),
        ),
        body: const Center(
          child: Padding(
            padding: EdgeInsets.symmetric(horizontal: 24),
            child: Text(
              'Select a branch and at least one service to view appointment slots.',
              textAlign: TextAlign.center,
              style: TextStyle(color: ColorConstants.textBody),
            ),
          ),
        ),
      );
    }

    final queryKey = SlotQueryKey(
      branchId: branchId,
      date: _selectedDate,
      branchServiceIds: serviceIds,
    );
    final slotsAsync = ref.watch(appointmentSlotsProvider(queryKey));
    final bookingState =
        ref.watch(appointmentBookingControllerProvider(branchId));

    ref.listen<AsyncValue<AppointmentAvailabilityDto>>(
      appointmentSlotsProvider(queryKey),
      (previous, next) {
        final data = next.valueOrNull;
        if (data != null) {
          _syncBranchScheduleWindow(data);
          // Clear stale selected slot if no longer returned in refreshed list.
          if (_selectedSlot != null) {
            final stillPresent = data.slots.any(
              (s) => s.scheduledStart == _selectedSlot!.scheduledStart,
            );
            if (!stillPresent && mounted) {
              setState(() => _selectedSlot = null);
            }
          }
        }
      },
    );

    final loadedAvailability = slotsAsync.valueOrNull;
    final timezone = loadedAvailability?.branch.timezone ?? _knownBranchTimezone;
    final canConfirm = _selectedSlot != null &&
        loadedAvailability != null &&
        loadedAvailability.slots.any(
          (s) => s.scheduledStart == _selectedSlot!.scheduledStart,
        ) &&
        !bookingState.isBooking &&
        !slotsAsync.isLoading;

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
          TextConstants.bookAppointmentTitle,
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
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 20),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              const SizedBox(height: 8),
              _BookingSummaryCard(
                businessName: widget.businessName,
                branchName: loadedAvailability?.branch.name ?? widget.branchName,
                selectedServices: widget.selectedServices,
                totalPrice: loadedAvailability?.totalPrice,
                totalDurationMinutes: loadedAvailability?.totalDurationMinutes,
                timezone: timezone,
              ),
              const SizedBox(height: 18),
              SizedBox(
                height: 74,
                child: ListView.separated(
                  scrollDirection: Axis.horizontal,
                  itemCount: _dateOptions.length,
                  separatorBuilder: (_, index) => const SizedBox(width: 10),
                  itemBuilder: (context, index) {
                    final dateStr = _dateOptions[index];
                    final parts = BranchTimeHelper.parseCalendarParts(dateStr);
                    final isSelected = dateStr == _selectedDate;

                    return GestureDetector(
                      onTap: bookingState.isBooking
                          ? null
                          : () {
                              setState(() {
                                _hasUserSelectedDate = true;
                                _selectedDate = dateStr;
                                _selectedSlot = null;
                              });
                              ref
                                  .read(
                                    appointmentBookingControllerProvider(branchId)
                                        .notifier,
                                  )
                                  .invalidatePendingKey();
                            },
                      child: AnimatedContainer(
                        duration: const Duration(milliseconds: 200),
                        width: 60,
                        decoration: BoxDecoration(
                          color: isSelected
                              ? ColorConstants.primaryBlue
                              : Colors.white,
                          borderRadius: BorderRadius.circular(14),
                          border: Border.all(
                            color: isSelected
                                ? ColorConstants.primaryBlue
                                : const Color(0xFFE2E8F0),
                            width: 1.2,
                          ),
                        ),
                        child: Column(
                          mainAxisAlignment: MainAxisAlignment.center,
                          children: [
                            Text(
                              parts.dayName,
                              style: TextStyle(
                                fontSize: 12,
                                fontWeight: FontWeight.w500,
                                color: isSelected
                                    ? Colors.white.withValues(alpha: 0.9)
                                    : const Color(0xFF64748B),
                              ),
                            ),
                            const SizedBox(height: 3),
                            Text(
                              parts.dateNumber,
                              style: TextStyle(
                                fontSize: 17,
                                fontWeight: FontWeight.w800,
                                color: isSelected
                                    ? Colors.white
                                    : ColorConstants.textHeadline,
                              ),
                            ),
                            Text(
                              parts.monthName,
                              style: TextStyle(
                                fontSize: 11,
                                color: isSelected
                                    ? Colors.white.withValues(alpha: 0.9)
                                    : const Color(0xFF94A3B8),
                              ),
                            ),
                          ],
                        ),
                      ),
                    );
                  },
                ),
              ),
              const SizedBox(height: 22),
              Row(
                mainAxisAlignment: MainAxisAlignment.spaceBetween,
                children: [
                  const Text(
                    TextConstants.availableSlotsTitle,
                    style: TextStyle(
                      fontSize: 16,
                      fontWeight: FontWeight.w800,
                      color: ColorConstants.textHeadline,
                      letterSpacing: -0.3,
                    ),
                  ),
                  if (timezone != null && timezone.isNotEmpty)
                    Text(
                      timezone,
                      style: const TextStyle(
                        fontSize: 11,
                        fontWeight: FontWeight.w600,
                        color: ColorConstants.textLight,
                      ),
                    ),
                ],
              ),
              const SizedBox(height: 12),
              if (bookingState.errorMessage != null) ...[
                Container(
                  width: double.infinity,
                  margin: const EdgeInsets.only(bottom: 12),
                  padding: const EdgeInsets.all(12),
                  decoration: BoxDecoration(
                    color: const Color(0xFFFEF2F2),
                    borderRadius: BorderRadius.circular(12),
                    border: Border.all(color: const Color(0xFFFECACA)),
                  ),
                  child: Text(
                    bookingState.errorMessage!,
                    style: const TextStyle(
                      fontSize: 13,
                      fontWeight: FontWeight.w500,
                      color: Color(0xFFB91C1C),
                    ),
                  ),
                ),
              ],
              Expanded(
                child: slotsAsync.when(
                  loading: () => const Center(child: CircularProgressIndicator()),
                  error: (error, _) {
                    final message = error is ApiException
                        ? error.message
                        : 'Unable to load available slots.';
                    return Center(
                      child: Column(
                        mainAxisSize: MainAxisSize.min,
                        children: [
                          Text(
                            message,
                            textAlign: TextAlign.center,
                            style:
                                const TextStyle(color: ColorConstants.textBody),
                          ),
                          const SizedBox(height: 12),
                          ElevatedButton(
                            onPressed: () =>
                                ref.invalidate(appointmentSlotsProvider(queryKey)),
                            child: const Text('Retry'),
                          ),
                        ],
                      ),
                    );
                  },
                  data: (availability) {
                    if (availability.slots.isEmpty) {
                      return Center(
                        child: Column(
                          mainAxisSize: MainAxisSize.min,
                          children: [
                            const Icon(
                              Icons.event_busy_rounded,
                              size: 42,
                              color: ColorConstants.textLight,
                            ),
                            const SizedBox(height: 10),
                            const Text(
                              'No available slots for this date.',
                              textAlign: TextAlign.center,
                              style: TextStyle(
                                fontSize: 15,
                                fontWeight: FontWeight.w700,
                                color: ColorConstants.textHeadline,
                              ),
                            ),
                            const SizedBox(height: 4),
                            const Text(
                              'Try another date or check staff availability.',
                              textAlign: TextAlign.center,
                              style: TextStyle(
                                fontSize: 13,
                                color: ColorConstants.textBody,
                              ),
                            ),
                          ],
                        ),
                      );
                    }

                    return SingleChildScrollView(
                      physics: const BouncingScrollPhysics(),
                      child: Wrap(
                        spacing: 12,
                        runSpacing: 12,
                        children: availability.slots.map((slot) {
                          final isSelected = _selectedSlot?.scheduledStart ==
                              slot.scheduledStart;
                          final label = BranchTimeHelper.formatTime12h(
                            slot.scheduledStart,
                            availability.branch.timezone,
                          );

                          return GestureDetector(
                            onTap: bookingState.isBooking
                                ? null
                                : () {
                                    setState(() => _selectedSlot = slot);
                                    ref
                                        .read(
                                          appointmentBookingControllerProvider(
                                            branchId,
                                          ).notifier,
                                        )
                                      ..clearError()
                                      ..invalidatePendingKey();
                                  },
                            child: AnimatedContainer(
                              duration: const Duration(milliseconds: 180),
                              width:
                                  (MediaQuery.of(context).size.width - 64) / 3,
                              height: 48,
                              decoration: BoxDecoration(
                                color: isSelected
                                    ? const Color(0xFFEFF6FF)
                                    : Colors.white,
                                borderRadius: BorderRadius.circular(12),
                                border: Border.all(
                                  color: isSelected
                                      ? ColorConstants.primaryBlue
                                      : const Color(0xFFE2E8F0),
                                  width: isSelected ? 1.8 : 1.0,
                                ),
                              ),
                              child: Center(
                                child: Text(
                                  label,
                                  style: TextStyle(
                                    fontSize: 13,
                                    fontWeight: isSelected
                                        ? FontWeight.w800
                                        : FontWeight.w600,
                                    color: isSelected
                                        ? ColorConstants.primaryBlue
                                        : ColorConstants.textHeadline,
                                  ),
                                ),
                              ),
                            ),
                          );
                        }).toList(),
                      ),
                    );
                  },
                ),
              ),
              const SizedBox(height: 12),
              SizedBox(
                width: double.infinity,
                height: 54,
                child: ElevatedButton(
                  onPressed: canConfirm ? () => _onConfirm(branchId, timezone) : null,
                  style: ElevatedButton.styleFrom(
                    backgroundColor: const Color(0xFF0B132B),
                    disabledBackgroundColor: const Color(0xFFE2E8F0),
                    foregroundColor: Colors.white,
                    disabledForegroundColor: const Color(0xFF64748B),
                    elevation: 0,
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(27),
                    ),
                  ),
                  child: bookingState.isBooking
                      ? const SizedBox(
                          width: 22,
                          height: 22,
                          child: CircularProgressIndicator(
                            strokeWidth: 2.5,
                            color: Colors.white,
                          ),
                        )
                      : const Text(
                          TextConstants.continueButton,
                          style: TextStyle(
                            fontSize: 16,
                            fontWeight: FontWeight.w700,
                          ),
                        ),
                ),
              ),
              const SizedBox(height: 18),
            ],
          ),
        ),
      ),
    );
  }
}

class _BookingSummaryCard extends StatelessWidget {
  final String businessName;
  final String? branchName;
  final List<BranchServiceDto> selectedServices;
  final double? totalPrice;
  final int? totalDurationMinutes;
  final String? timezone;

  const _BookingSummaryCard({
    required this.businessName,
    this.branchName,
    required this.selectedServices,
    this.totalPrice,
    this.totalDurationMinutes,
    this.timezone,
  });

  @override
  Widget build(BuildContext context) {
    final computedPrice = totalPrice ??
        selectedServices.fold<double>(0, (sum, s) => sum + s.price);
    final computedDuration = totalDurationMinutes ??
        selectedServices.fold<int>(0, (sum, s) => sum + s.durationMinutes);
    final priceText = computedPrice == computedPrice.roundToDouble()
        ? computedPrice.toInt().toString()
        : computedPrice.toStringAsFixed(2);

    return Container(
      width: double.infinity,
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: const Color(0xFFE2E8F0)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            branchName != null && branchName!.isNotEmpty
                ? '$businessName • $branchName'
                : businessName,
            style: const TextStyle(
              fontSize: 14,
              fontWeight: FontWeight.w700,
              color: ColorConstants.textHeadline,
            ),
          ),
          const SizedBox(height: 4),
          Text(
            selectedServices.map((s) => s.name).join(' → '),
            style: const TextStyle(
              fontSize: 12,
              color: ColorConstants.textBody,
            ),
          ),
          const SizedBox(height: 6),
          Text(
            '₹$priceText • $computedDuration min',
            style: const TextStyle(
              fontSize: 12,
              fontWeight: FontWeight.w700,
              color: ColorConstants.primaryBlue,
            ),
          ),
        ],
      ),
    );
  }
}
