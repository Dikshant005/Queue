import 'package:flutter/material.dart';
import '../../../constant/text_constants.dart';
import '../../../data/models/home_models.dart';
import '../book_appointment_screen.dart';

/// Delegates modal appointment booking to the canonical [BookAppointmentScreen]
/// so slot fetching, timezone handling, and booking live in one implementation.
class BookAppointmentBottomSheet {
  const BookAppointmentBottomSheet._();

  static Future<void> show(
    BuildContext context, {
    String? branchId,
    String? branchName,
    String? businessId,
    String businessName = TextConstants.sampleBusinessName,
    List<BranchServiceDto> selectedServices = const [],
  }) {
    return Navigator.of(context).push(
      MaterialPageRoute(
        builder: (_) => BookAppointmentScreen(
          branchId: branchId,
          branchName: branchName,
          businessId: businessId,
          businessName: businessName,
          selectedServices: selectedServices,
        ),
      ),
    );
  }
}
