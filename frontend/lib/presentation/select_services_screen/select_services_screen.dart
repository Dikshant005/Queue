import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../constant/color_constants.dart';
import '../../constant/text_constants.dart';
import '../../core/network/api_exception.dart';
import '../../data/models/home_models.dart';
import '../book_appointment_screen/widgets/book_appointment_bottom_sheet.dart';
import '../business_detail_screen/providers/business_detail_provider.dart';

class SelectServicesScreen extends ConsumerStatefulWidget {
  final String? branchId;
  final String? branchName;
  final String? businessId;
  final String businessName;

  const SelectServicesScreen({
    super.key,
    this.branchId,
    this.branchName,
    this.businessId,
    this.businessName = TextConstants.sampleBusinessName,
  });

  @override
  ConsumerState<SelectServicesScreen> createState() =>
      _SelectServicesScreenState();
}

class _SelectServicesScreenState extends ConsumerState<SelectServicesScreen> {
  final Set<String> _selectedServiceIds = <String>{};

  void _toggleService(String serviceId) {
    setState(() {
      if (_selectedServiceIds.contains(serviceId)) {
        _selectedServiceIds.remove(serviceId);
      } else {
        _selectedServiceIds.add(serviceId);
      }
    });
  }

  @override
  Widget build(BuildContext context) {
    final branchId = widget.branchId;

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
              const Text(
                TextConstants.selectServicesSubtitle,
                style: TextStyle(
                  fontSize: 14,
                  fontWeight: FontWeight.w500,
                  color: Color(0xFF64748B),
                ),
                textAlign: TextAlign.center,
              ),
              const SizedBox(height: 24),
              Expanded(
                child: branchId == null || branchId.isEmpty
                    ? const Center(
                        child: Text(
                          'Please select a branch first.',
                          style: TextStyle(color: ColorConstants.textBody),
                        ),
                      )
                    : _buildServicesBody(branchId),
              ),
            ],
          ),
        ),
      ),
    );
  }

  Widget _buildServicesBody(String branchId) {
    final servicesAsync = ref.watch(branchServicesProvider(branchId));

    return servicesAsync.when(
      loading: () => const Center(child: CircularProgressIndicator()),
      error: (error, _) {
        final message =
            error is ApiException ? error.message : 'Unable to load services.';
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
                    ref.invalidate(branchServicesProvider(branchId)),
                child: const Text('Retry'),
              ),
            ],
          ),
        );
      },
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

        final selectedServices = services
            .where((s) => _selectedServiceIds.contains(s.id))
            .toList();
        final count = selectedServices.length;

        return Column(
          children: [
            Expanded(
              child: ListView.builder(
                physics: const BouncingScrollPhysics(),
                itemCount: services.length,
                itemBuilder: (context, index) {
                  final item = services[index];
                  final isSelected = _selectedServiceIds.contains(item.id);
                  return _buildServiceTile(item, isSelected);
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
                        BookAppointmentBottomSheet.show(
                          context,
                          businessName: widget.businessName,
                          selectedServices:
                              selectedServices.map((s) => s.name).toList(),
                        );
                      },
                style: ElevatedButton.styleFrom(
                  backgroundColor: const Color(0xFF0B132B),
                  foregroundColor: Colors.white,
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

  Widget _buildServiceTile(BranchServiceDto item, bool isSelected) {
    final canSelect = item.appointmentEnabled || item.queueEnabled;

    return InkWell(
      onTap: canSelect ? () => _toggleService(item.id) : null,
      borderRadius: BorderRadius.circular(14),
      child: Opacity(
        opacity: canSelect ? 1.0 : 0.5,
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
                  borderRadius: BorderRadius.circular(6),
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
                        size: 15,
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

