import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../constant/color_constants.dart';
import '../../constant/text_constants.dart';
import '../../core/network/api_exception.dart';
import '../../core/utils/branch_time.dart';
import '../../data/models/appointment_models.dart';
import '../book_appointment_screen/providers/appointment_provider.dart';

class RescheduleAppointmentScreen extends ConsumerStatefulWidget {
  final CustomerAppointmentDto? appointment;

  const RescheduleAppointmentScreen({
    super.key,
    this.appointment,
  });

  @override
  ConsumerState<RescheduleAppointmentScreen> createState() =>
      _RescheduleAppointmentScreenState();
}

class _RescheduleAppointmentScreenState
    extends ConsumerState<RescheduleAppointmentScreen> {
  late String _selectedDate;
  late List<String> _dateOptions;
  String? _knownTimezone;
  AppointmentSlotDto? _selectedSlot;

  @override
  void initState() {
    super.initState();
    final initialTz = widget.appointment?.branch.timezone;
    _knownTimezone = initialTz;
    _dateOptions = BranchTimeHelper.buildAdvanceCalendarDates(
      branchTimezone: initialTz,
      maxAdvanceBookingDays: 14,
    );
    _selectedDate = _dateOptions.first;
  }

  void _syncWindow(AppointmentAvailabilityDto availability) {
    final tz = availability.branch.timezone;
    final recomputed = BranchTimeHelper.buildAdvanceCalendarDates(
      branchTimezone: tz,
      maxAdvanceBookingDays: availability.branch.maxAdvanceBookingDays,
    );
    if (_knownTimezone == tz && recomputed.length == _dateOptions.length) {
      return;
    }
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      setState(() {
        _knownTimezone = tz;
        _dateOptions = recomputed;
        if (!_dateOptions.contains(_selectedDate)) {
          _selectedDate = _dateOptions.first;
          _selectedSlot = null;
        }
      });
    });
  }

  Future<void> _onConfirm(
    CustomerAppointmentDto appointment,
    String? branchTimezone,
  ) async {
    final slot = _selectedSlot;
    if (slot == null) return;

    final updated = await ref
        .read(appointmentDetailProvider(appointment.id).notifier)
        .reschedule(
          scheduledStartUtc: slot.scheduledStart,
          branchTimezone: branchTimezone,
        );
    if (!mounted) return;

    if (updated == null) {
      // Refresh slots cleanly since failure could be SLOT_UNAVAILABLE; never assume old slot stayed held.
      ref.invalidate(
        appointmentSlotsProvider(
          SlotQueryKey(
            branchId: appointment.branch.id,
            date: _selectedDate,
            branchServiceIds: appointment.orderedBranchServiceIds,
          ),
        ),
      );
      setState(() => _selectedSlot = null);
      return;
    }

    final formatted = BranchTimeHelper.formatShortDateTime(
      updated.scheduledStart,
      updated.branch.timezone ?? branchTimezone,
    );
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
        content: Text('Appointment rescheduled to $formatted'),
        behavior: SnackBarBehavior.floating,
        duration: const Duration(seconds: 2),
      ),
    );
    Navigator.of(context).pop();
  }

  @override
  Widget build(BuildContext context) {
    final appt = widget.appointment;
    if (appt == null || appt.orderedBranchServiceIds.isEmpty) {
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
            TextConstants.rescheduleTitle,
            style: TextStyle(
              fontSize: 18,
              fontWeight: FontWeight.w800,
              color: ColorConstants.textHeadline,
            ),
          ),
        ),
        body: const Center(
          child: Text(
            'Appointment details are required to reschedule.',
            style: TextStyle(color: ColorConstants.textBody),
          ),
        ),
      );
    }

    final slotKey = SlotQueryKey(
      branchId: appt.branch.id,
      date: _selectedDate,
      branchServiceIds: appt.orderedBranchServiceIds,
    );
    final slotsAsync = ref.watch(appointmentSlotsProvider(slotKey));
    final detailState = ref.watch(appointmentDetailProvider(appt.id));

    ref.listen<AsyncValue<AppointmentAvailabilityDto>>(
      appointmentSlotsProvider(slotKey),
      (previous, next) {
        final data = next.valueOrNull;
        if (data != null) {
          _syncWindow(data);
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

    final loaded = slotsAsync.valueOrNull;
    final tz = loaded?.branch.timezone ?? _knownTimezone;
    final canConfirm = _selectedSlot != null &&
        loaded != null &&
        loaded.slots.any((s) => s.scheduledStart == _selectedSlot!.scheduledStart) &&
        !detailState.isMutating &&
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
          TextConstants.rescheduleTitle,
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
              const SizedBox(height: 12),
              Container(
                padding: const EdgeInsets.all(12),
                decoration: BoxDecoration(
                  color: Colors.white,
                  borderRadius: BorderRadius.circular(16),
                  border: Border.all(
                    color: const Color(0xFFE2E8F0),
                    width: 1,
                  ),
                ),
                child: Row(
                  children: [
                    Container(
                      width: 52,
                      height: 52,
                      decoration: BoxDecoration(
                        color: const Color(0xFFEFF6FF),
                        borderRadius: BorderRadius.circular(10),
                      ),
                      child: const Icon(
                        Icons.local_hospital_rounded,
                        color: ColorConstants.primaryBlue,
                      ),
                    ),
                    const SizedBox(width: 14),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            appt.branch.business.name,
                            style: const TextStyle(
                              fontSize: 15,
                              fontWeight: FontWeight.w700,
                              color: ColorConstants.textHeadline,
                            ),
                          ),
                          const SizedBox(height: 2),
                          Text(
                            appt.servicesTitle,
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: const TextStyle(
                              fontSize: 12,
                              fontWeight: FontWeight.w600,
                              color: ColorConstants.primaryBlue,
                            ),
                          ),
                          const SizedBox(height: 2),
                          Text(
                            '${appt.branch.name} • ${appt.branch.formatLocation()}',
                            maxLines: 1,
                            overflow: TextOverflow.ellipsis,
                            style: const TextStyle(
                              fontSize: 12,
                              fontWeight: FontWeight.w500,
                              color: Color(0xFF64748B),
                            ),
                          ),
                        ],
                      ),
                    ),
                  ],
                ),
              ),
              if (detailState.mutationError != null) ...[
                const SizedBox(height: 12),
                Container(
                  width: double.infinity,
                  padding: const EdgeInsets.all(12),
                  decoration: BoxDecoration(
                    color: const Color(0xFFFEF2F2),
                    borderRadius: BorderRadius.circular(12),
                    border: Border.all(color: const Color(0xFFFECACA)),
                  ),
                  child: Text(
                    detailState.mutationError!,
                    style: const TextStyle(
                      fontSize: 13,
                      fontWeight: FontWeight.w500,
                      color: Color(0xFFB91C1C),
                    ),
                  ),
                ),
              ],
              const SizedBox(height: 20),
              const Text(
                TextConstants.selectDateTitle,
                style: TextStyle(
                  fontSize: 15,
                  fontWeight: FontWeight.w800,
                  color: ColorConstants.textHeadline,
                ),
              ),
              const SizedBox(height: 12),
              SizedBox(
                height: 84,
                child: ListView.separated(
                  scrollDirection: Axis.horizontal,
                  itemCount: _dateOptions.length,
                  separatorBuilder: (_, index) => const SizedBox(width: 10),
                  itemBuilder: (context, index) {
                    final dateStr = _dateOptions[index];
                    final parts = BranchTimeHelper.parseCalendarParts(dateStr);
                    final isSelected = dateStr == _selectedDate;

                    return GestureDetector(
                      onTap: detailState.isMutating
                          ? null
                          : () => setState(() {
                                _selectedDate = dateStr;
                                _selectedSlot = null;
                              }),
                      child: AnimatedContainer(
                        duration: const Duration(milliseconds: 180),
                        width: 60,
                        padding: const EdgeInsets.symmetric(vertical: 6),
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
                                fontWeight: FontWeight.w500,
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
                      fontSize: 15,
                      fontWeight: FontWeight.w800,
                      color: ColorConstants.textHeadline,
                    ),
                  ),
                  if (tz != null && tz.isNotEmpty)
                    Text(
                      tz,
                      style: const TextStyle(
                        fontSize: 11,
                        fontWeight: FontWeight.w600,
                        color: ColorConstants.textLight,
                      ),
                    ),
                ],
              ),
              const SizedBox(height: 12),
              Expanded(
                child: slotsAsync.when(
                  loading: () =>
                      const Center(child: CircularProgressIndicator()),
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
                            style: const TextStyle(
                                color: ColorConstants.textBody),
                          ),
                          const SizedBox(height: 12),
                          ElevatedButton(
                            onPressed: () =>
                                ref.invalidate(appointmentSlotsProvider(slotKey)),
                            child: const Text('Retry'),
                          ),
                        ],
                      ),
                    );
                  },
                  data: (availability) {
                    if (availability.slots.isEmpty) {
                      return const Center(
                        child: Text(
                          'No available slots on this date.',
                          textAlign: TextAlign.center,
                          style: TextStyle(color: ColorConstants.textBody),
                        ),
                      );
                    }

                    return ListView.builder(
                      physics: const BouncingScrollPhysics(),
                      itemCount: availability.slots.length,
                      itemBuilder: (context, index) {
                        final slot = availability.slots[index];
                        final isSelected = _selectedSlot?.scheduledStart ==
                            slot.scheduledStart;
                        final label = BranchTimeHelper.formatTimeRange(
                          slot.scheduledStart,
                          slot.scheduledEnd,
                          availability.branch.timezone,
                        );

                        return GestureDetector(
                          onTap: detailState.isMutating
                              ? null
                              : () => setState(() => _selectedSlot = slot),
                          child: Container(
                            margin: const EdgeInsets.only(bottom: 10),
                            padding: const EdgeInsets.symmetric(
                              horizontal: 16,
                              vertical: 14,
                            ),
                            decoration: BoxDecoration(
                              color: isSelected
                                  ? const Color(0xFFEFF6FF)
                                  : Colors.white,
                              borderRadius: BorderRadius.circular(14),
                              border: Border.all(
                                color: isSelected
                                    ? ColorConstants.primaryBlue
                                    : const Color(0xFFE2E8F0),
                                width: isSelected ? 1.6 : 1.0,
                              ),
                            ),
                            child: Row(
                              mainAxisAlignment: MainAxisAlignment.spaceBetween,
                              children: [
                                Text(
                                  label,
                                  style: TextStyle(
                                    fontSize: 14,
                                    fontWeight: isSelected
                                        ? FontWeight.w700
                                        : FontWeight.w500,
                                    color: isSelected
                                        ? ColorConstants.primaryBlue
                                        : ColorConstants.textHeadline,
                                  ),
                                ),
                                Container(
                                  width: 20,
                                  height: 20,
                                  decoration: BoxDecoration(
                                    shape: BoxShape.circle,
                                    color: isSelected
                                        ? ColorConstants.primaryBlue
                                        : Colors.transparent,
                                    border: Border.all(
                                      color: isSelected
                                          ? ColorConstants.primaryBlue
                                          : const Color(0xFFCBD5E1),
                                      width: 1.5,
                                    ),
                                  ),
                                  child: isSelected
                                      ? const Icon(
                                          Icons.check,
                                          color: Colors.white,
                                          size: 13,
                                        )
                                      : null,
                                ),
                              ],
                            ),
                          ),
                        );
                      },
                    );
                  },
                ),
              ),
              SizedBox(
                width: double.infinity,
                height: 54,
                child: ElevatedButton(
                  onPressed: canConfirm ? () => _onConfirm(appt, tz) : null,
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
                  child: detailState.isMutating
                      ? const SizedBox(
                          width: 22,
                          height: 22,
                          child: CircularProgressIndicator(
                            strokeWidth: 2.5,
                            color: Colors.white,
                          ),
                        )
                      : const Text(
                          TextConstants.confirmRescheduleButton,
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
