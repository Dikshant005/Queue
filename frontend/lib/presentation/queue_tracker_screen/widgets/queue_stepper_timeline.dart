import 'package:flutter/material.dart';
import '../../../constant/color_constants.dart';
import '../../../data/models/queue_models.dart';

class QueueStepperTimeline extends StatelessWidget {
  final CustomerQueueEntryDto entry;

  const QueueStepperTimeline({
    super.key,
    required this.entry,
  });

  @override
  Widget build(BuildContext context) {
    if (entry.status == QueueEntryStatus.cancelled ||
        entry.status == QueueEntryStatus.declined ||
        entry.status == QueueEntryStatus.noShow) {
      return Padding(
        padding: const EdgeInsets.symmetric(horizontal: 24),
        child: Container(
          width: double.infinity,
          padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 10),
          decoration: BoxDecoration(
            color: const Color(0xFFFEF2F2),
            borderRadius: BorderRadius.circular(12),
            border: Border.all(color: const Color(0xFFFECACA)),
          ),
          child: Text(
            'Status: ${entry.status.displayLabel}',
            textAlign: TextAlign.center,
            style: const TextStyle(
              fontSize: 13,
              fontWeight: FontWeight.w700,
              color: Color(0xFFB91C1C),
            ),
          ),
        ),
      );
    }

    final currentStep = _stepIndex(entry.status);
    const steps = ['Requested', 'Waiting', 'Called / Ready', 'In Service'];

    return Padding(
      padding: const EdgeInsets.symmetric(horizontal: 24),
      child: Column(
        children: [
          Row(
            children: [
              _buildStepNode(index: 0, currentStep: currentStep),
              _buildConnectingLine(isDone: currentStep >= 1),
              _buildStepNode(index: 1, currentStep: currentStep),
              _buildConnectingLine(isDone: currentStep >= 2),
              _buildStepNode(index: 2, currentStep: currentStep),
              _buildConnectingLine(isDone: currentStep >= 3),
              _buildStepNode(index: 3, currentStep: currentStep),
            ],
          ),
          const SizedBox(height: 8),
          Row(
            mainAxisAlignment: MainAxisAlignment.spaceBetween,
            children: List.generate(steps.length, (index) {
              return SizedBox(
                width: 72,
                child: Text(
                  steps[index],
                  textAlign: TextAlign.center,
                  style: TextStyle(
                    fontSize: 11,
                    fontWeight: index <= currentStep
                        ? FontWeight.w700
                        : FontWeight.w500,
                    color: index <= currentStep
                        ? ColorConstants.textHeadline
                        : ColorConstants.textBody,
                  ),
                ),
              );
            }),
          ),
        ],
      ),
    );
  }

  int _stepIndex(QueueEntryStatus status) {
    switch (status) {
      case QueueEntryStatus.pendingApproval:
        return 0;
      case QueueEntryStatus.waiting:
        return 1;
      case QueueEntryStatus.called:
      case QueueEntryStatus.readyForService:
        return 2;
      case QueueEntryStatus.inService:
      case QueueEntryStatus.completed:
        return 3;
      default:
        return 0;
    }
  }

  Widget _buildStepNode({required int index, required int currentStep}) {
    final isCompletedOrActive = index <= currentStep;

    if (isCompletedOrActive) {
      return Container(
        width: 26,
        height: 26,
        decoration: const BoxDecoration(
          color: ColorConstants.primaryBlue,
          shape: BoxShape.circle,
        ),
        child: const Icon(
          Icons.check_rounded,
          color: Colors.white,
          size: 15,
        ),
      );
    }

    return Container(
      width: 26,
      height: 26,
      decoration: BoxDecoration(
        color: Colors.white,
        shape: BoxShape.circle,
        border: Border.all(
          color: ColorConstants.primaryBlue,
          width: 2,
        ),
      ),
    );
  }

  Widget _buildConnectingLine({required bool isDone}) {
    return Expanded(
      child: Container(
        height: 2.5,
        color: isDone ? ColorConstants.primaryBlue : const Color(0xFFDBEAFE),
      ),
    );
  }
}
