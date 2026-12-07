import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../constant/color_constants.dart';
import '../../../constant/dimen_constants.dart';
import '../../../constant/text_constants.dart';
import '../providers/explore_provider.dart';
import 'explore_filter_sheet.dart';

class ExploreTopBar extends ConsumerStatefulWidget {
  const ExploreTopBar({super.key});

  @override
  ConsumerState<ExploreTopBar> createState() => _ExploreTopBarState();
}

class _ExploreTopBarState extends ConsumerState<ExploreTopBar> {
  late final TextEditingController _controller;

  @override
  void initState() {
    super.initState();
    _controller = TextEditingController(
      text: ref.read(exploreControllerProvider).searchQuery,
    );
  }

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    ref.listen<String>(
      exploreControllerProvider.select((s) => s.searchQuery),
      (previous, next) {
        if (_controller.text != next) {
          _controller.value = TextEditingValue(
            text: next,
            selection: TextSelection.collapsed(offset: next.length),
          );
        }
      },
    );

    final hasQuery = _controller.text.trim().isNotEmpty;

    return Row(
      children: [
        // Search Input Field
        Expanded(
          child: Container(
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
                const Icon(
                  Icons.search_rounded,
                  size: 22,
                  color: ColorConstants.textLight,
                ),
                const SizedBox(width: DimenConstants.spacingSmall + 2),
                Expanded(
                  child: TextField(
                    controller: _controller,
                    textInputAction: TextInputAction.search,
                    onChanged: (query) {
                      setState(() {});
                      ref
                          .read(exploreControllerProvider.notifier)
                          .onSearchChanged(query);
                    },
                    onSubmitted: (query) {
                      ref
                          .read(exploreControllerProvider.notifier)
                          .submitSearch(query);
                    },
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
                if (hasQuery)
                  GestureDetector(
                    onTap: () {
                      _controller.clear();
                      setState(() {});
                      ref
                          .read(exploreControllerProvider.notifier)
                          .submitSearch('');
                    },
                    child: const Icon(
                      Icons.close_rounded,
                      size: 18,
                      color: ColorConstants.textLight,
                    ),
                  ),
              ],
            ),
          ),
        ),

        const SizedBox(width: DimenConstants.spacingSmall + 2),

        // Filter Action Button (Sliders / Tune Icon)
        InkWell(
          onTap: () => ExploreFilterSheet.show(context),
          borderRadius: BorderRadius.circular(DimenConstants.radiusMedium),
          child: Container(
            width: DimenConstants.inputHeight - 4,
            height: DimenConstants.inputHeight - 4,
            decoration: BoxDecoration(
              color: ColorConstants.inputBackground,
              borderRadius: BorderRadius.circular(DimenConstants.radiusMedium),
              border: Border.all(
                color: ColorConstants.inputBorder.withValues(alpha: 0.9),
                width: 1.1,
              ),
            ),
            child: const Icon(
              Icons.tune_rounded,
              size: 22,
              color: ColorConstants.textHeadline,
            ),
          ),
        ),
      ],
    );
  }
}

