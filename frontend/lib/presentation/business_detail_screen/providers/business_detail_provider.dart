import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../core/providers/core_providers.dart';
import '../../../data/models/discovery_models.dart';
import '../../../data/models/favorite_models.dart';
import '../../auth_screens/providers/auth_provider.dart';
import '../../favorites_screen/providers/favorites_provider.dart';

enum BusinessDetailTab {
  services,
  about,
  reviews;

  bool get isServices => this == BusinessDetailTab.services;
  bool get isAbout => this == BusinessDetailTab.about;
  bool get isReviews => this == BusinessDetailTab.reviews;
}

class BusinessDetailTabNotifier
    extends AutoDisposeFamilyNotifier<BusinessDetailTab, String> {
  @override
  BusinessDetailTab build(String arg) => BusinessDetailTab.services;

  void selectTab(BusinessDetailTab tab) {
    state = tab;
  }
}

/// Entity-isolated active tab state per business ID.
final businessDetailTabProvider = AutoDisposeNotifierProviderFamily<
    BusinessDetailTabNotifier, BusinessDetailTab, String>(
  BusinessDetailTabNotifier.new,
);

/// Entity-isolated selected branch ID for a given business ID.
class SelectedBranchIdNotifier
    extends AutoDisposeFamilyNotifier<String?, String> {
  @override
  String? build(String arg) => null;

  void selectBranch(String branchId) {
    state = branchId;
  }
}

final selectedBranchIdProvider =
    AutoDisposeNotifierProviderFamily<SelectedBranchIdNotifier, String?, String>(
  SelectedBranchIdNotifier.new,
);

/// Fetches business details and checks favorite status when authenticated.
final businessDetailProvider =
    FutureProvider.autoDispose.family<BusinessDetailsDto, String>(
  (ref, businessId) async {
    final details = await ref
        .read(discoveryRepositoryProvider)
        .getBusinessDetails(businessId);

    if (ref.read(authControllerProvider).isAuthenticated) {
      await ref
          .read(favoritesControllerProvider.notifier)
          .ensureChecked(FavoriteType.business, businessId);
    }

    return details;
  },
);

/// Fetches paginated active branches for a specific business ID.
final businessBranchesProvider =
    FutureProvider.autoDispose.family<PaginatedBusinessBranches, String>(
  (ref, businessId) {
    return ref
        .read(discoveryRepositoryProvider)
        .getBusinessBranches(businessId: businessId);
  },
);

/// Fetches branch details for a specific branch ID.
final branchDetailsProvider =
    FutureProvider.autoDispose.family<BranchDetailsDto, String>(
  (ref, branchId) {
    return ref.read(discoveryRepositoryProvider).getBranchDetails(branchId);
  },
);

/// Fetches active services for a specific branch ID.
final branchServicesProvider =
    FutureProvider.autoDispose.family<PaginatedBranchServices, String>(
  (ref, branchId) {
    return ref
        .read(discoveryRepositoryProvider)
        .getBranchServices(branchId: branchId);
  },
);

/// Fetches public reviews for a specific business ID.
final businessReviewsProvider =
    FutureProvider.autoDispose.family<BusinessReviewsPageDto, String>(
  (ref, businessId) {
    return ref
        .read(discoveryRepositoryProvider)
        .getBusinessReviews(businessId: businessId);
  },
);

