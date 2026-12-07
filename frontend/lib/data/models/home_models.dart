Map<String, dynamic> asJsonMap(dynamic raw) {
  if (raw is Map<String, dynamic>) return raw;
  if (raw is Map) return Map<String, dynamic>.from(raw);
  return const <String, dynamic>{};
}

List<Map<String, dynamic>> asJsonMapList(dynamic raw) {
  if (raw is! List) return const [];
  return raw.whereType<Map>().map(asJsonMap).toList();
}

double? asNullableDouble(dynamic value) {
  if (value is num) return value.toDouble();
  if (value is String) return double.tryParse(value);
  return null;
}

int asInt(dynamic value, {int fallback = 0}) {
  if (value is int) return value;
  if (value is num) return value.toInt();
  if (value is String) return int.tryParse(value) ?? fallback;
  return fallback;
}

class PaginationMeta {
  final int page;
  final int limit;
  final int total;
  final int totalPages;
  final bool hasNext;
  final double? radiusKm;

  const PaginationMeta({
    required this.page,
    required this.limit,
    required this.total,
    required this.totalPages,
    required this.hasNext,
    this.radiusKm,
  });

  factory PaginationMeta.fromJson(Map<String, dynamic> json) {
    return PaginationMeta(
      page: asInt(json['page'], fallback: 1),
      limit: asInt(json['limit'], fallback: 20),
      total: asInt(json['total']),
      totalPages: asInt(json['totalPages']),
      hasNext: json['hasNext'] == true,
      radiusKm: asNullableDouble(json['radiusKm']),
    );
  }
}

class CategoryDto {
  final String id;
  final String name;
  final String? icon;

  const CategoryDto({
    required this.id,
    required this.name,
    this.icon,
  });

  factory CategoryDto.fromJson(Map<String, dynamic> json) {
    return CategoryDto(
      id: json['id']?.toString() ?? '',
      name: json['name']?.toString() ?? '',
      icon: json['icon']?.toString(),
    );
  }
}

class RatingSummaryDto {
  final double? average;
  final int reviewCount;

  const RatingSummaryDto({
    required this.average,
    required this.reviewCount,
  });

  factory RatingSummaryDto.fromJson(Map<String, dynamic> json) {
    return RatingSummaryDto(
      average: asNullableDouble(json['average']),
      reviewCount: asInt(json['reviewCount']),
    );
  }

  String formatDisplay() {
    if (average == null || reviewCount == 0) {
      return 'New (0 reviews)';
    }
    return '${average!.toStringAsFixed(1)} ($reviewCount ${_pluralizeReviews(reviewCount)})';
  }

  static String _pluralizeReviews(int count) =>
      count == 1 ? 'review' : 'reviews';
}

class BusinessSummaryDto {
  final String id;
  final String name;
  final String? description;
  final String? logo;

  const BusinessSummaryDto({
    required this.id,
    required this.name,
    this.description,
    this.logo,
  });

  factory BusinessSummaryDto.fromJson(Map<String, dynamic> json) {
    return BusinessSummaryDto(
      id: json['id']?.toString() ?? '',
      name: json['name']?.toString() ?? '',
      description: json['description']?.toString(),
      logo: json['logo']?.toString(),
    );
  }
}

class BranchServiceDto {
  final String id;
  final String? branchServiceId;
  final String name;
  final String? description;
  final double price;
  final int durationMinutes;
  final bool queueEnabled;
  final bool appointmentEnabled;

  const BranchServiceDto({
    required this.id,
    this.branchServiceId,
    required this.name,
    this.description,
    required this.price,
    required this.durationMinutes,
    required this.queueEnabled,
    required this.appointmentEnabled,
  });

  String get submissionServiceId =>
      (branchServiceId != null && branchServiceId!.isNotEmpty)
          ? branchServiceId!
          : id;

  factory BranchServiceDto.fromJson(Map<String, dynamic> json) {
    final rawBranchServiceId = json['branchServiceId']?.toString().trim();
    return BranchServiceDto(
      id: json['id']?.toString() ?? '',
      branchServiceId:
          (rawBranchServiceId != null && rawBranchServiceId.isNotEmpty)
              ? rawBranchServiceId
              : null,
      name: json['name']?.toString() ?? '',
      description: json['description']?.toString(),
      price: asNullableDouble(json['price']) ?? 0,
      durationMinutes: asInt(json['durationMinutes']),
      queueEnabled: json['queueEnabled'] == true,
      appointmentEnabled: json['appointmentEnabled'] == true,
    );
  }

  String formatPriceAndDuration() {
    final priceLabel =
        price == price.roundToDouble() ? price.toInt().toString() : price.toStringAsFixed(2);
    return '₹$priceLabel • $durationMinutes min';
  }
}

class NearbyBranchDto {
  final String id;
  final String name;
  final String address;
  final String? city;
  final double latitude;
  final double longitude;
  final double distanceKm;

  const NearbyBranchDto({
    required this.id,
    required this.name,
    required this.address,
    this.city,
    required this.latitude,
    required this.longitude,
    required this.distanceKm,
  });

  factory NearbyBranchDto.fromJson(Map<String, dynamic> json) {
    return NearbyBranchDto(
      id: json['id']?.toString() ?? '',
      name: json['name']?.toString() ?? '',
      address: json['address']?.toString() ?? '',
      city: json['city']?.toString(),
      latitude: asNullableDouble(json['latitude']) ?? 0,
      longitude: asNullableDouble(json['longitude']) ?? 0,
      distanceKm: asNullableDouble(json['distanceKm']) ?? 0,
    );
  }

  String formatDistanceLocation() {
    final dist = '${distanceKm.toStringAsFixed(1)} km';
    final area = (city != null && city!.trim().isNotEmpty) ? city!.trim() : address;
    return area.isEmpty ? dist : '$dist • $area';
  }
}

class ActiveQueueSessionDto {
  final String id;
  final String serviceId;
  final String serviceName;
  final String status;
  final DateTime? startsAt;
  final DateTime? endsAt;
  final int currentTokenNumber;
  final int lastTokenNumber;

  const ActiveQueueSessionDto({
    required this.id,
    required this.serviceId,
    required this.serviceName,
    required this.status,
    this.startsAt,
    this.endsAt,
    required this.currentTokenNumber,
    required this.lastTokenNumber,
  });

  factory ActiveQueueSessionDto.fromJson(Map<String, dynamic> json) {
    return ActiveQueueSessionDto(
      id: json['id']?.toString() ?? '',
      serviceId: json['serviceId']?.toString() ?? '',
      serviceName: json['serviceName']?.toString() ?? '',
      status: json['status']?.toString() ?? '',
      startsAt: DateTime.tryParse(json['startsAt']?.toString() ?? ''),
      endsAt: DateTime.tryParse(json['endsAt']?.toString() ?? ''),
      currentTokenNumber: asInt(json['currentTokenNumber']),
      lastTokenNumber: asInt(json['lastTokenNumber']),
    );
  }
}

class NearbyBusinessDto {
  final BusinessSummaryDto business;
  final NearbyBranchDto branch;
  final RatingSummaryDto rating;
  final List<BranchServiceDto> services;
  final List<ActiveQueueSessionDto> activeQueueSessions;

  const NearbyBusinessDto({
    required this.business,
    required this.branch,
    required this.rating,
    required this.services,
    required this.activeQueueSessions,
  });

  factory NearbyBusinessDto.fromJson(Map<String, dynamic> json) {
    return NearbyBusinessDto(
      business: BusinessSummaryDto.fromJson(asJsonMap(json['business'])),
      branch: NearbyBranchDto.fromJson(asJsonMap(json['branch'])),
      rating: RatingSummaryDto.fromJson(asJsonMap(json['rating'])),
      services: asJsonMapList(json['services'])
          .map(BranchServiceDto.fromJson)
          .toList(),
      activeQueueSessions: asJsonMapList(json['activeQueueSessions'])
          .map(ActiveQueueSessionDto.fromJson)
          .toList(),
    );
  }

  bool get hasOpenQueueSession => activeQueueSessions.isNotEmpty;
}

class PaginatedNearbyBusinesses {
  final List<NearbyBusinessDto> items;
  final PaginationMeta pagination;

  const PaginatedNearbyBusinesses({
    required this.items,
    required this.pagination,
  });

  factory PaginatedNearbyBusinesses.fromJson(Map<String, dynamic> json) {
    return PaginatedNearbyBusinesses(
      items: asJsonMapList(json['items'])
          .map(NearbyBusinessDto.fromJson)
          .toList(),
      pagination: PaginationMeta.fromJson(asJsonMap(json['pagination'])),
    );
  }
}

class HomeCustomerDto {
  final String id;
  final String fullName;
  final String firstName;

  const HomeCustomerDto({
    required this.id,
    required this.fullName,
    required this.firstName,
  });

  factory HomeCustomerDto.fromJson(Map<String, dynamic> json) {
    return HomeCustomerDto(
      id: json['id']?.toString() ?? '',
      fullName: json['fullName']?.toString() ?? '',
      firstName: json['firstName']?.toString() ?? '',
    );
  }
}

class QueueEntryServiceDto {
  final String branchServiceId;
  final String name;
  final double price;
  final int durationMinutes;
  final int order;

  const QueueEntryServiceDto({
    required this.branchServiceId,
    required this.name,
    required this.price,
    required this.durationMinutes,
    required this.order,
  });

  factory QueueEntryServiceDto.fromJson(Map<String, dynamic> json) {
    return QueueEntryServiceDto(
      branchServiceId: json['branchServiceId']?.toString() ?? '',
      name: json['name']?.toString() ?? '',
      price: asNullableDouble(json['price']) ?? 0,
      durationMinutes: asInt(json['durationMinutes']),
      order: asInt(json['order']),
    );
  }
}

class ActiveQueueSummaryDto {
  final String id;
  final String entryType;
  final String status;
  final String? tokenDisplay;
  final String branchId;
  final String branchName;
  final String businessId;
  final String businessName;
  final String laneName;
  final List<QueueEntryServiceDto> services;

  const ActiveQueueSummaryDto({
    required this.id,
    required this.entryType,
    required this.status,
    this.tokenDisplay,
    required this.branchId,
    required this.branchName,
    required this.businessId,
    required this.businessName,
    required this.laneName,
    required this.services,
  });

  factory ActiveQueueSummaryDto.fromJson(Map<String, dynamic> json) {
    final branch = asJsonMap(json['branch']);
    final business = asJsonMap(branch['business']);
    final lane = asJsonMap(json['lane']);
    final token = asJsonMap(json['token']);
    final directDisplay = json['tokenDisplay']?.toString();
    final nestedDisplay = token['tokenDisplay']?.toString();

    return ActiveQueueSummaryDto(
      id: json['id']?.toString() ?? '',
      entryType: json['entryType']?.toString() ?? '',
      status: json['status']?.toString() ?? '',
      tokenDisplay: (directDisplay != null && directDisplay.isNotEmpty)
          ? directDisplay
          : (nestedDisplay != null && nestedDisplay.isNotEmpty)
              ? nestedDisplay
              : null,
      branchId: branch['id']?.toString() ?? '',
      branchName: branch['name']?.toString() ?? '',
      businessId: business['id']?.toString() ?? '',
      businessName: business['name']?.toString() ?? '',
      laneName: lane['name']?.toString() ?? '',
      services: asJsonMapList(json['services'])
          .map(QueueEntryServiceDto.fromJson)
          .toList(),
    );
  }
}

class AppointmentServiceSummaryDto {
  final String id;
  final String appointmentServiceId;
  final String branchServiceId;
  final String name;
  final double price;
  final int durationMinutes;

  const AppointmentServiceSummaryDto({
    required this.id,
    required this.appointmentServiceId,
    required this.branchServiceId,
    required this.name,
    required this.price,
    required this.durationMinutes,
  });

  factory AppointmentServiceSummaryDto.fromJson(Map<String, dynamic> json) {
    return AppointmentServiceSummaryDto(
      id: json['id']?.toString() ?? '',
      appointmentServiceId: json['appointmentServiceId']?.toString() ?? '',
      branchServiceId: json['branchServiceId']?.toString() ?? '',
      name: json['name']?.toString() ?? '',
      price: asNullableDouble(json['price']) ?? 0,
      durationMinutes: asInt(json['durationMinutes']),
    );
  }
}

class UpcomingAppointmentSummaryDto {
  final String id;
  final String bookingNumber;
  final String status;
  final DateTime? scheduledStart;
  final DateTime? scheduledEnd;
  final double totalPrice;
  final int totalDurationMinutes;
  final String branchId;
  final String branchName;
  final String businessId;
  final String businessName;
  final List<AppointmentServiceSummaryDto> services;

  const UpcomingAppointmentSummaryDto({
    required this.id,
    required this.bookingNumber,
    required this.status,
    this.scheduledStart,
    this.scheduledEnd,
    required this.totalPrice,
    required this.totalDurationMinutes,
    this.branchId = '',
    required this.branchName,
    required this.businessId,
    required this.businessName,
    required this.services,
  });

  factory UpcomingAppointmentSummaryDto.fromJson(Map<String, dynamic> json) {
    final branch = asJsonMap(json['branch']);
    final business = asJsonMap(branch['business']);
    return UpcomingAppointmentSummaryDto(
      id: json['id']?.toString() ?? '',
      bookingNumber: json['bookingNumber']?.toString() ?? '',
      status: json['status']?.toString() ?? '',
      scheduledStart:
          DateTime.tryParse(json['scheduledStart']?.toString() ?? ''),
      scheduledEnd: DateTime.tryParse(json['scheduledEnd']?.toString() ?? ''),
      totalPrice: asNullableDouble(json['totalPrice']) ?? 0,
      totalDurationMinutes: asInt(json['totalDurationMinutes']),
      branchId: branch['id']?.toString() ?? '',
      branchName: branch['name']?.toString() ?? '',
      businessId: business['id']?.toString() ?? '',
      businessName: business['name']?.toString() ?? '',
      services: asJsonMapList(json['services'])
          .map(AppointmentServiceSummaryDto.fromJson)
          .toList(),
    );
  }
}

class HomeDashboardDto {
  final HomeCustomerDto customer;
  final List<CategoryDto> categories;
  final PaginatedNearbyBusinesses nearbyBusinesses;
  final ActiveQueueSummaryDto? activeQueue;
  final UpcomingAppointmentSummaryDto? upcomingAppointment;
  final int unreadNotificationCount;

  const HomeDashboardDto({
    required this.customer,
    required this.categories,
    required this.nearbyBusinesses,
    this.activeQueue,
    this.upcomingAppointment,
    required this.unreadNotificationCount,
  });

  factory HomeDashboardDto.fromJson(Map<String, dynamic> json) {
    final activeQueueRaw = json['activeQueue'];
    final upcomingRaw = json['upcomingAppointment'];

    return HomeDashboardDto(
      customer: HomeCustomerDto.fromJson(asJsonMap(json['customer'])),
      categories: asJsonMapList(json['categories'])
          .map(CategoryDto.fromJson)
          .toList(),
      nearbyBusinesses: PaginatedNearbyBusinesses.fromJson(
        asJsonMap(json['nearbyBusinesses']),
      ),
      activeQueue: activeQueueRaw is Map
          ? ActiveQueueSummaryDto.fromJson(asJsonMap(activeQueueRaw))
          : null,
      upcomingAppointment: upcomingRaw is Map
          ? UpcomingAppointmentSummaryDto.fromJson(asJsonMap(upcomingRaw))
          : null,
      unreadNotificationCount: asInt(json['unreadNotificationCount']),
    );
  }
}
