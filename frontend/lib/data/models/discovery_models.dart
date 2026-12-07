import 'home_models.dart';

class BranchDto {
  final String id;
  final String name;
  final String address;
  final String? city;
  final double latitude;
  final double longitude;
  final String? phone;

  const BranchDto({
    required this.id,
    required this.name,
    required this.address,
    this.city,
    required this.latitude,
    required this.longitude,
    this.phone,
  });

  factory BranchDto.fromJson(Map<String, dynamic> json) {
    return BranchDto(
      id: json['id']?.toString() ?? '',
      name: json['name']?.toString() ?? '',
      address: json['address']?.toString() ?? '',
      city: json['city']?.toString(),
      latitude: asNullableDouble(json['latitude']) ?? 0,
      longitude: asNullableDouble(json['longitude']) ?? 0,
      phone: json['phone']?.toString(),
    );
  }

  String formatLocation() {
    if (city != null && city!.trim().isNotEmpty) {
      return '$address, ${city!.trim()}';
    }
    return address;
  }
}

class BusinessDetailsDto {
  final String id;
  final String name;
  final String? description;
  final String? logo;
  final List<CategoryDto> categories;
  final RatingSummaryDto rating;
  final List<BranchDto> branches;

  const BusinessDetailsDto({
    required this.id,
    required this.name,
    this.description,
    this.logo,
    required this.categories,
    required this.rating,
    required this.branches,
  });

  factory BusinessDetailsDto.fromJson(Map<String, dynamic> json) {
    return BusinessDetailsDto(
      id: json['id']?.toString() ?? '',
      name: json['name']?.toString() ?? '',
      description: json['description']?.toString(),
      logo: json['logo']?.toString(),
      categories: asJsonMapList(json['categories'])
          .map(CategoryDto.fromJson)
          .toList(),
      rating: RatingSummaryDto.fromJson(asJsonMap(json['rating'])),
      branches: asJsonMapList(json['branches'])
          .map(BranchDto.fromJson)
          .toList(),
    );
  }
}

class PaginatedBusinessBranches {
  final String businessId;
  final String businessName;
  final List<BranchDto> items;
  final PaginationMeta pagination;

  const PaginatedBusinessBranches({
    required this.businessId,
    required this.businessName,
    required this.items,
    required this.pagination,
  });

  factory PaginatedBusinessBranches.fromJson(Map<String, dynamic> json) {
    final business = asJsonMap(json['business']);
    return PaginatedBusinessBranches(
      businessId: business['id']?.toString() ?? '',
      businessName: business['name']?.toString() ?? '',
      items: asJsonMapList(json['items']).map(BranchDto.fromJson).toList(),
      pagination: PaginationMeta.fromJson(asJsonMap(json['pagination'])),
    );
  }
}

class BranchDetailsDto {
  final String id;
  final String name;
  final String address;
  final String? city;
  final double latitude;
  final double longitude;
  final String? phone;
  final BusinessSummaryDto business;
  final List<BranchServiceDto> services;

  const BranchDetailsDto({
    required this.id,
    required this.name,
    required this.address,
    this.city,
    required this.latitude,
    required this.longitude,
    this.phone,
    required this.business,
    required this.services,
  });

  factory BranchDetailsDto.fromJson(Map<String, dynamic> json) {
    return BranchDetailsDto(
      id: json['id']?.toString() ?? '',
      name: json['name']?.toString() ?? '',
      address: json['address']?.toString() ?? '',
      city: json['city']?.toString(),
      latitude: asNullableDouble(json['latitude']) ?? 0,
      longitude: asNullableDouble(json['longitude']) ?? 0,
      phone: json['phone']?.toString(),
      business: BusinessSummaryDto.fromJson(asJsonMap(json['business'])),
      services: asJsonMapList(json['services'])
          .map(BranchServiceDto.fromJson)
          .toList(),
    );
  }
}

class PaginatedBranchServices {
  final List<BranchServiceDto> items;
  final PaginationMeta pagination;

  const PaginatedBranchServices({
    required this.items,
    required this.pagination,
  });

  factory PaginatedBranchServices.fromJson(Map<String, dynamic> json) {
    return PaginatedBranchServices(
      items: asJsonMapList(json['items'])
          .map(BranchServiceDto.fromJson)
          .toList(),
      pagination: PaginationMeta.fromJson(asJsonMap(json['pagination'])),
    );
  }
}

class CategoryBusinessItemDto {
  final String id;
  final String name;
  final String? description;
  final String? logo;
  final List<CategoryDto> categories;
  final RatingSummaryDto rating;
  final List<BranchDto> branches;

  const CategoryBusinessItemDto({
    required this.id,
    required this.name,
    this.description,
    this.logo,
    required this.categories,
    required this.rating,
    required this.branches,
  });

  factory CategoryBusinessItemDto.fromJson(Map<String, dynamic> json) {
    return CategoryBusinessItemDto(
      id: json['id']?.toString() ?? '',
      name: json['name']?.toString() ?? '',
      description: json['description']?.toString(),
      logo: json['logo']?.toString(),
      categories: asJsonMapList(json['categories'])
          .map(CategoryDto.fromJson)
          .toList(),
      rating: RatingSummaryDto.fromJson(asJsonMap(json['rating'])),
      branches: asJsonMapList(json['branches']).map(BranchDto.fromJson).toList(),
    );
  }
}

class PaginatedCategoryBusinesses {
  final List<CategoryBusinessItemDto> items;
  final PaginationMeta pagination;

  const PaginatedCategoryBusinesses({
    required this.items,
    required this.pagination,
  });

  factory PaginatedCategoryBusinesses.fromJson(Map<String, dynamic> json) {
    return PaginatedCategoryBusinesses(
      items: asJsonMapList(json['items'])
          .map(CategoryBusinessItemDto.fromJson)
          .toList(),
      pagination: PaginationMeta.fromJson(asJsonMap(json['pagination'])),
    );
  }
}

class SearchNearestBranchDto {
  final String id;
  final String name;
  final String? city;
  final double distanceKm;

  const SearchNearestBranchDto({
    required this.id,
    required this.name,
    this.city,
    required this.distanceKm,
  });

  factory SearchNearestBranchDto.fromJson(Map<String, dynamic> json) {
    return SearchNearestBranchDto(
      id: json['id']?.toString() ?? '',
      name: json['name']?.toString() ?? '',
      city: json['city']?.toString(),
      distanceKm: asNullableDouble(json['distanceKm']) ?? 0,
    );
  }
}

class SearchBusinessItemDto {
  final String id;
  final String name;
  final String? description;
  final String? logo;
  final List<CategoryDto> categories;
  final SearchNearestBranchDto? nearestBranch;

  const SearchBusinessItemDto({
    required this.id,
    required this.name,
    this.description,
    this.logo,
    required this.categories,
    this.nearestBranch,
  });

  factory SearchBusinessItemDto.fromJson(Map<String, dynamic> json) {
    final nearestRaw = json['nearestBranch'];
    return SearchBusinessItemDto(
      id: json['id']?.toString() ?? '',
      name: json['name']?.toString() ?? '',
      description: json['description']?.toString(),
      logo: json['logo']?.toString(),
      categories: asJsonMapList(json['categories'])
          .map(CategoryDto.fromJson)
          .toList(),
      nearestBranch: nearestRaw is Map
          ? SearchNearestBranchDto.fromJson(asJsonMap(nearestRaw))
          : null,
    );
  }
}

class SearchServiceItemDto {
  final String serviceId;
  final String serviceName;
  final String? serviceDescription;
  final BusinessSummaryDto business;
  final String branchId;
  final String branchName;
  final String branchAddress;
  final String? branchCity;
  final double? distanceKm;
  final double price;
  final int durationMinutes;
  final bool queueEnabled;
  final bool appointmentEnabled;

  const SearchServiceItemDto({
    required this.serviceId,
    required this.serviceName,
    this.serviceDescription,
    required this.business,
    required this.branchId,
    required this.branchName,
    required this.branchAddress,
    this.branchCity,
    this.distanceKm,
    required this.price,
    required this.durationMinutes,
    required this.queueEnabled,
    required this.appointmentEnabled,
  });

  factory SearchServiceItemDto.fromJson(Map<String, dynamic> json) {
    final service = asJsonMap(json['service']);
    final branch = asJsonMap(json['branch']);
    return SearchServiceItemDto(
      serviceId: service['id']?.toString() ?? '',
      serviceName: service['name']?.toString() ?? '',
      serviceDescription: service['description']?.toString(),
      business: BusinessSummaryDto.fromJson(asJsonMap(json['business'])),
      branchId: branch['id']?.toString() ?? '',
      branchName: branch['name']?.toString() ?? '',
      branchAddress: branch['address']?.toString() ?? '',
      branchCity: branch['city']?.toString(),
      distanceKm: asNullableDouble(branch['distanceKm']),
      price: asNullableDouble(json['price']) ?? 0,
      durationMinutes: asInt(json['durationMinutes']),
      queueEnabled: json['queueEnabled'] == true,
      appointmentEnabled: json['appointmentEnabled'] == true,
    );
  }
}

class SearchResultsDto {
  final List<SearchBusinessItemDto> businesses;
  final PaginationMeta businessesPagination;
  final List<SearchServiceItemDto> services;
  final PaginationMeta servicesPagination;

  const SearchResultsDto({
    required this.businesses,
    required this.businessesPagination,
    required this.services,
    required this.servicesPagination,
  });

  factory SearchResultsDto.fromJson(Map<String, dynamic> json) {
    final businessesMap = asJsonMap(json['businesses']);
    final servicesMap = asJsonMap(json['services']);

    return SearchResultsDto(
      businesses: asJsonMapList(businessesMap['items'])
          .map(SearchBusinessItemDto.fromJson)
          .toList(),
      businessesPagination: PaginationMeta.fromJson(
        asJsonMap(businessesMap['pagination']),
      ),
      services: asJsonMapList(servicesMap['items'])
          .map(SearchServiceItemDto.fromJson)
          .toList(),
      servicesPagination: PaginationMeta.fromJson(
        asJsonMap(servicesMap['pagination']),
      ),
    );
  }
}

class ReviewSummaryAggregateDto {
  final double? average;
  final int reviewCount;
  final Map<int, int> distribution;

  const ReviewSummaryAggregateDto({
    required this.average,
    required this.reviewCount,
    required this.distribution,
  });

  factory ReviewSummaryAggregateDto.fromJson(Map<String, dynamic> json) {
    final rawDist = asJsonMap(json['distribution']);
    final parsedDist = <int, int>{};
    for (var star = 1; star <= 5; star++) {
      parsedDist[star] = asInt(rawDist['$star']);
    }
    return ReviewSummaryAggregateDto(
      average: asNullableDouble(json['average']),
      reviewCount: asInt(json['reviewCount']),
      distribution: parsedDist,
    );
  }
}

class PublicReviewDto {
  final String id;
  final int rating;
  final String? comment;
  final List<String> tags;
  final DateTime? createdAt;
  final String customerName;
  final String? customerAvatarUrl;
  final String branchId;
  final String branchName;
  final String? serviceName;
  final String? businessResponseText;

  const PublicReviewDto({
    required this.id,
    required this.rating,
    this.comment,
    required this.tags,
    this.createdAt,
    required this.customerName,
    this.customerAvatarUrl,
    required this.branchId,
    required this.branchName,
    this.serviceName,
    this.businessResponseText,
  });

  factory PublicReviewDto.fromJson(Map<String, dynamic> json) {
    final customer = asJsonMap(json['customer']);
    final branch = asJsonMap(json['branch']);
    final service = json['service'];
    final response = json['businessResponse'];
    final rawTags = json['tags'];
    return PublicReviewDto(
      id: json['id']?.toString() ?? '',
      rating: asInt(json['rating']),
      comment: json['comment']?.toString(),
      tags: rawTags is List
          ? rawTags.map((e) => e.toString()).toList()
          : const [],
      createdAt: DateTime.tryParse(json['createdAt']?.toString() ?? ''),
      customerName: customer['fullName']?.toString() ?? 'Customer',
      customerAvatarUrl: customer['avatarUrl']?.toString(),
      branchId: branch['id']?.toString() ?? '',
      branchName: branch['name']?.toString() ?? '',
      serviceName: service is Map ? service['name']?.toString() : null,
      businessResponseText:
          response is Map ? response['text']?.toString() : null,
    );
  }
}

class BusinessReviewsPageDto {
  final ReviewSummaryAggregateDto summary;
  final List<PublicReviewDto> items;
  final PaginationMeta pagination;

  const BusinessReviewsPageDto({
    required this.summary,
    required this.items,
    required this.pagination,
  });

  factory BusinessReviewsPageDto.fromJson(Map<String, dynamic> json) {
    return BusinessReviewsPageDto(
      summary: ReviewSummaryAggregateDto.fromJson(asJsonMap(json['summary'])),
      items: asJsonMapList(json['items']).map(PublicReviewDto.fromJson).toList(),
      pagination: PaginationMeta.fromJson(asJsonMap(json['pagination'])),
    );
  }
}
