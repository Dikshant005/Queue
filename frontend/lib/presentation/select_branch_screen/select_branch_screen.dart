import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../constant/color_constants.dart';
import '../../constant/text_constants.dart';
import '../../core/network/api_exception.dart';
import '../../data/models/discovery_models.dart';
import '../business_detail_screen/providers/business_detail_provider.dart';
import '../select_services_screen/select_services_screen.dart';

class SelectBranchScreen extends ConsumerStatefulWidget {
  final String? businessId;
  final String businessName;

  const SelectBranchScreen({
    super.key,
    this.businessId,
    this.businessName = TextConstants.sampleBusinessName,
  });

  @override
  ConsumerState<SelectBranchScreen> createState() => _SelectBranchScreenState();
}

class _SelectBranchScreenState extends ConsumerState<SelectBranchScreen> {
  int _selectedIndex = 0;

  void _onContinue(List<BranchDto> branches) {
    if (branches.isEmpty) return;
    final safeIndex = _selectedIndex.clamp(0, branches.length - 1);
    final selectedBranch = branches[safeIndex];
    Navigator.of(context).push(
      MaterialPageRoute(
        builder: (_) => SelectServicesScreen(
          branchId: selectedBranch.id,
          branchName: selectedBranch.name,
          businessId: widget.businessId,
          businessName: '${widget.businessName} (${selectedBranch.name})',
        ),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final businessId = widget.businessId;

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
                TextConstants.selectBranchTitle,
                style: TextStyle(
                  fontSize: 22,
                  fontWeight: FontWeight.w800,
                  color: ColorConstants.textHeadline,
                  letterSpacing: -0.5,
                ),
                textAlign: TextAlign.center,
              ),
              const SizedBox(height: 6),
              const Text(
                TextConstants.selectBranchSubtitle,
                style: TextStyle(
                  fontSize: 14,
                  fontWeight: FontWeight.w500,
                  color: Color(0xFF64748B),
                ),
                textAlign: TextAlign.center,
              ),
              const SizedBox(height: 24),
              Expanded(
                child: businessId == null || businessId.isEmpty
                    ? const Center(
                        child: Text(
                          'Please select a business first.',
                          style: TextStyle(color: ColorConstants.textBody),
                        ),
                      )
                    : _buildBranchesBody(businessId),
              ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _buildBranchesBody(String businessId) {
    final branchesAsync = ref.watch(businessBranchesProvider(businessId));

    return branchesAsync.when(
      loading: () => const Center(child: CircularProgressIndicator()),
      error: (error, _) {
        final message =
            error is ApiException ? error.message : 'Unable to load branches.';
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
                onPressed: () =>
                    ref.invalidate(businessBranchesProvider(businessId)),
                child: const Text('Retry'),
              ),
            ],
          ),
        );
      },
      data: (page) {
        final branches = page.items;
        if (branches.isEmpty) {
          return const Center(
            child: Text(
              'No active branches available.',
              style: TextStyle(color: ColorConstants.textBody),
            ),
          );
        }

        final safeSelected = _selectedIndex.clamp(0, branches.length - 1);

        return Column(
          children: [
            Expanded(
              child: ListView.builder(
                physics: const BouncingScrollPhysics(),
                itemCount: branches.length,
                itemBuilder: (context, index) {
                  final branch = branches[index];
                  final isSelected = index == safeSelected;

                  return GestureDetector(
                    onTap: () {
                      setState(() => _selectedIndex = index);
                    },
                    child: Container(
                      margin: const EdgeInsets.only(bottom: 14),
                      padding: const EdgeInsets.all(12),
                      decoration: BoxDecoration(
                        color: Colors.white,
                        borderRadius: BorderRadius.circular(16),
                        border: Border.all(
                          color: isSelected
                              ? ColorConstants.primaryBlue
                              : const Color(0xFFE2E8F0),
                          width: isSelected ? 1.6 : 1.0,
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
                            width: 56,
                            height: 56,
                            decoration: BoxDecoration(
                              color: const Color(0xFFEFF6FF),
                              borderRadius: BorderRadius.circular(10),
                            ),
                            child: const Icon(
                              Icons.business_rounded,
                              color: ColorConstants.primaryBlue,
                              size: 26,
                            ),
                          ),
                          const SizedBox(width: 14),
                          Expanded(
                            child: Column(
                              crossAxisAlignment: CrossAxisAlignment.start,
                              children: [
                                Text(
                                  branch.name,
                                  style: const TextStyle(
                                    fontSize: 15,
                                    fontWeight: FontWeight.w700,
                                    color: ColorConstants.textHeadline,
                                  ),
                                ),
                                const SizedBox(height: 3),
                                Text(
                                  branch.formatLocation(),
                                  style: const TextStyle(
                                    fontSize: 12,
                                    fontWeight: FontWeight.w500,
                                    color: Color(0xFF64748B),
                                  ),
                                ),
                                if (branch.phone != null &&
                                    branch.phone!.isNotEmpty) ...[
                                  const SizedBox(height: 3),
                                  Text(
                                    branch.phone!,
                                    style: const TextStyle(
                                      fontSize: 12,
                                      fontWeight: FontWeight.w600,
                                      color: Color(0xFF16A34A),
                                    ),
                                  ),
                                ],
                              ],
                            ),
                          ),
                          Container(
                            width: 20,
                            height: 20,
                            decoration: BoxDecoration(
                              shape: BoxShape.circle,
                              border: Border.all(
                                color: isSelected
                                    ? ColorConstants.primaryBlue
                                    : const Color(0xFFCBD5E1),
                                width: isSelected ? 6.0 : 1.5,
                              ),
                              color: Colors.white,
                            ),
                          ),
                          const SizedBox(width: 4),
                        ],
                      ),
                    ),
                  );
                },
              ),
            ),
            SizedBox(
              width: double.infinity,
              height: 54,
              child: ElevatedButton(
                onPressed: () => _onContinue(branches),
                style: ElevatedButton.styleFrom(
                  backgroundColor: const Color(0xFF0B132B),
                  foregroundColor: Colors.white,
                  elevation: 0,
                  shape: RoundedRectangleBorder(
                    borderRadius: BorderRadius.circular(27),
                  ),
                ),
                child: const Text(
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
        );
      },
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
          Icons.airport_shuttle_rounded,
          color: ColorConstants.primaryBlue,
          size: 26,
        ),
      ),
    );
  }
}

