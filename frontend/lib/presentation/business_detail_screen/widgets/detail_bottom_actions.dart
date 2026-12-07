import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../constant/color_constants.dart';
import '../../../constant/dimen_constants.dart';
import '../../../constant/text_constants.dart';
import '../../queue_tracker_screen/providers/queue_provider.dart';
import '../../select_branch_screen/select_branch_screen.dart';
import '../../select_services_screen/select_services_screen.dart';

class DetailBottomActions extends ConsumerWidget {
  final String? businessId;
  final String? businessName;
  final String? branchId;
  final String? branchName;

  const DetailBottomActions({
    super.key,
    this.businessId,
    this.businessName,
    this.branchId,
    this.branchName,
  });

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final queueAsync = (branchId != null && branchId!.isNotEmpty)
        ? ref.watch(branchQueueInfoProvider(branchId!))
        : null;
    final queueInfo = queueAsync?.valueOrNull;
    final canJoinQueue = branchId != null &&
        branchId!.isNotEmpty &&
        (queueInfo?.isAcceptingRequests ?? false);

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
            Expanded(
              child: SizedBox(
                height: DimenConstants.buttonHeight - 4,
                child: ElevatedButton(
                  onPressed: canJoinQueue
                      ? () {
                          Navigator.of(context).push(
                            MaterialPageRoute(
                              builder: (_) => SelectServicesScreen(
                                branchId: branchId,
                                branchName: branchName,
                                businessId: businessId,
                                businessName:
                                    businessName ?? TextConstants.sampleBusinessName,
                                isQueueFlow: true,
                              ),
                            ),
                          );
                        }
                      : null,
                  style: ElevatedButton.styleFrom(
                    backgroundColor: ColorConstants.darkButtonBackground,
                    disabledBackgroundColor: const Color(0xFFE2E8F0),
                    foregroundColor: ColorConstants.textWhite,
                    disabledForegroundColor: const Color(0xFF64748B),
                    elevation: 0,
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(
                        DimenConstants.radiusPill,
                      ),
                    ),
                  ),
                  child: Text(
                    queueAsync?.isLoading == true
                        ? 'Checking Queue...'
                        : (queueInfo != null && !queueInfo.isAcceptingRequests
                            ? 'Queue Closed'
                            : TextConstants.joinQueueButton),
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: const TextStyle(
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
