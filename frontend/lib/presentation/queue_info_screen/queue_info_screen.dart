import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../constant/color_constants.dart';
import '../../constant/text_constants.dart';
import '../../core/network/api_exception.dart';
import '../../data/models/queue_models.dart';
import '../queue_tracker_screen/providers/queue_provider.dart';
import '../select_services_screen/select_services_screen.dart';

class QueueInfoScreen extends ConsumerWidget {
  final String? branchId;
  final String? branchName;
  final String? businessId;
  final String? businessName;

  const QueueInfoScreen({
    super.key,
    this.branchId,
    this.branchName,
    this.businessId,
    this.businessName,
  });

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final activeBranchId = branchId;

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
        actions: [
          if (activeBranchId != null && activeBranchId.isNotEmpty)
            IconButton(
              onPressed: () =>
                  ref.invalidate(branchQueueInfoProvider(activeBranchId)),
              icon: const Icon(
                Icons.refresh_rounded,
                size: 24,
                color: ColorConstants.textHeadline,
              ),
            ),
        ],
      ),
      body: SafeArea(
        child: activeBranchId == null || activeBranchId.isEmpty
            ? Padding(
                padding: const EdgeInsets.symmetric(horizontal: 24),
                child: Column(
                  mainAxisAlignment: MainAxisAlignment.center,
                  children: [
                    const Icon(
                      Icons.groups_rounded,
                      color: ColorConstants.primaryBlue,
                      size: 48,
                    ),
                    const SizedBox(height: 16),
                    const Text(
                      TextConstants.queueInfoTitle,
                      style: TextStyle(
                        fontSize: 22,
                        fontWeight: FontWeight.w800,
                        color: ColorConstants.textHeadline,
                      ),
                    ),
                    const SizedBox(height: 8),
                    const Text(
                      'Select a business branch to inspect live queue status.',
                      textAlign: TextAlign.center,
                      style: TextStyle(
                        fontSize: 14,
                        color: ColorConstants.textBody,
                      ),
                    ),
                    const SizedBox(height: 24),
                    SizedBox(
                      width: double.infinity,
                      height: 50,
                      child: ElevatedButton(
                        onPressed: () => Navigator.of(context).pop(),
                        style: ElevatedButton.styleFrom(
                          backgroundColor: const Color(0xFF0B132B),
                          foregroundColor: Colors.white,
                          shape: RoundedRectangleBorder(
                            borderRadius: BorderRadius.circular(25),
                          ),
                        ),
                        child: const Text(TextConstants.goBackButton),
                      ),
                    ),
                  ],
                ),
              )
            : _buildQueueInfoBody(context, ref, activeBranchId),
      ),
    );
  }

  Widget _buildQueueInfoBody(
    BuildContext context,
    WidgetRef ref,
    String branchId,
  ) {
    final queueAsync = ref.watch(branchQueueInfoProvider(branchId));

    return queueAsync.when(
      loading: () => const Center(child: CircularProgressIndicator()),
      error: (error, _) {
        final message = error is ApiException
            ? error.message
            : 'Unable to load branch queue information.';
        return Center(
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 24),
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
                  onPressed: () =>
                      ref.invalidate(branchQueueInfoProvider(branchId)),
                  child: const Text('Retry'),
                ),
              ],
            ),
          ),
        );
      },
      data: (info) {
        final resolvedBusinessName = info.branch.businessName.isNotEmpty
            ? info.branch.businessName
            : (businessName ?? '');
        final resolvedBranchName =
            info.branch.name.isNotEmpty ? info.branch.name : (branchName ?? '');

        return Column(
          children: [
            Expanded(
              child: RefreshIndicator(
                onRefresh: () async {
                  ref.invalidate(branchQueueInfoProvider(branchId));
                  await ref.read(branchQueueInfoProvider(branchId).future);
                },
                child: ListView(
                  physics: const AlwaysScrollableScrollPhysics(),
                  padding: const EdgeInsets.symmetric(horizontal: 24),
                  children: [
                    Center(
                      child: Container(
                        width: 60,
                        height: 50,
                        decoration: BoxDecoration(
                          color: const Color(0xFFEFF6FF),
                          borderRadius: BorderRadius.circular(16),
                        ),
                        child: const Center(
                          child: Icon(
                            Icons.groups_rounded,
                            color: ColorConstants.primaryBlue,
                            size: 28,
                          ),
                        ),
                      ),
                    ),
                    const SizedBox(height: 16),
                    const Text(
                      TextConstants.queueInfoTitle,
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
                      resolvedBranchName.isNotEmpty
                          ? '$resolvedBusinessName • $resolvedBranchName'
                          : resolvedBusinessName,
                      style: const TextStyle(
                        fontSize: 14,
                        fontWeight: FontWeight.w500,
                        color: Color(0xFF64748B),
                      ),
                      textAlign: TextAlign.center,
                    ),
                    const SizedBox(height: 20),

                    // Availability Status Card
                    _AvailabilityBanner(info: info),
                    const SizedBox(height: 20),

                    // Operating Model & Session Info
                    Row(
                      children: [
                        if (info.branch.operatingModel != null)
                          Expanded(
                            child: _InfoTileCard(
                              label: 'Queue Model',
                              value: info.branch.operatingModel!,
                            ),
                          ),
                        if (info.branch.operatingModel != null)
                          const SizedBox(width: 12),
                        Expanded(
                          child: _InfoTileCard(
                            label: 'Session',
                            value: info.hasActiveSession
                                ? info.session!.status
                                    .replaceAll('_', ' ')
                                    .toUpperCase()
                                : 'CLOSED / NONE',
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: 20),

                    // Lanes Section
                    const Text(
                      'Queue Lanes',
                      style: TextStyle(
                        fontSize: 16,
                        fontWeight: FontWeight.w700,
                        color: ColorConstants.textHeadline,
                      ),
                    ),
                    const SizedBox(height: 10),
                    if (info.lanes.isEmpty)
                      const Padding(
                        padding: EdgeInsets.symmetric(vertical: 12),
                        child: Text(
                          'No lanes configured for this branch.',
                          style: TextStyle(color: ColorConstants.textBody),
                        ),
                      )
                    else
                      ...info.lanes.map((lane) => _LaneCard(lane: lane)),

                    const SizedBox(height: 16),
                    const Text(
                      'Service Queue Eligibility',
                      style: TextStyle(
                        fontSize: 16,
                        fontWeight: FontWeight.w700,
                        color: ColorConstants.textHeadline,
                      ),
                    ),
                    const SizedBox(height: 10),
                    if (info.services.isEmpty)
                      const Padding(
                        padding: EdgeInsets.symmetric(vertical: 12),
                        child: Text(
                          'No branch services listed.',
                          style: TextStyle(color: ColorConstants.textBody),
                        ),
                      )
                    else
                      ...info.services.map(
                        (svc) => _ServiceAvailabilityTile(service: svc),
                      ),
                    const SizedBox(height: 20),
                  ],
                ),
              ),
            ),
            Padding(
              padding: const EdgeInsets.fromLTRB(24, 8, 24, 18),
              child: SizedBox(
                width: double.infinity,
                height: 52,
                child: ElevatedButton(
                  onPressed: info.isAcceptingRequests
                      ? () {
                          Navigator.of(context).push(
                            MaterialPageRoute(
                              builder: (_) => SelectServicesScreen(
                                branchId: branchId,
                                branchName: resolvedBranchName,
                                businessId: businessId,
                                businessName: resolvedBusinessName,
                                isQueueFlow: true,
                              ),
                            ),
                          );
                        }
                      : null,
                  style: ElevatedButton.styleFrom(
                    backgroundColor: const Color(0xFF0B132B),
                    disabledBackgroundColor: const Color(0xFFE2E8F0),
                    foregroundColor: Colors.white,
                    disabledForegroundColor: const Color(0xFF64748B),
                    elevation: 0,
                    shape: RoundedRectangleBorder(
                      borderRadius: BorderRadius.circular(26),
                    ),
                  ),
                  child: Text(
                    info.isAcceptingRequests
                        ? TextConstants.joinQueueButton
                        : info.availabilityLabel,
                    style: const TextStyle(
                      fontSize: 15,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                ),
              ),
            ),
          ],
        );
      },
    );
  }
}

class _AvailabilityBanner extends StatelessWidget {
  final BranchQueueInfoDto info;

  const _AvailabilityBanner({required this.info});

  @override
  Widget build(BuildContext context) {
    final isOpen = info.isAcceptingRequests;
    final bgColor =
        isOpen ? const Color(0xFFEFF6FF) : const Color(0xFFFFF7ED);
    final borderColor =
        isOpen ? const Color(0xFFBFDBFE) : const Color(0xFFFED7AA);
    final accentColor =
        isOpen ? ColorConstants.primaryBlue : const Color(0xFFC2410C);

    return Container(
      width: double.infinity,
      padding: const EdgeInsets.all(16),
      decoration: BoxDecoration(
        color: bgColor,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(color: borderColor, width: 1.2),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Icon(
                isOpen ? Icons.check_circle_outline : Icons.info_outline_rounded,
                color: accentColor,
                size: 20,
              ),
              const SizedBox(width: 8),
              Text(
                info.availabilityLabel,
                style: TextStyle(
                  fontSize: 15,
                  fontWeight: FontWeight.w800,
                  color: accentColor,
                ),
              ),
            ],
          ),
          const SizedBox(height: 6),
          Text(
            info.availabilityDescription,
            style: const TextStyle(
              fontSize: 13,
              fontWeight: FontWeight.w500,
              color: ColorConstants.textHeadline,
              height: 1.35,
            ),
          ),
        ],
      ),
    );
  }
}

class _InfoTileCard extends StatelessWidget {
  final String label;
  final String value;

  const _InfoTileCard({
    required this.label,
    required this.value,
  });

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.all(12),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: const Color(0xFFE2E8F0)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Text(
            label,
            style: const TextStyle(
              fontSize: 11,
              fontWeight: FontWeight.w600,
              color: ColorConstants.textLight,
            ),
          ),
          const SizedBox(height: 4),
          Text(
            value,
            style: const TextStyle(
              fontSize: 14,
              fontWeight: FontWeight.w700,
              color: ColorConstants.textHeadline,
            ),
          ),
        ],
      ),
    );
  }
}

class _LaneCard extends StatelessWidget {
  final PublicQueueLaneDto lane;

  const _LaneCard({required this.lane});

  @override
  Widget build(BuildContext context) {
    final serving = lane.currentlyServing.isNotEmpty
        ? lane.currentlyServing.join(', ')
        : 'None';
    final statusLabel = !lane.active
        ? 'Inactive'
        : (lane.paused == true
            ? 'Paused'
            : (lane.acceptsNewRequests ? 'Open' : 'Unavailable'));

    return Container(
      margin: const EdgeInsets.only(bottom: 10),
      padding: const EdgeInsets.all(14),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(14),
        border: Border.all(color: const Color(0xFFE2E8F0)),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: [
          Row(
            children: [
              Expanded(
                child: Text(
                  lane.displayName,
                  style: const TextStyle(
                    fontSize: 15,
                    fontWeight: FontWeight.w700,
                    color: ColorConstants.textHeadline,
                  ),
                ),
              ),
              Container(
                padding:
                    const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
                decoration: BoxDecoration(
                  color: lane.acceptsNewRequests
                      ? const Color(0xFFEFF6FF)
                      : const Color(0xFFF1F5F9),
                  borderRadius: BorderRadius.circular(12),
                ),
                child: Text(
                  statusLabel,
                  style: TextStyle(
                    fontSize: 12,
                    fontWeight: FontWeight.w700,
                    color: lane.acceptsNewRequests
                        ? ColorConstants.primaryBlue
                        : ColorConstants.textBody,
                  ),
                ),
              ),
            ],
          ),
          const SizedBox(height: 8),
          Text(
            'Serving: $serving',
            style: const TextStyle(
              fontSize: 13,
              fontWeight: FontWeight.w600,
              color: ColorConstants.textHeadline,
            ),
          ),
          const SizedBox(height: 4),
          Wrap(
            spacing: 12,
            runSpacing: 4,
            children: [
              if (lane.waitingCount != null)
                Text(
                  'Waiting: ${lane.waitingCount}',
                  style: const TextStyle(
                    fontSize: 12,
                    color: ColorConstants.textBody,
                  ),
                ),
              if (lane.calledCount != null)
                Text(
                  'Called: ${lane.calledCount}',
                  style: const TextStyle(
                    fontSize: 12,
                    color: ColorConstants.textBody,
                  ),
                ),
              if (lane.availableCapacity != null && lane.capacity != null)
                Text(
                  'Spots left: ${lane.availableCapacity}/${lane.capacity}',
                  style: const TextStyle(
                    fontSize: 12,
                    color: ColorConstants.textBody,
                  ),
                ),
            ],
          ),
        ],
      ),
    );
  }
}

class _ServiceAvailabilityTile extends StatelessWidget {
  final PublicQueueServiceDto service;

  const _ServiceAvailabilityTile({required this.service});

  @override
  Widget build(BuildContext context) {
    return Container(
      margin: const EdgeInsets.only(bottom: 8),
      padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 12),
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(12),
        border: Border.all(color: const Color(0xFFE2E8F0)),
      ),
      child: Row(
        children: [
          Expanded(
            child: Text(
              service.name,
              style: const TextStyle(
                fontSize: 14,
                fontWeight: FontWeight.w600,
                color: ColorConstants.textHeadline,
              ),
            ),
          ),
          Text(
            service.acceptsNewRequests
                ? 'Accepting Requests'
                : (!service.active || !service.queueEnabled
                    ? 'Queue Disabled'
                    : 'Unavailable'),
            style: TextStyle(
              fontSize: 12,
              fontWeight: FontWeight.w600,
              color: service.acceptsNewRequests
                  ? ColorConstants.primaryBlue
                  : ColorConstants.textLight,
            ),
          ),
        ],
      ),
    );
  }
}
