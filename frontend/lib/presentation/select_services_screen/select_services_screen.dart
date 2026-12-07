import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../constant/color_constants.dart';
import '../../constant/text_constants.dart';
import '../../core/network/api_exception.dart';
import '../../data/models/home_models.dart';
import '../../data/models/queue_models.dart';
import '../book_appointment_screen/book_appointment_screen.dart';
import '../business_detail_screen/providers/business_detail_provider.dart';
import '../queue_success_screen/queue_success_screen.dart';
import '../queue_tracker_screen/providers/queue_provider.dart';

class SelectServicesScreen extends ConsumerStatefulWidget {
  final String? branchId;
  final String? branchName;
  final String? businessId;
  final String businessName;
  final bool isQueueFlow;

  const SelectServicesScreen({
    super.key,
    this.branchId,
    this.branchName,
    this.businessId,
    this.businessName = TextConstants.sampleBusinessName,
    this.isQueueFlow = false,
  });

  @override
  ConsumerState<SelectServicesScreen> createState() =>
      _SelectServicesScreenState();
}

class _SelectServicesScreenState extends ConsumerState<SelectServicesScreen> {
  // Ordered list of canonical/submission service IDs preserving customer selection sequence.
  final List<String> _appointmentSelectedServiceIds = <String>[];

  void _toggleAppointmentService(String serviceId) {
    setState(() {
      if (_appointmentSelectedServiceIds.contains(serviceId)) {
        _appointmentSelectedServiceIds.remove(serviceId);
      } else {
        _appointmentSelectedServiceIds.add(serviceId);
      }
    });
  }

  @override
  Widget build(BuildContext context) {
    final branchId = widget.branchId;

    if (widget.isQueueFlow && branchId != null && branchId.isNotEmpty) {
      ref.listen<String?>(
        queueSubmissionControllerProvider(branchId).select((s) => s.errorMessage),
        (previous, next) {
          if (next != null && next != previous && context.mounted) {
            ScaffoldMessenger.of(context).showSnackBar(
              SnackBar(
                content: Text(next),
                behavior: SnackBarBehavior.floating,
              ),
            );
          }
        },
      );
    }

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
      ),
      body: SafeArea(
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 20),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.center,
            children: [
              _buildTopGraphic(),
              const SizedBox(height: 16),
              const Text(
                TextConstants.selectServicesTitle,
                style: TextStyle(
                  fontSize: 22,
                  fontWeight: FontWeight.w800,
                  color: ColorConstants.textHeadline,
                  letterSpacing: -0.5,
                ),
                textAlign: TextAlign.center,
              ),
              const SizedBox(height: 6),
              Text(
                widget.isQueueFlow
                    ? 'Choose service(s) for the queue'
                    : TextConstants.selectServicesSubtitle,
                style: const TextStyle(
                  fontSize: 14,
                  fontWeight: FontWeight.w500,
                  color: Color(0xFF64748B),
                ),
                textAlign: TextAlign.center,
              ),
              const SizedBox(height: 20),
              Expanded(
                child: branchId == null || branchId.isEmpty
                    ? const Center(
                        child: Text(
                          'Please select a branch first.',
                          style: TextStyle(color: ColorConstants.textBody),
                        ),
                      )
                    : (widget.isQueueFlow
                        ? _buildQueueServicesBody(branchId)
                        : _buildAppointmentServicesBody(branchId)),
              ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _buildAppointmentServicesBody(String branchId) {
    final servicesAsync = ref.watch(branchServicesProvider(branchId));

    return servicesAsync.when(
      loading: () => const Center(child: CircularProgressIndicator()),
      error: (error, _) => _buildRetryError(
        error is ApiException ? error.message : 'Unable to load services.',
        () => ref.invalidate(branchServicesProvider(branchId)),
      ),
      data: (page) {
        final services = page.items;
        if (services.isEmpty) {
          return const Center(
            child: Text(
              'No services available at this branch.',
              style: TextStyle(color: ColorConstants.textBody),
            ),
          );
        }

        final bySubmissionId = <String, BranchServiceDto>{
          for (final s in services) s.submissionServiceId: s,
        };
        final selectedOrdered = _appointmentSelectedServiceIds
            .map((id) => bySubmissionId[id])
            .whereType<BranchServiceDto>()
            .toList();
        final count = selectedOrdered.length;

        return Column(
          children: [
            Expanded(
              child: ListView.builder(
                physics: const BouncingScrollPhysics(),
                itemCount: services.length,
                itemBuilder: (context, index) {
                  final item = services[index];
                  final selectionKey = item.submissionServiceId;
                  final isSelected =
                      _appointmentSelectedServiceIds.contains(selectionKey);
                  final canSelect = item.appointmentEnabled;
                  return _buildServiceTile(
                    item: item,
                    isSelected: isSelected,
                    canSelect: canSelect,
                    isSingleSelect: false,
                    unavailableLabel:
                        canSelect ? null : 'Not available for appointments',
                    onTap: canSelect
                        ? () => _toggleAppointmentService(selectionKey)
                        : null,
                  );
                },
              ),
            ),
            SizedBox(
              width: double.infinity,
              height: 54,
              child: ElevatedButton(
                onPressed: count == 0
                    ? null
                    : () {
                        Navigator.of(context).push(
                          MaterialPageRoute(
                            builder: (_) => BookAppointmentScreen(
                              branchId: branchId,
                              branchName: widget.branchName,
                              businessId: widget.businessId,
                              businessName: widget.businessName,
                              selectedServices: selectedOrdered,
                            ),
                          ),
                        );
                      },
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
                child: Text(
                  '${TextConstants.continueButton} ($count Selected)',
                  style: const TextStyle(
                    fontSize: 16,
                    fontWeight: FontWeight.w700,
                  ),
                ),
              ),
            ),
            const SizedBox(height: 18),
          ],
        );
      },
    );
  }

  Widget _buildQueueServicesBody(String branchId) {
    final servicesAsync = ref.watch(branchServicesProvider(branchId));
    final queueInfoAsync = ref.watch(branchQueueInfoProvider(branchId));
    final submissionState =
        ref.watch(queueSubmissionControllerProvider(branchId));

    if (servicesAsync.isLoading || queueInfoAsync.isLoading) {
      return const Center(child: CircularProgressIndicator());
    }

    if (servicesAsync.hasError) {
      final err = servicesAsync.error;
      return _buildRetryError(
        err is ApiException ? err.message : 'Unable to load branch services.',
        () => ref.invalidate(branchServicesProvider(branchId)),
      );
    }

    if (queueInfoAsync.hasError) {
      final err = queueInfoAsync.error;
      return _buildRetryError(
        err is ApiException ? err.message : 'Unable to load queue availability.',
        () => ref.invalidate(branchQueueInfoProvider(branchId)),
      );
    }

    final services = servicesAsync.valueOrNull?.items ?? const <BranchServiceDto>[];
    final queueInfo = queueInfoAsync.valueOrNull;
    if (services.isEmpty || queueInfo == null) {
      return const Center(
        child: Text(
          'No queue services available at this branch.',
          style: TextStyle(color: ColorConstants.textBody),
        ),
      );
    }

    final isTaskModel = queueInfo.branch.isTaskModel;
    final canSubmitIntake = queueInfo.isAcceptingRequests;

    final publicById = <String, PublicQueueServiceDto>{
      for (final svc in queueInfo.services) svc.id: svc,
    };

    final selectedCount = submissionState.selectedServiceIds.length;
    final isSelectionValid =
        isTaskModel ? selectedCount == 1 : selectedCount >= 1;
    final canPressSubmit =
        canSubmitIntake && isSelectionValid && !submissionState.isSubmitting;

    return Column(
      children: [
        _QueueIntakeBanner(
          info: queueInfo,
          isTaskModel: isTaskModel,
        ),
        if (submissionState.errorMessage != null) ...[
          const SizedBox(height: 10),
          Container(
            width: double.infinity,
            padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
            decoration: BoxDecoration(
              color: const Color(0xFFFEF2F2),
              borderRadius: BorderRadius.circular(12),
              border: Border.all(color: const Color(0xFFFECACA)),
            ),
            child: Text(
              submissionState.errorMessage!,
              style: const TextStyle(
                fontSize: 13,
                fontWeight: FontWeight.w500,
                color: Color(0xFFB91C1C),
              ),
            ),
          ),
        ],
        const SizedBox(height: 12),
        Expanded(
          child: ListView.builder(
            physics: const BouncingScrollPhysics(),
            itemCount: services.length,
            itemBuilder: (context, index) {
              final item = services[index];
              final publicMeta = publicById[item.id];
              final submissionId = (publicMeta?.branchServiceId != null &&
                      publicMeta!.branchServiceId!.isNotEmpty)
                  ? publicMeta.branchServiceId!
                  : item.submissionServiceId;
              final serviceEligible = item.queueEnabled &&
                  (publicMeta == null || publicMeta.acceptsNewRequests);
              final canSelect = canSubmitIntake &&
                  serviceEligible &&
                  !submissionState.isSubmitting;
              final isSelected =
                  submissionState.selectedServiceIds.contains(submissionId);

              String? unavailableLabel;
              if (!item.queueEnabled) {
                unavailableLabel = 'Not available for queue';
              } else if (publicMeta != null && !publicMeta.acceptsNewRequests) {
                unavailableLabel = !queueInfo.isAcceptingRequests
                    ? queueInfo.availabilityLabel
                    : 'Queue unavailable for this service';
              }

              return _buildServiceTile(
                item: item,
                isSelected: isSelected,
                canSelect: canSelect,
                isSingleSelect: isTaskModel,
                unavailableLabel: unavailableLabel,
                onTap: canSelect
                    ? () {
                        ref
                            .read(queueSubmissionControllerProvider(branchId)
                                .notifier)
                            .toggleService(
                              submissionId,
                              isTaskModel: isTaskModel,
                            );
                      }
                    : null,
              );
            },
          ),
        ),
        SizedBox(
          width: double.infinity,
          height: 54,
          child: ElevatedButton(
            onPressed:
                canPressSubmit ? () => _submitQueue(branchId, isTaskModel) : null,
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
            child: submissionState.isSubmitting
                ? const SizedBox(
                    width: 22,
                    height: 22,
                    child: CircularProgressIndicator(
                      strokeWidth: 2.5,
                      color: Colors.white,
                    ),
                  )
                : Text(
                    !canSubmitIntake
                        ? queueInfo.availabilityLabel
                        : '${TextConstants.joinQueueButton} ($selectedCount Selected)',
                    style: const TextStyle(
                      fontSize: 16,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
          ),
        ),
        const SizedBox(height: 18),
      ],
    );
  }

  Future<void> _submitQueue(String branchId, bool isTaskModel) async {
    final result = await ref
        .read(queueSubmissionControllerProvider(branchId).notifier)
        .submit(isTaskModel: isTaskModel);
    if (result == null || !mounted) return;

    Navigator.of(context).pushReplacement(
      MaterialPageRoute(
        builder: (_) => QueueSuccessScreen(
          entryId: result.id,
          status: result.status,
          entryType: result.entryType,
          tokenDisplay: result.tokenDisplay,
          branchName: widget.branchName,
          businessName: widget.businessName,
          services: result.services,
        ),
      ),
    );
  }

  Widget _buildRetryError(String message, VoidCallback onRetry) {
    return Center(
      child: Column(
        mainAxisSize: MainAxisSize.min,
        children: [
          Text(
            message,
            textAlign: TextAlign.center,
            style: const TextStyle(color: ColorConstants.textBody),
          ),
          const SizedBox(height: 12),
          ElevatedButton(
            onPressed: onRetry,
            child: const Text('Retry'),
          ),
        ],
      ),
    );
  }

  Widget _buildServiceTile({
    required BranchServiceDto item,
    required bool isSelected,
    required bool canSelect,
    required bool isSingleSelect,
    String? unavailableLabel,
    VoidCallback? onTap,
  }) {
    return InkWell(
      onTap: onTap,
      borderRadius: BorderRadius.circular(14),
      child: Opacity(
        opacity: canSelect ? 1.0 : 0.55,
        child: Container(
          margin: const EdgeInsets.only(bottom: 12),
          padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 14),
          decoration: BoxDecoration(
            color: Colors.white,
            borderRadius: BorderRadius.circular(14),
            border: Border.all(
              color: isSelected
                  ? ColorConstants.primaryBlue
                  : const Color(0xFFE2E8F0),
              width: isSelected ? 1.5 : 1.0,
            ),
            boxShadow: const [
              BoxShadow(
                color: Color(0x060F172A),
                blurRadius: 8,
                offset: Offset(0, 2),
              ),
            ],
          ),
          child: Row(
            children: [
              Container(
                width: 36,
                height: 36,
                decoration: BoxDecoration(
                  color: isSelected
                      ? const Color(0xFFEFF6FF)
                      : const Color(0xFFF8FAFC),
                  borderRadius: BorderRadius.circular(10),
                ),
                child: Icon(
                  Icons.medical_services_outlined,
                  color: isSelected
                      ? ColorConstants.primaryBlue
                      : const Color(0xFF64748B),
                  size: 20,
                ),
              ),
              const SizedBox(width: 14),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  children: [
                    Text(
                      item.name,
                      style: TextStyle(
                        fontSize: 15,
                        fontWeight:
                            isSelected ? FontWeight.w700 : FontWeight.w500,
                        color: ColorConstants.textHeadline,
                      ),
                    ),
                    const SizedBox(height: 2),
                    Text(
                      item.formatPriceAndDuration(),
                      style: const TextStyle(
                        fontSize: 12,
                        color: Color(0xFF64748B),
                      ),
                    ),
                    if (unavailableLabel != null) ...[
                      const SizedBox(height: 3),
                      Text(
                        unavailableLabel,
                        style: const TextStyle(
                          fontSize: 11,
                          fontWeight: FontWeight.w600,
                          color: Color(0xFFB45309),
                        ),
                      ),
                    ],
                  ],
                ),
              ),
              Container(
                width: 22,
                height: 22,
                decoration: BoxDecoration(
                  color: isSelected
                      ? ColorConstants.primaryBlue
                      : Colors.transparent,
                  borderRadius: BorderRadius.circular(isSingleSelect ? 11 : 6),
                  border: Border.all(
                    color: isSelected
                        ? ColorConstants.primaryBlue
                        : const Color(0xFFCBD5E1),
                    width: 1.5,
                  ),
                ),
                child: isSelected
                    ? Icon(
                        isSingleSelect ? Icons.circle : Icons.check,
                        color: Colors.white,
                        size: isSingleSelect ? 10 : 15,
                      )
                    : null,
              ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _buildTopGraphic() {
    return Container(
      width: 58,
      height: 48,
      decoration: BoxDecoration(
        color: const Color(0xFFEFF6FF),
        borderRadius: BorderRadius.circular(16),
      ),
      child: const Center(
        child: Icon(
          Icons.medical_services_rounded,
          color: ColorConstants.primaryBlue,
          size: 26,
        ),
      ),
    );
  }
}

class _QueueIntakeBanner extends StatelessWidget {
  final BranchQueueInfoDto info;
  final bool isTaskModel;

  const _QueueIntakeBanner({
    required this.info,
    required this.isTaskModel,
  });

  @override
  Widget build(BuildContext context) {
    final isOpen = info.isAcceptingRequests;
    return Container(
      width: double.infinity,
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: isOpen ? const Color(0xFFEFF6FF) : const Color(0xFFFFF7ED),
        borderRadius: BorderRadius.circular(14),
        border: Border.all(
          color: isOpen ? const Color(0xFFBFDBFE) : const Color(0xFFFED7AA),
        ),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Icon(
                isOpen ? Icons.groups_rounded : Icons.pause_circle_outline,
                size: 18,
                color: isOpen
                    ? ColorConstants.primaryBlue
                    : const Color(0xFFC2410C),
              ),
              const SizedBox(width: 8),
              Expanded(
                child: Text(
                  '${info.availabilityLabel} • ${isTaskModel ? 'TASK (Single Service)' : 'VISIT (Multi-Service)'}',
                  style: TextStyle(
                    fontSize: 13,
                    fontWeight: FontWeight.w700,
                    color: isOpen
                        ? ColorConstants.primaryBlue
                        : const Color(0xFFC2410C),
                  ),
                ),
              ),
            ],
          ),
          const SizedBox(height: 4),
          Text(
            info.availabilityDescription,
            style: const TextStyle(
              fontSize: 12,
              color: ColorConstants.textHeadline,
            ),
          ),
        ],
      ),
    );
  }
}
