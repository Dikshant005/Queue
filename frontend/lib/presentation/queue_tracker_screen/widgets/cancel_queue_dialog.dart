import 'package:flutter/material.dart';
import '../../../constant/color_constants.dart';
import '../../../constant/text_constants.dart';
import '../../../data/models/queue_models.dart';
import '../../cancellation_successful_screen/cancellation_successful_screen.dart';

class CancelQueueDialog extends StatefulWidget {
  final Future<QueueCancellationResultDto?> Function(String? reason)?
      onConfirmCancel;

  const CancelQueueDialog({
    super.key,
    this.onConfirmCancel,
  });

  static Future<bool?> show(
    BuildContext context, {
    Future<QueueCancellationResultDto?> Function(String? reason)?
        onConfirmCancel,
  }) {
    return showDialog<bool>(
      context: context,
      barrierDismissible: true,
      builder: (ctx) => CancelQueueDialog(onConfirmCancel: onConfirmCancel),
    );
  }

  @override
  State<CancelQueueDialog> createState() => _CancelQueueDialogState();
}

class _CancelQueueDialogState extends State<CancelQueueDialog> {
  final TextEditingController _reasonController = TextEditingController();
  bool _isSubmitting = false;

  @override
  void dispose() {
    _reasonController.dispose();
    super.dispose();
  }

  Future<void> _handleConfirm() async {
    if (_isSubmitting) return;

    if (widget.onConfirmCancel == null) {
      Navigator.of(context).pop(true);
      return;
    }

    setState(() => _isSubmitting = true);
    final reason = _reasonController.text.trim();
    final result = await widget.onConfirmCancel!(
      reason.isEmpty ? null : reason,
    );
    if (!mounted) return;

    if (result != null) {
      final navigator = Navigator.of(context);
      navigator.pop(true);
      navigator.push(
        MaterialPageRoute(
          builder: (_) => const CancellationSuccessfulScreen(),
        ),
      );
    } else {
      setState(() => _isSubmitting = false);
      Navigator.of(context).pop(false);
    }
  }

  @override
  Widget build(BuildContext context) {
    return Dialog(
      backgroundColor: Colors.transparent,
      insetPadding: const EdgeInsets.symmetric(horizontal: 24),
      child: Container(
        padding: const EdgeInsets.fromLTRB(20, 24, 20, 20),
        decoration: BoxDecoration(
          color: Colors.white,
          borderRadius: BorderRadius.circular(24),
          boxShadow: const [
            BoxShadow(
              color: Color(0x1F0F172A),
              blurRadius: 24,
              offset: Offset(0, 8),
            ),
          ],
        ),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: [
            Container(
              width: 52,
              height: 52,
              decoration: BoxDecoration(
                shape: BoxShape.circle,
                border: Border.all(
                  color: ColorConstants.primaryBlue,
                  width: 2,
                ),
                color: const Color(0xFFEFF6FF),
              ),
              child: const Center(
                child: Icon(
                  Icons.priority_high_rounded,
                  color: ColorConstants.primaryBlue,
                  size: 28,
                ),
              ),
            ),
            const SizedBox(height: 16),
            const Text(
              TextConstants.cancelQueueTitle,
              style: TextStyle(
                fontSize: 18,
                fontWeight: FontWeight.w800,
                color: ColorConstants.textHeadline,
                letterSpacing: -0.3,
              ),
            ),
            const SizedBox(height: 8),
            const Text(
              TextConstants.cancelQueueSubtitle,
              textAlign: TextAlign.center,
              style: TextStyle(
                fontSize: 14,
                fontWeight: FontWeight.w500,
                color: Color(0xFF64748B),
                height: 1.4,
              ),
            ),
            const SizedBox(height: 16),
            TextField(
              controller: _reasonController,
              enabled: !_isSubmitting,
              maxLength: 500,
              decoration: InputDecoration(
                hintText: 'Optional reason',
                counterText: '',
                filled: true,
                fillColor: const Color(0xFFF8FAFC),
                contentPadding:
                    const EdgeInsets.symmetric(horizontal: 12, vertical: 10),
                border: OutlineInputBorder(
                  borderRadius: BorderRadius.circular(12),
                  borderSide: const BorderSide(color: Color(0xFFE2E8F0)),
                ),
                enabledBorder: OutlineInputBorder(
                  borderRadius: BorderRadius.circular(12),
                  borderSide: const BorderSide(color: Color(0xFFE2E8F0)),
                ),
              ),
            ),
            const SizedBox(height: 20),
            Row(
              children: [
                Expanded(
                  child: SizedBox(
                    height: 46,
                    child: OutlinedButton(
                      onPressed: _isSubmitting
                          ? null
                          : () => Navigator.of(context).pop(false),
                      style: OutlinedButton.styleFrom(
                        side: const BorderSide(
                          color: Color(0xFFCBD5E1),
                          width: 1.2,
                        ),
                        shape: RoundedRectangleBorder(
                          borderRadius: BorderRadius.circular(23),
                        ),
                      ),
                      child: const Text(
                        TextConstants.keepQueueButton,
                        style: TextStyle(
                          color: ColorConstants.textHeadline,
                          fontSize: 14,
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                    ),
                  ),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: SizedBox(
                    height: 46,
                    child: ElevatedButton(
                      onPressed: _isSubmitting ? null : _handleConfirm,
                      style: ElevatedButton.styleFrom(
                        backgroundColor: const Color(0xFF0B132B),
                        foregroundColor: Colors.white,
                        elevation: 0,
                        shape: RoundedRectangleBorder(
                          borderRadius: BorderRadius.circular(23),
                        ),
                      ),
                      child: _isSubmitting
                          ? const SizedBox(
                              width: 18,
                              height: 18,
                              child: CircularProgressIndicator(
                                strokeWidth: 2,
                                color: Colors.white,
                              ),
                            )
                          : const Text(
                              TextConstants.confirmCancelQueueButton,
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
          ],
        ),
      ),
    );
  }
}
