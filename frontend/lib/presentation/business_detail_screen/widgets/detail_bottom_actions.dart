import 'package:flutter/material.dart';
import '../../../constant/color_constants.dart';
import '../../../constant/dimen_constants.dart';
import '../../../constant/text_constants.dart';
import '../../queue_success_screen/queue_success_screen.dart';
import '../../select_branch_screen/select_branch_screen.dart';

class DetailBottomActions extends StatelessWidget {
  final String? businessId;
  final String? businessName;

  const DetailBottomActions({
    super.key,
    this.businessId,
    this.businessName,
  });

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.symmetric(
        horizontal: DimenConstants.screenHorizontalPadding,
        vertical: DimenConstants.spacingSmall + 2,
      ),
      decoration: BoxDecoration(
        color: ColorConstants.scaffoldBackground,
        border: const Border(
          top: BorderSide(
            color: ColorConstants.subtleBorder,
            width: 1.2,
          ),
        ),
        boxShadow: [
          BoxShadow(
            color: ColorConstants.shadowColor.withValues(alpha: 0.06),
            blurRadius: 10,
            offset: const Offset(0, -3),
          ),
        ],
      ),
      child: SafeArea(
        top: false,
        child: Row(
          children: [
            // "Join Queue" (Navigation placeholder — queue submission deferred to Phase 4)
            Expanded(
              child: SizedBox(
                height: DimenConstants.buttonHeight - 4,
                child: ElevatedButton(
                  onPressed: () {
                    Navigator.of(context).push(
                      MaterialPageRoute(
                        builder: (_) => const QueueSuccessScreen(),
                      ),
                    );
                  },
                  style: ElevatedButton.styleFrom(
                    backgroundColor: ColorConstants.darkButtonBackground,
                    foregroundColor: ColorConstants.textWhite,
                    elevation: 0,
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(
                        DimenConstants.radiusPill,
                      ),
                    ),
                  ),
                  child: const Text(
                    TextConstants.joinQueueButton,
                    style: TextStyle(
                      fontSize: DimenConstants.fontSizeBody,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                ),
              ),
            ),

            const SizedBox(width: DimenConstants.spacingMedium - 2),

            // "Book Appointment" (Navigates with real businessId to SelectBranchScreen)
            Expanded(
              child: SizedBox(
                height: DimenConstants.buttonHeight - 4,
                child: OutlinedButton(
                  onPressed: () {
                    Navigator.of(context).push(
                      MaterialPageRoute(
                        builder: (_) => SelectBranchScreen(
                          businessId: businessId,
                          businessName:
                              businessName ?? TextConstants.sampleBusinessName,
                        ),
                      ),
                    );
                  },
                  style: OutlinedButton.styleFrom(
                    backgroundColor: ColorConstants.scaffoldBackground,
                    side: const BorderSide(
                      color: ColorConstants.primaryBlue,
                      width: 1.5,
                    ),
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(
                        DimenConstants.radiusPill,
                      ),
                    ),
                  ),
                  child: const Text(
                    TextConstants.bookAppointmentButton,
                    style: TextStyle(
                      fontSize: DimenConstants.fontSizeBody,
                      fontWeight: FontWeight.w700,
                      color: ColorConstants.primaryBlue,
                    ),
                  ),
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

