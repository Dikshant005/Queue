import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../constant/color_constants.dart';
import '../../constant/dimen_constants.dart';
import '../activity_screen/activity_screen.dart';
import '../book_appointment_screen/providers/appointment_provider.dart';
import '../explore_screen/explore_screen.dart';
import '../explore_screen/providers/explore_provider.dart';
import '../profile_screen/profile_screen.dart';
import 'providers/home_nav_provider.dart';
import 'providers/home_provider.dart';
import 'widgets/active_token_card.dart';
import 'widgets/greeting_section.dart';
import 'widgets/home_bottom_nav_bar.dart';
import 'widgets/home_header.dart';
import 'widgets/home_search_bar.dart';
import 'widgets/nearby_business_card.dart';
import 'widgets/service_categories_row.dart';
import 'widgets/upcoming_appointment_card.dart';

class HomeScreen extends ConsumerStatefulWidget {
  const HomeScreen({super.key});

  @override
  ConsumerState<HomeScreen> createState() => _HomeScreenState();
}

class _HomeScreenState extends ConsumerState<HomeScreen> {
  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted) return;
      ref.read(homeControllerProvider.notifier).ensureLoaded();
    });
  }

  @override
  Widget build(BuildContext context) {
    final currentTab = ref.watch(homeNavProvider);

    ref.listen<HomeNavTab>(homeNavProvider, (previous, next) {
      if (next.isExplore) {
        ref.read(exploreControllerProvider.notifier).ensureLoaded();
      } else if (next.isActivity) {
        ref.read(myAppointmentsControllerProvider.notifier).ensureLoaded();
        ref.read(appointmentHistoryControllerProvider.notifier).ensureLoaded();
      }
    });

    return Scaffold(
      backgroundColor: ColorConstants.scaffoldBackground,
      bottomNavigationBar: const HomeBottomNavBar(),
      body: IndexedStack(
        index: currentTab.index,
        children: const [
          // Tab 0: Home Content
          _HomeContentView(),

          // Tab 1: Explore Screen (Navigated via bottom nav)
          ExploreScreen(),

          // Tab 2: My Activity (My Appointments Screen)
          ActivityScreen(autoLoad: false),

          // Tab 3: Profile Screen
          ProfileScreen(),
        ],
      ),
    );
  }
}

class _HomeContentView extends ConsumerWidget {
  const _HomeContentView();

  @override
  Widget build(BuildContext context, WidgetRef ref) {
    final homeState = ref.watch(homeControllerProvider);
    final dashboard = homeState.dashboard;

    return SafeArea(
      child: RefreshIndicator(
        onRefresh: () =>
            ref.read(homeControllerProvider.notifier).loadHome(forceRefresh: true),
        child: SingleChildScrollView(
          physics: const AlwaysScrollableScrollPhysics(),
          padding: const EdgeInsets.symmetric(
            horizontal: DimenConstants.screenHorizontalPadding,
            vertical: DimenConstants.spacingSmall,
          ),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: [
              // 1. Top Bar: Brand Logo, Location Status & Notification Bell
              const HomeHeader(),

              const SizedBox(height: DimenConstants.spacingLarge - 4),

              // 2. Greeting Headline & Subtitle
              const GreetingSection(),

              const SizedBox(height: DimenConstants.spacingLarge),

              // 3. Search Bar Input
              const HomeSearchBar(),

              const SizedBox(height: DimenConstants.spacingLarge + 2),

              // 4. Quick Service Categories Row
              const ServiceCategoriesRow(),

              const SizedBox(height: DimenConstants.spacingLarge + 4),

              // 5. Nearby Businesses Showcase
              const NearbyBusinessCard(),

              if (dashboard?.activeQueue != null) ...[
                const SizedBox(height: DimenConstants.spacingLarge),
                const ActiveTokenCard(),
              ],

              if (dashboard?.upcomingAppointment != null) ...[
                const SizedBox(height: DimenConstants.spacingMedium),
                const UpcomingAppointmentCard(),
              ],

              const SizedBox(height: DimenConstants.spacingLarge),
            ],
          ),
        ),
      ),
    );
  }
}
