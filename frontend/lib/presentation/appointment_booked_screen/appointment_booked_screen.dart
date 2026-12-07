import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../constant/color_constants.dart';
import '../../constant/text_constants.dart';
import '../../core/utils/branch_time.dart';
import '../../data/models/appointment_models.dart';
import '../appointment_details_screen/appointment_details_screen.dart';
import '../home_screen/home_screen.dart';
import '../home_screen/providers/home_nav_provider.dart';

class AppointmentBookedScreen extends ConsumerWidget {
  final CustomerAppointmentDto? appointment;
  final String? businessName;
  final String? appointmentDateTime;

  const AppointmentBookedScreen({
    super.key,
    this.appointment,
    this.businessName,
    this.appointmentDateTime,
  });

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final appt = appointment;
    final resolvedBusiness = appt != null && appt.branch.business.name.isNotEmpty
        ? '${appt.branch.business.name} • ${appt.branch.name}'
        : (businessName ?? 'Confirmed Appointment');
    final resolvedDateTime = appt != null
        ? BranchTimeHelper.formatShortDateTime(
            appt.scheduledStart,
            appt.branch.timezone,
          )
        : (appointmentDateTime ?? '');

    return Scaffold(
      backgroundColor: ColorConstants.scaffoldBackground,
      body: SafeArea(
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 24),
          child: Column(
            children: [
              const Spacer(flex: 3),
              _buildSuccessIllustration(),
              const SizedBox(height: 32),
              const Text(
                TextConstants.appointmentBookedTitle,
                style: TextStyle(
                  fontSize: 24,
                  fontWeight: FontWeight.w800,
                  color: ColorConstants.textHeadline,
                  letterSpacing: -0.5,
                ),
                textAlign: TextAlign.center,
              ),
              const SizedBox(height: 10),
              Text(
                appt != null
                    ? 'Booking #${appt.bookingNumber}'
                    : TextConstants.appointmentBookedSubtitle,
                style: TextStyle(
                  fontSize: 14,
                  fontWeight: appt != null ? FontWeight.w700 : FontWeight.w500,
                  color: appt != null
                      ? ColorConstants.primaryBlue
                      : const Color(0xFF64748B),
                  height: 1.45,
                ),
                textAlign: TextAlign.center,
              ),
              const SizedBox(height: 28),
              Container(
                padding: const EdgeInsets.all(16),
                decoration: BoxDecoration(
                  color: Colors.white,
                  borderRadius: BorderRadius.circular(16),
                  border: Border.all(
                    color: const Color(0xFFE2E8F0),
                    width: 1.1,
                  ),
                  boxShadow: const [
                    BoxShadow(
                      color: Color(0x060F172A),
                      blurRadius: 10,
                      offset: Offset(0, 3),
                    ),
                  ],
                ),
                child: Row(
                  children: [
                    Container(
                      width: 44,
                      height: 44,
                      decoration: const BoxDecoration(
                        color: Color(0xFFEFF6FF),
                        shape: BoxShape.circle,
                      ),
                      child: const Center(
                        child: Icon(
                          Icons.local_hospital_rounded,
                          color: ColorConstants.primaryBlue,
                          size: 22,
                        ),
                      ),
                    ),
                    const SizedBox(width: 14),
                    Expanded(
                      child: Column(
                        crossAxisAlignment: CrossAxisAlignment.start,
                        children: [
                          Text(
                            resolvedBusiness,
                            style: const TextStyle(
                              fontSize: 15,
                              fontWeight: FontWeight.w700,
                              color: ColorConstants.textHeadline,
                            ),
                          ),
                          if (resolvedDateTime.isNotEmpty) ...[
                            const SizedBox(height: 4),
                            Text(
                              resolvedDateTime,
                              style: const TextStyle(
                                fontSize: 13,
                                fontWeight: FontWeight.w500,
                                color: Color(0xFF64748B),
                              ),
                            ),
                          ],
                          if (appt != null && appt.services.isNotEmpty) ...[
                            const SizedBox(height: 3),
                            Text(
                              appt.servicesTitle,
                              style: const TextStyle(
                                fontSize: 12,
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
                      size: 20,
                    ),
                  ],
                ),
              ),
              const Spacer(flex: 3),
              SizedBox(
                width: double.infinity,
                height: 54,
                child: ElevatedButton(
                  onPressed: () {
                    if (appt != null && appt.id.isNotEmpty) {
                      Navigator.of(context).pushReplacement(
                        MaterialPageRoute(
                          builder: (_) =>
                              AppointmentDetailsScreen(appointmentId: appt.id),
                        ),
                      );
                    } else {
                      ref
                          .read(homeNavProvider.notifier)
                          .selectTab(HomeNavTab.activity);
                      Navigator.of(context).pushAndRemoveUntil(
                        MaterialPageRoute(builder: (_) => const HomeScreen()),
                        (route) => false,
                      );
                    }
                  },
                  style: ElevatedButton.styleFrom(
                    backgroundColor: const Color(0xFF0B132B),
                    foregroundColor: Colors.white,
                    elevation: 0,
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(27),
                    ),
                  ),
                  child: const Text(
                    TextConstants.viewAppointmentButton,
                    style: TextStyle(
                      fontSize: 16,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                ),
              ),
              const SizedBox(height: 12),
              TextButton(
                onPressed: () {
                  ref.read(homeNavProvider.notifier).selectTab(HomeNavTab.home);
                  Navigator.of(context).pushAndRemoveUntil(
                    MaterialPageRoute(builder: (_) => const HomeScreen()),
                    (route) => false,
                  );
                },
                child: const Text('Back to Home'),
              ),
              const SizedBox(height: 12),
            ],
          ),
        ),
      ),
    );
  }

  Widget _buildSuccessIllustration() {
    return SizedBox(
      width: 170,
      height: 120,
      child: Stack(
        alignment: Alignment.center,
        children: [
          Container(
            width: 150,
            height: 90,
            decoration: BoxDecoration(
              color: const Color(0xFFEFF6FF),
              borderRadius: BorderRadius.circular(45),
            ),
          ),
          Positioned(
            left: 20,
            top: 15,
            child: Container(
              width: 48,
              height: 48,
              decoration: const BoxDecoration(
                color: Color(0xFFEFF6FF),
                shape: BoxShape.circle,
              ),
            ),
          ),
          Positioned(
            right: 22,
            top: 20,
            child: Container(
              width: 42,
              height: 42,
              decoration: const BoxDecoration(
                color: Color(0xFFEFF6FF),
                shape: BoxShape.circle,
              ),
            ),
          ),
          Container(
            width: 68,
            height: 68,
            decoration: BoxDecoration(
              color: const Color(0xFF16A34A),
              shape: BoxShape.circle,
              boxShadow: [
                BoxShadow(
                  color: const Color(0xFF16A34A).withValues(alpha: 0.35),
                  blurRadius: 16,
                  offset: const Offset(0, 6),
                ),
              ],
            ),
            child: const Icon(
              Icons.check_rounded,
              color: Colors.white,
              size: 40,
            ),
          ),
        ],
      ),
    );
  }
}
