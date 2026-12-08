import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../constant/color_constants.dart';
import '../../constant/text_constants.dart';
import '../../core/utils/branch_time.dart';
import '../../data/models/appointment_models.dart';
import '../../data/models/support_models.dart';
import '../auth_screens/providers/auth_provider.dart';
import '../book_appointment_screen/providers/appointment_provider.dart';
import '../cancel_appointment_screen/cancel_appointment_screen.dart';
import '../create_support_ticket_screen/create_support_ticket_screen.dart';
import '../rate_review_screen/rate_review_screen.dart';
import '../reschedule_appointment_screen/reschedule_appointment_screen.dart';

class AppointmentDetailsScreen extends ConsumerWidget {
  final String? appointmentId;

  const AppointmentDetailsScreen({
    super.key,
    this.appointmentId,
  });

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final id = appointmentId;
    if (id == null || id.isEmpty) {
      return Scaffold(
        backgroundColor: ColorConstants.scaffoldBackground,
        appBar: _buildAppBar(context),
        body: const Center(
          child: Padding(
            padding: EdgeInsets.symmetric(horizontal: 24),
            child: Text(
              'Select an appointment to view details.',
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
        appBar: _buildAppBar(context),
        body: const Center(
          child: Padding(
            padding: EdgeInsets.symmetric(horizontal: 24),
            child: Text(
              'Please log in to view appointment details.',
              textAlign: TextAlign.center,
              style: TextStyle(color: ColorConstants.textBody),
            ),
          ),
        ),
      );
    }

    final detailState = ref.watch(appointmentDetailProvider(id));

    return Scaffold(
      backgroundColor: ColorConstants.scaffoldBackground,
      appBar: _buildAppBar(
        context,
        onRefresh: () =>
            ref.read(appointmentDetailProvider(id).notifier).loadDetail(
                  forceRefresh: true,
                ),
      ),
      body: SafeArea(
        child: _buildBody(context, ref, id, detailState),
      ),
    );
  }

  AppBar _buildAppBar(
    BuildContext context, {
    VoidCallback? onRefresh,
  }) {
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
        splashRadius: 24,
      ),
      title: const Text(
        TextConstants.appointmentDetailsTitle,
        style: TextStyle(
          fontSize: 18,
          fontWeight: FontWeight.w800,
          color: ColorConstants.textHeadline,
          letterSpacing: -0.4,
        ),
      ),
      centerTitle: false,
      actions: [
        if (onRefresh != null)
          IconButton(
            onPressed: onRefresh,
            icon: const Icon(
              Icons.refresh_rounded,
              color: ColorConstants.textHeadline,
              size: 22,
            ),
            splashRadius: 22,
          ),
        const SizedBox(width: 4),
      ],
    );
  }

  Widget _buildBody(
    BuildContext context,
    WidgetRef ref,
    String id,
    AppointmentDetailState detailState,
  ) {
    if (detailState.isLoading && detailState.appointment == null) {
      return const Center(child: CircularProgressIndicator());
    }

    if (detailState.errorMessage != null && detailState.appointment == null) {
      return Center(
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
                    .read(appointmentDetailProvider(id).notifier)
                    .loadDetail(forceRefresh: true),
                child: const Text('Retry'),
              ),
            ],
          ),
        ),
      );
    }

    final appt = detailState.appointment;
    if (appt == null) {
      return const Center(child: CircularProgressIndicator());
    }

    final tzName = appt.branch.timezone;
    final dateString =
        BranchTimeHelper.formatDateInZone(appt.scheduledStart, tzName);
    final timeString = BranchTimeHelper.formatTimeRange(
      appt.scheduledStart,
      appt.scheduledEnd,
      tzName,
    );
    final bookedOn = appt.createdAt != null
        ? BranchTimeHelper.formatShortDateTime(appt.createdAt!, tzName)
        : null;
    final priceText = appt.totalPrice == appt.totalPrice.roundToDouble()
        ? appt.totalPrice.toInt().toString()
        : appt.totalPrice.toStringAsFixed(2);
    final canMutate = appt.isEligibleForCustomerMutation;

    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 20),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Expanded(
            child: RefreshIndicator(
              onRefresh: () => ref
                  .read(appointmentDetailProvider(id).notifier)
                  .loadDetail(forceRefresh: true),
              child: SingleChildScrollView(
                physics: const AlwaysScrollableScrollPhysics(),
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    const SizedBox(height: 12),
                    _HeroCard(appointment: appt),
                    const SizedBox(height: 20),
                    _buildInfoRow(Icons.calendar_today_rounded, dateString),
                    const SizedBox(height: 12),
                    _buildInfoRow(
                      Icons.access_time_rounded,
                      tzName != null && tzName.isNotEmpty
                          ? '$timeString ($tzName)'
                          : timeString,
                    ),
                    const SizedBox(height: 12),
                    _buildInfoRow(
                      Icons.location_on_outlined,
                      '${appt.branch.name} • ${appt.branch.formatLocation()}',
                    ),
                    if (appt.branch.phone != null) ...[
                      const SizedBox(height: 12),
                      _buildInfoRow(Icons.phone_outlined, appt.branch.phone!),
                    ],
                    if (appt.assignedStaff != null) ...[
                      const SizedBox(height: 12),
                      _buildInfoRow(
                        Icons.person_outline_rounded,
                        appt.assignedStaff!.role != null
                            ? '${appt.assignedStaff!.fullName} (${appt.assignedStaff!.role})'
                            : appt.assignedStaff!.fullName,
                      ),
                    ],
                    const SizedBox(height: 22),
                    const Divider(color: Color(0xFFF1F5F9), height: 1),
                    const SizedBox(height: 16),
                    const Text(
                      TextConstants.bookingDetailsTitle,
                      style: TextStyle(
                        fontSize: 16,
                        fontWeight: FontWeight.w800,
                        color: ColorConstants.textHeadline,
                        letterSpacing: -0.3,
                      ),
                    ),
                    const SizedBox(height: 12),
                    _buildKeyValueRow(
                      TextConstants.bookingIdLabel,
                      appt.bookingNumber,
                    ),
                    const SizedBox(height: 8),
                    _buildKeyValueRow(
                      'Total Duration',
                      '${appt.totalDurationMinutes} min',
                    ),
                    const SizedBox(height: 8),
                    _buildKeyValueRow('Total Price', '₹$priceText'),
                    if (bookedOn != null) ...[
                      const SizedBox(height: 8),
                      _buildKeyValueRow(TextConstants.bookedOnLabel, bookedOn),
                    ],
                    const SizedBox(height: 18),
                    const Text(
                      'Booked Services',
                      style: TextStyle(
                        fontSize: 15,
                        fontWeight: FontWeight.w700,
                        color: ColorConstants.textHeadline,
                      ),
                    ),
                    const SizedBox(height: 10),
                    ...appt.services.map(
                      (svc) => _ServiceSnapshotCard(
                        service: svc,
                        timezone: tzName,
                      ),
                    ),
                    if (appt.status == AppointmentStatus.cancelled) ...[
                      const SizedBox(height: 14),
                      _CancellationInfoBanner(appointment: appt, tzName: tzName),
                    ],
                    if (appt.hasAnyCheckIn) ...[
                      const SizedBox(height: 14),
                      _NoticeBanner(
                        text:
                            'Queue check-in recorded for this appointment. Online cancellation and rescheduling are disabled.',
                      ),
                    ] else if (appt.status == AppointmentStatus.confirmed) ...[
                      const SizedBox(height: 14),
                      const _NoticeBanner(
                        text: TextConstants.arriveEarlyNotice,
                      ),
                    ],
                    const SizedBox(height: 16),
                  ],
                ),
              ),
            ),
          ),
          if (canMutate) ...[
            const SizedBox(height: 12),
            Row(
              children: [
                Expanded(
                  child: SizedBox(
                    height: 52,
                    child: OutlinedButton(
                      onPressed: detailState.isMutating
                          ? null
                          : () {
                              Navigator.of(context).push(
                                MaterialPageRoute(
                                  builder: (_) => RescheduleAppointmentScreen(
                                    appointment: appt,
                                  ),
                                ),
                              );
                            },
                      style: OutlinedButton.styleFrom(
                        side: const BorderSide(
                          color: ColorConstants.primaryBlue,
                          width: 1.5,
                        ),
                        shape: RoundedRectangleBorder(
                          borderRadius: BorderRadius.circular(26),
                        ),
                      ),
                      child: const Text(
                        TextConstants.rescheduleButton,
                        style: TextStyle(
                          fontSize: 15,
                          fontWeight: FontWeight.w700,
                          color: ColorConstants.primaryBlue,
                        ),
                      ),
                    ),
                  ),
                ),
                const SizedBox(width: 14),
                Expanded(
                  child: SizedBox(
                    height: 52,
                    child: ElevatedButton(
                      onPressed: detailState.isMutating
                          ? null
                          : () {
                              Navigator.of(context).push(
                                MaterialPageRoute(
                                  builder: (_) => CancelAppointmentScreen(
                                    appointment: appt,
                                  ),
                                ),
                              );
                            },
                      style: ElevatedButton.styleFrom(
                        backgroundColor: const Color(0xFF0B132B),
                        foregroundColor: Colors.white,
                        elevation: 0,
                        shape: RoundedRectangleBorder(
                          borderRadius: BorderRadius.circular(26),
                        ),
                      ),
                      child: const Text(
                        TextConstants.cancelAppointmentButton,
                        style: TextStyle(
                          fontSize: 14,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                    ),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 18),
          ] else if (appt.status == AppointmentStatus.completed) ...[
            const SizedBox(height: 12),
            Row(
              children: [
                Expanded(
                  child: SizedBox(
                    height: 50,
                    child: OutlinedButton.icon(
                      key: const ValueKey('appt-write-review-btn'),
                      onPressed: () {
                        final seen = <String>{};
                        final options = <ReviewServiceOption>[];
                        for (final svc in appt.services) {
                          if (svc.serviceId.isNotEmpty &&
                              seen.add(svc.serviceId)) {
                            options.add(
                              ReviewServiceOption(
                                id: svc.serviceId,
                                name: svc.name,
                              ),
                            );
                          }
                        }
                        Navigator.of(context).push(
                          MaterialPageRoute(
                            builder: (_) => RateReviewScreen(
                              appointmentId: appt.id,
                              businessId: appt.branch.business.id,
                              clinicName: appt.branch.business.name,
                              serviceOptions: options,
                            ),
                          ),
                        );
                      },
                      icon: const Icon(
                        Icons.rate_review_outlined,
                        color: ColorConstants.primaryBlue,
                        size: 18,
                      ),
                      label: const Text(
                        'Write Review',
                        style: TextStyle(
                          fontSize: 14,
                          fontWeight: FontWeight.w700,
                          color: ColorConstants.primaryBlue,
                        ),
                      ),
                      style: OutlinedButton.styleFrom(
                        side: const BorderSide(
                          color: ColorConstants.primaryBlue,
                          width: 1.5,
                        ),
                        shape: RoundedRectangleBorder(
                          borderRadius: BorderRadius.circular(25),
                        ),
                      ),
                    ),
                  ),
                ),
                const SizedBox(width: 12),
                OutlinedButton.icon(
                  key: const ValueKey('appt-support-btn'),
                  onPressed: () {
                    Navigator.of(context).push(
                      MaterialPageRoute(
                        builder: (_) => CreateSupportTicketScreen(
                          defaultCategory: SupportCategory.appointmentIssue,
                          appointmentId: appt.id,
                          relatedEntityLabel:
                              '${appt.branch.business.name} • #${appt.bookingNumber}',
                        ),
                      ),
                    );
                  },
                  icon: const Icon(Icons.headset_mic_outlined, size: 17),
                  label: const Text('Help'),
                  style: OutlinedButton.styleFrom(
                    foregroundColor: ColorConstants.textHeadline,
                    side: const BorderSide(color: Color(0xFFE2E8F0)),
                    minimumSize: const Size(0, 50),
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(25),
                    ),
                  ),
                ),
              ],
            ),
            const SizedBox(height: 18),
          ] else ...[
            const SizedBox(height: 12),
            SizedBox(
              width: double.infinity,
              height: 46,
              child: OutlinedButton.icon(
                key: const ValueKey('appt-support-btn'),
                onPressed: () {
                  Navigator.of(context).push(
                    MaterialPageRoute(
                      builder: (_) => CreateSupportTicketScreen(
                        defaultCategory: SupportCategory.appointmentIssue,
                        appointmentId: appt.id,
                        relatedEntityLabel:
                            '${appt.branch.business.name} • #${appt.bookingNumber}',
                      ),
                    ),
                  );
                },
                icon: const Icon(Icons.headset_mic_outlined, size: 17),
                label: const Text('Need Help with This Booking?'),
                style: OutlinedButton.styleFrom(
                  foregroundColor: ColorConstants.textHeadline,
                  side: const BorderSide(color: Color(0xFFE2E8F0)),
                  shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(23),
                  ),
                ),
              ),
            ),
            const SizedBox(height: 18),
          ],
        ],
      ),
    );
  }

  Widget _buildKeyValueRow(String label, String value) {
    return Row(
      mainAxisAlignment: MainAxisAlignment.spaceBetween,
      children: [
        Text(
          label,
          style: const TextStyle(
            fontSize: 14,
            fontWeight: FontWeight.w500,
            color: Color(0xFF64748B),
          ),
        ),
        Flexible(
          child: Text(
            value,
            textAlign: TextAlign.end,
            style: const TextStyle(
              fontSize: 14,
              fontWeight: FontWeight.w700,
              color: ColorConstants.textHeadline,
            ),
          ),
        ),
      ],
    );
  }

  Widget _buildInfoRow(IconData icon, String text) {
    return Row(
      children: [
        Icon(
          icon,
          size: 20,
          color: ColorConstants.primaryBlue,
        ),
        const SizedBox(width: 14),
        Expanded(
          child: Text(
            text,
            style: const TextStyle(
              fontSize: 15,
              fontWeight: FontWeight.w600,
              color: ColorConstants.textHeadline,
            ),
          ),
        ),
      ],
    );
  }
}

class _HeroCard extends StatelessWidget {
  final CustomerAppointmentDto appointment;

  const _HeroCard({required this.appointment});

  @override
  Widget build(BuildContext context) {
    final (badgeBg, badgeFg) = switch (appointment.status) {
      AppointmentStatus.confirmed => (
          const Color(0xFFDCFCE7),
          const Color(0xFF16A34A),
        ),
      AppointmentStatus.completed => (
          const Color(0xFFEFF6FF),
          ColorConstants.primaryBlue,
        ),
      AppointmentStatus.cancelled => (
          const Color(0xFFF1F5F9),
          const Color(0xFF475569),
        ),
      AppointmentStatus.noShow => (
          const Color(0xFFFEE2E2),
          const Color(0xFFB91C1C),
        ),
      AppointmentStatus.unknown => (
          const Color(0xFFF1F5F9),
          const Color(0xFF475569),
        ),
    };

    return Container(
      width: double.infinity,
      padding: const EdgeInsets.all(20),
      decoration: BoxDecoration(
        color: const Color(0xFFEFF6FF),
        borderRadius: BorderRadius.circular(20),
      ),
      child: Column(
        children: [
          Align(
            alignment: Alignment.topRight,
            child: Container(
              padding: const EdgeInsets.symmetric(
                horizontal: 10,
                vertical: 4,
              ),
              decoration: BoxDecoration(
                color: badgeBg,
                borderRadius: BorderRadius.circular(12),
              ),
              child: Text(
                appointment.status.displayLabel,
                style: TextStyle(
                  fontSize: 12,
                  fontWeight: FontWeight.w700,
                  color: badgeFg,
                ),
              ),
            ),
          ),
          _buildCalendarIcon(appointment.status),
          const SizedBox(height: 14),
          Text(
            appointment.servicesTitle,
            textAlign: TextAlign.center,
            style: const TextStyle(
              fontSize: 20,
              fontWeight: FontWeight.w800,
              color: ColorConstants.textHeadline,
              letterSpacing: -0.3,
            ),
          ),
          const SizedBox(height: 4),
          Text(
            appointment.branch.business.name,
            style: const TextStyle(
              fontSize: 14,
              fontWeight: FontWeight.w500,
              color: Color(0xFF64748B),
            ),
          ),
        ],
      ),
    );
  }

  Widget _buildCalendarIcon(AppointmentStatus status) {
    final badgeColor = status == AppointmentStatus.cancelled ||
            status == AppointmentStatus.noShow
        ? const Color(0xFFEF4444)
        : const Color(0xFF16A34A);
    final badgeIcon = status == AppointmentStatus.cancelled ||
            status == AppointmentStatus.noShow
        ? Icons.close
        : Icons.check;

    return Container(
      width: 72,
      height: 72,
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(18),
        boxShadow: const [
          BoxShadow(
            color: Color(0x0C1D61F2),
            blurRadius: 10,
            offset: Offset(0, 4),
          ),
        ],
      ),
      child: Center(
        child: Stack(
          alignment: Alignment.center,
          children: [
            const Icon(
              Icons.calendar_month_rounded,
              color: ColorConstants.primaryBlue,
              size: 40,
            ),
            Positioned(
              right: 0,
              bottom: 0,
              child: Container(
                width: 18,
                height: 18,
                decoration: BoxDecoration(
                  color: badgeColor,
                  shape: BoxShape.circle,
                ),
                child: Icon(
                  badgeIcon,
                  color: Colors.white,
                  size: 12,
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _ServiceSnapshotCard extends StatelessWidget {
  final AppointmentServiceDetailDto service;
  final String? timezone;

  const _ServiceSnapshotCard({
    required this.service,
    this.timezone,
  });

  @override
  Widget build(BuildContext context) {
    final priceText = service.price == service.price.roundToDouble()
        ? service.price.toInt().toString()
        : service.price.toStringAsFixed(2);
    final timeRange = (service.scheduledStart != null &&
            service.scheduledEnd != null)
        ? BranchTimeHelper.formatTimeRange(
            service.scheduledStart!,
            service.scheduledEnd!,
            timezone,
          )
        : null;

    return Container(
      margin: const EdgeInsets.only(bottom: 10),
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: const Color(0xFFE2E8F0)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Expanded(
                child: Text(
                  service.name,
                  style: const TextStyle(
                    fontSize: 14,
                    fontWeight: FontWeight.w700,
                    color: ColorConstants.textHeadline,
                  ),
                ),
              ),
              Text(
                '₹$priceText • ${service.durationMinutes} min',
                style: const TextStyle(
                  fontSize: 12,
                  fontWeight: FontWeight.w600,
                  color: ColorConstants.textBody,
                ),
              ),
            ],
          ),
          if (timeRange != null) ...[
            const SizedBox(height: 4),
            Text(
              timeRange,
              style: const TextStyle(
                fontSize: 12,
                color: ColorConstants.textLight,
              ),
            ),
          ],
          if (service.checkIn != null) ...[
            const SizedBox(height: 6),
            Container(
              padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 4),
              decoration: BoxDecoration(
                color: const Color(0xFFEFF6FF),
                borderRadius: BorderRadius.circular(8),
              ),
              child: Text(
                service.checkIn!.token != null &&
                        service.checkIn!.token!.tokenDisplay.isNotEmpty
                    ? 'Queue Check-In • Token ${service.checkIn!.token!.tokenDisplay} (${service.checkIn!.status})'
                    : 'Queue Check-In (${service.checkIn!.status})',
                style: const TextStyle(
                  fontSize: 11,
                  fontWeight: FontWeight.w700,
                  color: ColorConstants.primaryBlue,
                ),
              ),
            ),
          ],
        ],
      ),
    );
  }
}

class _CancellationInfoBanner extends StatelessWidget {
  final CustomerAppointmentDto appointment;
  final String? tzName;

  const _CancellationInfoBanner({
    required this.appointment,
    this.tzName,
  });

  @override
  Widget build(BuildContext context) {
    final cancelledStr = appointment.cancelledAt != null
        ? BranchTimeHelper.formatShortDateTime(appointment.cancelledAt!, tzName)
        : null;
    return Container(
      width: double.infinity,
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: const Color(0xFFFEF2F2),
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: const Color(0xFFFECACA)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            cancelledStr != null ? 'Cancelled on $cancelledStr' : 'Cancelled',
            style: const TextStyle(
              fontSize: 13,
              fontWeight: FontWeight.w700,
              color: Color(0xFFB91C1C),
            ),
          ),
          if (appointment.cancellationReason != null) ...[
            const SizedBox(height: 4),
            Text(
              'Reason: ${appointment.cancellationReason}',
              style: const TextStyle(
                fontSize: 12,
                color: ColorConstants.textHeadline,
              ),
            ),
          ],
          if (appointment.cancellationNotes != null) ...[
            const SizedBox(height: 2),
            Text(
              appointment.cancellationNotes!,
              style: const TextStyle(
                fontSize: 12,
                color: ColorConstants.textBody,
              ),
            ),
          ],
        ],
      ),
    );
  }
}

class _NoticeBanner extends StatelessWidget {
  final String text;

  const _NoticeBanner({required this.text});

  @override
  Widget build(BuildContext context) {
    return Container(
      width: double.infinity,
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: const Color(0xFFEFF6FF),
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: const Color(0xFFDBEAFE), width: 1),
      ),
      child: Row(
        children: [
          Container(
            width: 24,
            height: 24,
            decoration: const BoxDecoration(
              color: ColorConstants.primaryBlue,
              shape: BoxShape.circle,
            ),
            child: const Center(
              child: Icon(
                Icons.info_outline_rounded,
                color: Colors.white,
                size: 16,
              ),
            ),
          ),
          const SizedBox(width: 12),
          Expanded(
            child: Text(
              text,
              style: const TextStyle(
                fontSize: 13,
                fontWeight: FontWeight.w500,
                color: Color(0xFF1E40AF),
                height: 1.3,
              ),
            ),
          ),
        ],
      ),
    );
  }
}
