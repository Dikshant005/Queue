import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../constant/color_constants.dart';
import '../../../constant/dimen_constants.dart';
import '../../../constant/text_constants.dart';
import '../../explore_screen/providers/explore_provider.dart';
import '../providers/home_nav_provider.dart';

class HomeSearchBar extends ConsumerStatefulWidget {
  const HomeSearchBar({super.key});

  @override
  ConsumerState<HomeSearchBar> createState() => _HomeSearchBarState();
}

class _HomeSearchBarState extends ConsumerState<HomeSearchBar> {
  final TextEditingController _controller = TextEditingController();

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  void _triggerSearch(String value) {
    final trimmed = value.trim();
    if (trimmed.isEmpty) {
      ref.read(homeNavProvider.notifier).selectTab(HomeNavTab.explore);
      return;
    }
    ref.read(exploreControllerProvider.notifier).submitSearch(trimmed);
    ref.read(homeNavProvider.notifier).selectTab(HomeNavTab.explore);
  }

  @override
  Widget build(BuildContext context) {
    return Container(
      height: DimenConstants.inputHeight - 4,
      decoration: BoxDecoration(
        color: ColorConstants.inputBackground,
        borderRadius: BorderRadius.circular(DimenConstants.radiusLarge),
        border: Border.all(
          color: ColorConstants.inputBorder.withValues(alpha: 0.9),
          width: 1.1,
        ),
      ),
      padding: const EdgeInsets.symmetric(
        horizontal: DimenConstants.spacingMedium,
      ),
      child: Row(
        children: [
          InkWell(
            onTap: () => _triggerSearch(_controller.text),
            child: const Icon(
              Icons.search_rounded,
              size: 24,
              color: ColorConstants.textLight,
            ),
          ),
          const SizedBox(width: DimenConstants.spacingMedium),
          Expanded(
            child: TextField(
              controller: _controller,
              textInputAction: TextInputAction.search,
              onSubmitted: _triggerSearch,
              style: const TextStyle(
                fontSize: DimenConstants.fontSizeBody,
                color: ColorConstants.textHeadline,
                fontWeight: FontWeight.w500,
              ),
              decoration: const InputDecoration(
                border: InputBorder.none,
                hintText: TextConstants.searchBusinessesHint,
                hintStyle: TextStyle(
                  fontSize: DimenConstants.fontSizeBody,
                  color: ColorConstants.textLight,
                  fontWeight: FontWeight.w400,
                ),
                isDense: true,
                contentPadding: EdgeInsets.zero,
              ),
            ),
          ),
        ],
      ),
    );
  }
}

