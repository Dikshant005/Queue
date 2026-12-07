import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../constant/color_constants.dart';
import '../../../constant/dimen_constants.dart';
import '../../../constant/text_constants.dart';
import '../../auth_screens/providers/auth_provider.dart';
import '../providers/home_provider.dart';

class GreetingSection extends ConsumerWidget {
  const GreetingSection({super.key});

  String _greetingPrefix(DateTime now) {
    final hour = now.hour;
    if (hour < 12) return 'Good morning';
    if (hour < 17) return 'Good afternoon';
    return 'Good evening';
  }

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final homeFirstName =
        ref.watch(homeControllerProvider).dashboard?.customer.firstName.trim();
    final authFullName = ref.watch(authControllerProvider).user?.fullName.trim();
    final fallbackFirstName =
        (authFullName != null && authFullName.isNotEmpty)
            ? authFullName.split(RegExp(r'\s+')).first
            : '';
    final firstName = (homeFirstName != null && homeFirstName.isNotEmpty)
        ? homeFirstName
        : fallbackFirstName;

    final prefix = _greetingPrefix(DateTime.now());
    final headline =
        firstName.isNotEmpty ? '$prefix, $firstName 👋' : '$prefix 👋';

    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          headline,
          style: const TextStyle(
            fontSize: DimenConstants.fontSizeHeadline,
            fontWeight: FontWeight.w800,
            color: ColorConstants.textHeadline,
            letterSpacing: -0.3,
          ),
        ),
        const SizedBox(height: DimenConstants.spacingExtraSmall + 2),
        const Text(
          TextConstants.greetingSubtitle,
          style: TextStyle(
            fontSize: DimenConstants.fontSizeSubtitle,
            fontWeight: FontWeight.w400,
            color: ColorConstants.textBody,
            letterSpacing: 0.1,
          ),
        ),
      ],
    );
  }
}

