import 'dart:math' as math;
import 'package:flutter/material.dart';
import '../../../constant/color_constants.dart';
import '../../../constant/text_constants.dart';
import '../../../data/models/queue_models.dart';

class CircularTokenGauge extends StatelessWidget {
  final CustomerQueueEntryDto entry;

  const CircularTokenGauge({
    super.key,
    required this.entry,
  });

  @override
  Widget build(BuildContext context) {
    final hasToken = entry.hasIssuedToken;
    final tokenText = hasToken ? entry.token!.tokenDisplay : 'Pending';
    final progress = _progressForStatus(entry.status);
    final (badgeBg, badgeFg, arcColor) = _colorsForStatus(entry.status);

    return SizedBox(
      height: 260,
      width: 260,
      child: Stack(
        alignment: Alignment.center,
        children: [
          CustomPaint(
            size: const Size(240, 240),
            painter: _TokenGaugePainter(
              progress: progress,
              activeColor: arcColor,
            ),
          ),
          Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Text(
                hasToken ? TextConstants.yourToken : 'Token Status',
                style: const TextStyle(
                  fontSize: 14,
                  fontWeight: FontWeight.w500,
                  color: ColorConstants.textBody,
                  letterSpacing: 0.2,
                ),
              ),
              const SizedBox(height: 6),
              Text(
                tokenText,
                style: TextStyle(
                  fontSize: hasToken ? 40 : 28,
                  fontWeight: FontWeight.w800,
                  color: ColorConstants.textHeadline,
                  letterSpacing: -0.5,
                ),
              ),
              const SizedBox(height: 12),
            ],
          ),
          Positioned(
            bottom: 6,
            child: Container(
              padding: const EdgeInsets.symmetric(
                horizontal: 18,
                vertical: 8,
              ),
              decoration: BoxDecoration(
                color: badgeBg,
                borderRadius: BorderRadius.circular(24),
              ),
              child: Text(
                entry.status.displayLabel,
                style: TextStyle(
                  fontSize: 13,
                  fontWeight: FontWeight.w700,
                  color: badgeFg,
                  letterSpacing: 0.2,
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }

  double _progressForStatus(QueueEntryStatus status) {
    switch (status) {
      case QueueEntryStatus.pendingApproval:
        return 0.20;
      case QueueEntryStatus.waiting:
        return 0.45;
      case QueueEntryStatus.called:
        return 0.70;
      case QueueEntryStatus.readyForService:
        return 0.85;
      case QueueEntryStatus.inService:
        return 0.95;
      case QueueEntryStatus.completed:
        return 1.0;
      case QueueEntryStatus.cancelled:
      case QueueEntryStatus.noShow:
      case QueueEntryStatus.declined:
      case QueueEntryStatus.unknown:
        return 0.0;
    }
  }

  (Color, Color, Color) _colorsForStatus(QueueEntryStatus status) {
    switch (status) {
      case QueueEntryStatus.pendingApproval:
        return (
          const Color(0xFFFFF7ED),
          const Color(0xFFC2410C),
          const Color(0xFFF59E0B),
        );
      case QueueEntryStatus.called:
      case QueueEntryStatus.readyForService:
      case QueueEntryStatus.completed:
        return (
          const Color(0xFFDCFCE7),
          const Color(0xFF15803D),
          const Color(0xFF16A34A),
        );
      case QueueEntryStatus.cancelled:
      case QueueEntryStatus.noShow:
      case QueueEntryStatus.declined:
        return (
          const Color(0xFFFEE2E2),
          const Color(0xFFB91C1C),
          const Color(0xFF94A3B8),
        );
      default:
        return (
          const Color(0xFFEFF6FF),
          ColorConstants.primaryBlue,
          ColorConstants.primaryBlue,
        );
    }
  }
}

class _TokenGaugePainter extends CustomPainter {
  final double progress;
  final Color activeColor;

  _TokenGaugePainter({
    required this.progress,
    required this.activeColor,
  });

  @override
  void paint(Canvas canvas, Size size) {
    final center = Offset(size.width / 2, size.height / 2);
    final radius = (size.width - 24) / 2;

    const strokeWidth = 10.0;
    const startAngle = 135 * (math.pi / 180);
    const sweepAngle = 270 * (math.pi / 180);

    final trackPaint = Paint()
      ..color = const Color(0xFFDBEAFE)
      ..style = PaintingStyle.stroke
      ..strokeWidth = strokeWidth
      ..strokeCap = StrokeCap.round;

    canvas.drawArc(
      Rect.fromCircle(center: center, radius: radius),
      startAngle,
      sweepAngle,
      false,
      trackPaint,
    );

    if (progress > 0) {
      final activeSweep = sweepAngle * progress.clamp(0.0, 1.0);
      final activePaint = Paint()
        ..color = activeColor
        ..style = PaintingStyle.stroke
        ..strokeWidth = strokeWidth
        ..strokeCap = StrokeCap.round;

      canvas.drawArc(
        Rect.fromCircle(center: center, radius: radius),
        startAngle,
        activeSweep,
        false,
        activePaint,
      );
    }
  }

  @override
  bool shouldRepaint(covariant _TokenGaugePainter oldDelegate) =>
      oldDelegate.progress != progress || oldDelegate.activeColor != activeColor;
}
