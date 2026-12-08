import 'package:flutter/material.dart';
import '../../constant/color_constants.dart';
import '../../constant/text_constants.dart';
import '../../data/models/support_models.dart';
import '../create_support_ticket_screen/create_support_ticket_screen.dart';
import '../support_tickets_screen/support_tickets_screen.dart';

class HelpSupportScreen extends StatelessWidget {
  const HelpSupportScreen({super.key});

  @override
  Widget build(BuildContext context) {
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
        title: const Text(
          TextConstants.helpSupportTitle,
          style: TextStyle(
            fontSize: 18,
            fontWeight: FontWeight.w800,
            color: ColorConstants.textHeadline,
            letterSpacing: -0.4,
          ),
        ),
        centerTitle: false,
        actions: const [
          Padding(
            padding: EdgeInsets.only(right: 18),
            child: Icon(
              Icons.headset_mic_rounded,
              color: ColorConstants.textHeadline,
              size: 22,
            ),
          ),
        ],
      ),
      body: SafeArea(
        child: SingleChildScrollView(
          physics: const BouncingScrollPhysics(),
          padding: const EdgeInsets.symmetric(horizontal: 20),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.center,
            children: [
              const SizedBox(height: 12),
              _buildSupportIllustration(),
              const SizedBox(height: 18),
              const Text(
                TextConstants.howCanWeHelp,
                style: TextStyle(
                  fontSize: 20,
                  fontWeight: FontWeight.w800,
                  color: ColorConstants.textHeadline,
                  letterSpacing: -0.3,
                ),
                textAlign: TextAlign.center,
              ),
              const SizedBox(height: 6),
              const Text(
                TextConstants.howCanWeHelpSub,
                style: TextStyle(
                  fontSize: 13,
                  fontWeight: FontWeight.w500,
                  color: Color(0xFF64748B),
                ),
                textAlign: TextAlign.center,
              ),
              const SizedBox(height: 28),
              _buildSupportOption(
                context,
                icon: Icons.confirmation_number_outlined,
                title: 'My Support Tickets',
                subtitle: 'View open tickets and replies',
                onTap: () {
                  Navigator.of(context).push(
                    MaterialPageRoute(
                      builder: (_) => const SupportTicketsScreen(),
                    ),
                  );
                },
              ),
              const SizedBox(height: 12),
              _buildSupportOption(
                context,
                icon: Icons.help_outline_rounded,
                title: TextConstants.faqTitle,
                subtitle: TextConstants.faqSubtitle,
                onTap: () {
                  _showFeatureToast(context, TextConstants.faqTitle);
                },
              ),
              const SizedBox(height: 12),
              _buildSupportOption(
                context,
                icon: Icons.chat_bubble_outline_rounded,
                title: TextConstants.contactSupportTitle,
                subtitle: TextConstants.contactSupportSubtitle,
                onTap: () {
                  Navigator.of(context).push(
                    MaterialPageRoute(
                      builder: (_) => const CreateSupportTicketScreen(
                        defaultCategory: SupportCategory.generalInquiry,
                      ),
                    ),
                  );
                },
              ),
              const SizedBox(height: 12),
              _buildSupportOption(
                context,
                icon: Icons.warning_amber_rounded,
                title: TextConstants.reportProblemTitle,
                subtitle: TextConstants.reportProblemSubtitle,
                onTap: () {
                  Navigator.of(context).push(
                    MaterialPageRoute(
                      builder: (_) => const CreateSupportTicketScreen(
                        defaultCategory: SupportCategory.other,
                      ),
                    ),
                  );
                },
              ),
              const SizedBox(height: 12),
              _buildSupportOption(
                context,
                icon: Icons.shield_outlined,
                title: TextConstants.privacyPolicyTitle,
                subtitle: TextConstants.privacyPolicySubtitle,
                onTap: () {
                  _showFeatureToast(context, TextConstants.privacyPolicyTitle);
                },
              ),
              const SizedBox(height: 36),
              SizedBox(
                width: double.infinity,
                height: 54,
                child: ElevatedButton(
                  onPressed: () {
                    Navigator.of(context).push(
                      MaterialPageRoute(
                        builder: (_) => const CreateSupportTicketScreen(),
                      ),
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
                  child: const Text(
                    TextConstants.createSupportTicketButton,
                    style: TextStyle(
                      fontSize: 16,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                ),
              ),
              const SizedBox(height: 20),
            ],
          ),
        ),
      ),
    );
  }

  void _showFeatureToast(BuildContext context, String feature) {
    ScaffoldMessenger.of(context).showSnackBar(
      SnackBar(
        content: Text('$feature coming soon!'),
        behavior: SnackBarBehavior.floating,
        duration: const Duration(seconds: 1),
      ),
    );
  }

  Widget _buildSupportOption(
    BuildContext context, {
    required IconData icon,
    required String title,
    required String subtitle,
    required VoidCallback onTap,
  }) {
    return Container(
      decoration: BoxDecoration(
        color: Colors.white,
        borderRadius: BorderRadius.circular(16),
        border: Border.all(
          color: const Color(0xFFF1F5F9),
          width: 1.2,
        ),
        boxShadow: const [
          BoxShadow(
            color: Color(0x060F172A),
            blurRadius: 8,
            offset: Offset(0, 2),
          ),
        ],
      ),
      child: Material(
        color: Colors.transparent,
        borderRadius: BorderRadius.circular(16),
        child: ListTile(
          onTap: onTap,
          contentPadding:
              const EdgeInsets.symmetric(horizontal: 16, vertical: 6),
          leading: Container(
            width: 44,
            height: 44,
            decoration: const BoxDecoration(
              color: Color(0xFFEFF6FF),
              shape: BoxShape.circle,
            ),
            child: Icon(
              icon,
              color: ColorConstants.primaryBlue,
              size: 22,
            ),
          ),
          title: Text(
            title,
            style: const TextStyle(
              fontSize: 15,
              fontWeight: FontWeight.w700,
              color: ColorConstants.textHeadline,
            ),
          ),
          subtitle: Text(
            subtitle,
            style: const TextStyle(
              fontSize: 12,
              fontWeight: FontWeight.w500,
              color: Color(0xFF94A3B8),
            ),
          ),
          trailing: const Icon(
            Icons.chevron_right_rounded,
            color: Color(0xFFCBD5E1),
            size: 24,
          ),
        ),
      ),
    );
  }

  Widget _buildSupportIllustration() {
    return SizedBox(
      width: 130,
      height: 120,
      child: Stack(
        alignment: Alignment.center,
        children: [
          Container(
            width: 110,
            height: 110,
            decoration: const BoxDecoration(
              color: Color(0xFFEFF6FF),
              shape: BoxShape.circle,
            ),
          ),
          Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Container(
                width: 44,
                height: 44,
                decoration: BoxDecoration(
                  color: const Color(0xFFBFDBFE),
                  shape: BoxShape.circle,
                  border: Border.all(
                    color: ColorConstants.primaryBlue,
                    width: 2,
                  ),
                ),
                child: const Icon(
                  Icons.face_rounded,
                  color: ColorConstants.primaryBlue,
                  size: 28,
                ),
              ),
              Container(
                width: 56,
                height: 28,
                decoration: const BoxDecoration(
                  color: ColorConstants.primaryBlue,
                  borderRadius: BorderRadius.vertical(
                    top: Radius.circular(24),
                    bottom: Radius.circular(10),
                  ),
                ),
                child: const Center(
                  child: Icon(
                    Icons.headset_mic_rounded,
                    color: Colors.white,
                    size: 16,
                  ),
                ),
              ),
            ],
          ),
          const Positioned(
            top: 22,
            right: 20,
            child: Icon(
              Icons.support_agent_rounded,
              color: ColorConstants.primaryBlue,
              size: 22,
            ),
          ),
        ],
      ),
    );
  }
}
