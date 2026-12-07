import 'package:flutter/material.dart';
import '../../constant/color_constants.dart';
import '../../constant/text_constants.dart';
import '../../data/models/home_models.dart';
import '../../data/models/queue_models.dart';
import '../queue_tracker_screen/queue_tracker_screen.dart';

class QueueSuccessScreen extends StatelessWidget {
  final String? entryId;
  final QueueEntryStatus status;
  final String? entryType;
  final String? tokenDisplay;
  final String? branchName;
  final String? businessName;
  final List<QueueEntryServiceDto> services;

  const QueueSuccessScreen({
    super.key,
    this.entryId,
    this.status = QueueEntryStatus.pendingApproval,
    this.entryType,
    this.tokenDisplay,
    this.branchName,
    this.businessName,
    this.services = const [],
  });

  @override
  Widget build(BuildContext context) {
    final hasToken = tokenDisplay != null && tokenDisplay!.trim().isNotEmpty;
    final headline = hasToken
        ? TextConstants.queueJoinedTitle
        : 'Queue Request Submitted';
    final subtitle = hasToken
        ? 'Your token $tokenDisplay has been issued.\nStatus: ${status.displayLabel}'
        : 'Status: ${status.displayLabel}\nAwaiting staff approval. Your token will appear once issued.';

    return Scaffold(
      backgroundColor: const Color(0xFF0B132B),
      body: SafeArea(
        child: Stack(
          children: [
            CustomPaint(
              size: MediaQuery.of(context).size,
              painter: _ConfettiPainter(),
            ),
            Padding(
              padding: const EdgeInsets.symmetric(horizontal: 24),
              child: Column(
                children: [
                  const Spacer(flex: 2),
                  Container(
                    width: 92,
                    height: 92,
                    decoration: const BoxDecoration(
                      color: ColorConstants.primaryBlue,
                      shape: BoxShape.circle,
                      boxShadow: [
                        BoxShadow(
                          color: Color(0x661D61F2),
                          blurRadius: 24,
                          offset: Offset(0, 8),
                        ),
                      ],
                    ),
                    child: Icon(
                      hasToken
                          ? Icons.check_rounded
                          : Icons.hourglass_top_rounded,
                      color: Colors.white,
                      size: 48,
                    ),
                  ),
                  const SizedBox(height: 36),
                  Text(
                    headline,
                    style: const TextStyle(
                      fontSize: 24,
                      fontWeight: FontWeight.w800,
                      color: Colors.white,
                      letterSpacing: -0.4,
                    ),
                    textAlign: TextAlign.center,
                  ),
                  const SizedBox(height: 12),
                  Text(
                    subtitle,
                    style: const TextStyle(
                      fontSize: 14,
                      fontWeight: FontWeight.w500,
                      color: Color(0xFF94A3B8),
                      height: 1.4,
                    ),
                    textAlign: TextAlign.center,
                  ),
                  if (businessName != null && businessName!.isNotEmpty) ...[
                    const SizedBox(height: 16),
                    Text(
                      branchName != null && branchName!.isNotEmpty
                          ? '$businessName • $branchName'
                          : businessName!,
                      style: const TextStyle(
                        fontSize: 13,
                        fontWeight: FontWeight.w600,
                        color: Colors.white70,
                      ),
                      textAlign: TextAlign.center,
                    ),
                  ],
                  if (services.isNotEmpty) ...[
                    const SizedBox(height: 12),
                    Text(
                      services.map((s) => s.name).join(' • '),
                      style: const TextStyle(
                        fontSize: 12,
                        color: Color(0xFF94A3B8),
                      ),
                      textAlign: TextAlign.center,
                    ),
                  ],
                  const Spacer(flex: 3),
                  SizedBox(
                    width: double.infinity,
                    height: 52,
                    child: ElevatedButton(
                      onPressed: () {
                        Navigator.of(context).pushReplacement(
                          MaterialPageRoute(
                            builder: (_) => QueueTrackerScreen(entryId: entryId),
                          ),
                        );
                      },
                      style: ElevatedButton.styleFrom(
                        backgroundColor: ColorConstants.primaryBlue,
                        elevation: 0,
                        shape: RoundedRectangleBorder(
                          borderRadius: BorderRadius.circular(26),
                        ),
                      ),
                      child: const Text(
                        TextConstants.trackQueueButton,
                        style: TextStyle(
                          color: Colors.white,
                          fontSize: 15,
                          fontWeight: FontWeight.w700,
                        ),
                      ),
                    ),
                  ),
                  const SizedBox(height: 16),
                  TextButton(
                    onPressed: () => Navigator.of(context).pop(),
                    child: const Text(
                      TextConstants.doneButton,
                      style: TextStyle(
                        color: Color(0xFF60A5FA),
                        fontSize: 15,
                        fontWeight: FontWeight.w600,
                      ),
                    ),
                  ),
                  const SizedBox(height: 18),
                ],
              ),
            ),
          ],
        ),
      ),
    );
  }
}

class _ConfettiPainter extends CustomPainter {
  @override
  void paint(Canvas canvas, Size size) {
    final paint = Paint()..color = const Color(0xFF2563EB);

    final particles = [
      _Particle(x: size.width * 0.18, y: size.height * 0.12, w: 8, h: 4, angle: 0.3),
      _Particle(x: size.width * 0.12, y: size.height * 0.19, w: 7, h: 5, angle: -0.4),
      _Particle(x: size.width * 0.28, y: size.height * 0.16, w: 6, h: 6, angle: 0.7),
      _Particle(x: size.width * 0.22, y: size.height * 0.24, w: 9, h: 4, angle: 0.2),
      _Particle(x: size.width * 0.42, y: size.height * 0.10, w: 6, h: 4, angle: -0.2),
      _Particle(x: size.width * 0.58, y: size.height * 0.09, w: 5, h: 5, angle: 0.5),
      _Particle(x: size.width * 0.78, y: size.height * 0.13, w: 8, h: 4, angle: -0.5),
      _Particle(x: size.width * 0.88, y: size.height * 0.18, w: 6, h: 5, angle: 0.6),
      _Particle(x: size.width * 0.72, y: size.height * 0.21, w: 7, h: 6, angle: -0.3),
      _Particle(x: size.width * 0.82, y: size.height * 0.26, w: 5, h: 5, angle: 0.4),
    ];

    for (final p in particles) {
      canvas.save();
      canvas.translate(p.x, p.y);
      canvas.rotate(p.angle);
      canvas.drawRRect(
        RRect.fromRectAndRadius(
          Rect.fromCenter(center: Offset.zero, width: p.w, height: p.h),
          const Radius.circular(1.5),
        ),
        paint,
      );
      canvas.restore();
    }
  }

  @override
  bool shouldRepaint(covariant CustomPainter oldDelegate) => false;
}

class _Particle {
  final double x;
  final double y;
  final double w;
  final double h;
  final double angle;

  const _Particle({
    required this.x,
    required this.y,
    required this.w,
    required this.h,
    required this.angle,
  });
}
