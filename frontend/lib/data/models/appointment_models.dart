import 'home_models.dart';

DateTime? _parseUtcDateTime(dynamic raw) {
  if (raw == null) return null;
  if (raw is DateTime) return raw.toUtc();
  if (raw is String && raw.trim().isNotEmpty) {
    return DateTime.tryParse(raw.trim())?.toUtc();
  }
  return null;
}

String? _nonEmptyString(dynamic raw) {
  final value = raw?.toString().trim();
  if (value == null || value.isEmpty) return null;
  return value;
}

/// Customer appointment lifecycle statuses from the backend schema & services.
enum AppointmentStatus {
  confirmed('confirmed'),
  completed('completed'),
  cancelled('cancelled'),
  noShow('no_show'),
  unknown('unknown');

  final String apiValue;
  const AppointmentStatus(this.apiValue);

  static AppointmentStatus fromApi(String? raw) {
    final normalized = raw?.trim().toLowerCase();
    for (final value in AppointmentStatus.values) {
      if (value.apiValue == normalized) return value;
    }
    return AppointmentStatus.unknown;
  }

  bool get isConfirmed => this == confirmed;
  bool get isTerminal =>
      this == completed || this == cancelled || this == noShow;

  String get displayLabel {
    switch (this) {
      case AppointmentStatus.confirmed:
        return 'Confirmed';
      case AppointmentStatus.completed:
        return 'Completed';
      case AppointmentStatus.cancelled:
        return 'Cancelled';
      case AppointmentStatus.noShow:
        return 'No Show';
      case AppointmentStatus.unknown:
        return 'Unknown';
    }
  }
}

class AppointmentSlotBranchDto {
  final String id;
  final String name;
  final String timezone;
  final int slotIntervalMinutes;
  final int bufferMinutes;
  final int bookingCutoffMinutes;
  final int maxAdvanceBookingDays;

  const AppointmentSlotBranchDto({
    required this.id,
    required this.name,
    required this.timezone,
    required this.slotIntervalMinutes,
    required this.bufferMinutes,
    required this.bookingCutoffMinutes,
    required this.maxAdvanceBookingDays,
  });

  factory AppointmentSlotBranchDto.fromJson(Map<String, dynamic> json) {
    return AppointmentSlotBranchDto(
      id: json['id']?.toString() ?? '',
      name: json['name']?.toString() ?? '',
      timezone: json['timezone']?.toString() ?? 'UTC',
      slotIntervalMinutes: asInt(json['slotIntervalMinutes'], fallback: 15),
      bufferMinutes: asInt(json['bufferMinutes']),
      bookingCutoffMinutes: asInt(json['bookingCutoffMinutes']),
      maxAdvanceBookingDays: asInt(json['maxAdvanceBookingDays'], fallback: 30),
    );
  }
}

class AppointmentSlotServiceDto {
  final String branchServiceId;
  final String name;
  final double price;
  final int durationMinutes;
  final int serviceOrder;
  final DateTime? scheduledStart;
  final DateTime? scheduledEnd;

  const AppointmentSlotServiceDto({
    required this.branchServiceId,
    required this.name,
    required this.price,
    required this.durationMinutes,
    required this.serviceOrder,
    this.scheduledStart,
    this.scheduledEnd,
  });

  factory AppointmentSlotServiceDto.fromJson(Map<String, dynamic> json) {
    return AppointmentSlotServiceDto(
      branchServiceId: json['branchServiceId']?.toString() ?? '',
      name: json['name']?.toString() ?? '',
      price: asNullableDouble(json['price']) ?? 0,
      durationMinutes: asInt(json['durationMinutes']),
      serviceOrder: asInt(json['serviceOrder']),
      scheduledStart: _parseUtcDateTime(json['scheduledStart']),
      scheduledEnd: _parseUtcDateTime(json['scheduledEnd']),
    );
  }
}

class AppointmentSlotDto {
  final String rawScheduledStart;
  final DateTime scheduledStart;
  final DateTime scheduledEnd;
  final int totalDurationMinutes;
  final double totalPrice;
  final List<AppointmentSlotServiceDto> services;

  const AppointmentSlotDto({
    required this.rawScheduledStart,
    required this.scheduledStart,
    required this.scheduledEnd,
    required this.totalDurationMinutes,
    required this.totalPrice,
    required this.services,
  });

  factory AppointmentSlotDto.fromJson(Map<String, dynamic> json) {
    final rawStart = json['scheduledStart']?.toString() ?? '';
    final parsedStart = _parseUtcDateTime(rawStart) ?? DateTime.now().toUtc();
    final parsedEnd = _parseUtcDateTime(json['scheduledEnd']) ?? parsedStart;
    return AppointmentSlotDto(
      rawScheduledStart: rawStart,
      scheduledStart: parsedStart,
      scheduledEnd: parsedEnd,
      totalDurationMinutes: asInt(json['totalDurationMinutes']),
      totalPrice: asNullableDouble(json['totalPrice']) ?? 0,
      services: asJsonMapList(json['services'])
          .map(AppointmentSlotServiceDto.fromJson)
          .toList(),
    );
  }
}

class AppointmentAvailabilityDto {
  final AppointmentSlotBranchDto branch;
  final String date;
  final int totalDurationMinutes;
  final double totalPrice;
  final List<AppointmentSlotDto> slots;

  const AppointmentAvailabilityDto({
    required this.branch,
    required this.date,
    required this.totalDurationMinutes,
    required this.totalPrice,
    required this.slots,
  });

  factory AppointmentAvailabilityDto.fromJson(Map<String, dynamic> json) {
    return AppointmentAvailabilityDto(
      branch: AppointmentSlotBranchDto.fromJson(asJsonMap(json['branch'])),
      date: json['date']?.toString() ?? '',
      totalDurationMinutes: asInt(json['totalDurationMinutes']),
      totalPrice: asNullableDouble(json['totalPrice']) ?? 0,
      slots: asJsonMapList(json['slots'])
          .map(AppointmentSlotDto.fromJson)
          .toList(),
    );
  }
}

class AppointmentCheckInTokenDto {
  final String tokenDisplay;
  final String status;

  const AppointmentCheckInTokenDto({
    required this.tokenDisplay,
    required this.status,
  });

  factory AppointmentCheckInTokenDto.fromJson(Map<String, dynamic> json) {
    return AppointmentCheckInTokenDto(
      tokenDisplay: json['tokenDisplay']?.toString() ?? '',
      status: json['status']?.toString() ?? '',
    );
  }
}

class AppointmentServiceCheckInDto {
  final String queueEntryId;
  final String status;
  final DateTime? checkedInAt;
  final AppointmentCheckInTokenDto? token;

  const AppointmentServiceCheckInDto({
    required this.queueEntryId,
    required this.status,
    this.checkedInAt,
    this.token,
  });

  factory AppointmentServiceCheckInDto.fromJson(Map<String, dynamic> json) {
    final rawToken = json['token'];
    return AppointmentServiceCheckInDto(
      queueEntryId: json['queueEntryId']?.toString() ?? '',
      status: json['status']?.toString() ?? '',
      checkedInAt: _parseUtcDateTime(json['checkedInAt']),
      token: rawToken is Map
          ? AppointmentCheckInTokenDto.fromJson(asJsonMap(rawToken))
          : null,
    );
  }
}

class AppointmentServiceDetailDto {
  final String id;
  final String branchServiceId;
  final String serviceId;
  final String name;
  final double price;
  final int durationMinutes;
  final int serviceOrder;
  final DateTime? scheduledStart;
  final DateTime? scheduledEnd;
  final bool? checkedIn;
  final AppointmentServiceCheckInDto? checkIn;

  const AppointmentServiceDetailDto({
    required this.id,
    required this.branchServiceId,
    required this.serviceId,
    required this.name,
    required this.price,
    required this.durationMinutes,
    required this.serviceOrder,
    this.scheduledStart,
    this.scheduledEnd,
    this.checkedIn,
    this.checkIn,
  });

  bool get hasQueueCheckIn => checkedIn == true || checkIn != null;

  factory AppointmentServiceDetailDto.fromJson(Map<String, dynamic> json) {
    final rawCheckIn = json['checkIn'];
    return AppointmentServiceDetailDto(
      id: json['id']?.toString() ?? '',
      branchServiceId: json['branchServiceId']?.toString() ?? '',
      serviceId: json['serviceId']?.toString() ?? '',
      name: json['name']?.toString() ?? '',
      price: asNullableDouble(json['price']) ?? 0,
      durationMinutes: asInt(json['durationMinutes']),
      serviceOrder: asInt(json['serviceOrder']),
      scheduledStart: _parseUtcDateTime(json['scheduledStart']),
      scheduledEnd: _parseUtcDateTime(json['scheduledEnd']),
      checkedIn: json['checkedIn'] is bool ? json['checkedIn'] as bool : null,
      checkIn: rawCheckIn is Map
          ? AppointmentServiceCheckInDto.fromJson(asJsonMap(rawCheckIn))
          : null,
    );
  }
}

class AppointmentBranchDto {
  final String id;
  final String name;
  final String address;
  final String? city;
  final String? phone;
  final String? timezone;
  final BusinessSummaryDto business;

  const AppointmentBranchDto({
    required this.id,
    required this.name,
    required this.address,
    this.city,
    this.phone,
    this.timezone,
    required this.business,
  });

  String formatLocation() {
    if (city != null && city!.trim().isNotEmpty) {
      return '$address, $city';
    }
    return address;
  }

  factory AppointmentBranchDto.fromJson(Map<String, dynamic> json) {
    return AppointmentBranchDto(
      id: json['id']?.toString() ?? '',
      name: json['name']?.toString() ?? '',
      address: json['address']?.toString() ?? '',
      city: _nonEmptyString(json['city']),
      phone: _nonEmptyString(json['phone']),
      timezone: _nonEmptyString(json['timezone']),
      business: BusinessSummaryDto.fromJson(asJsonMap(json['business'])),
    );
  }
}

class AppointmentStaffDto {
  final String? id;
  final String fullName;
  final String? role;

  const AppointmentStaffDto({
    this.id,
    required this.fullName,
    this.role,
  });

  factory AppointmentStaffDto.fromJson(Map<String, dynamic> json) {
    return AppointmentStaffDto(
      id: _nonEmptyString(json['id']),
      fullName: json['fullName']?.toString() ?? json['name']?.toString() ?? '',
      role: _nonEmptyString(json['role']),
    );
  }
}

class CustomerAppointmentDto {
  final String id;
  final String bookingNumber;
  final AppointmentStatus status;
  final DateTime scheduledStart;
  final DateTime scheduledEnd;
  final double totalPrice;
  final int totalDurationMinutes;
  final String? cancellationReason;
  final String? cancellationNotes;
  final DateTime? cancelledAt;
  final DateTime? createdAt;
  final DateTime? updatedAt;
  final AppointmentBranchDto branch;
  final List<AppointmentServiceDetailDto> services;
  final AppointmentStaffDto? assignedStaff;

  const CustomerAppointmentDto({
    required this.id,
    required this.bookingNumber,
    required this.status,
    required this.scheduledStart,
    required this.scheduledEnd,
    required this.totalPrice,
    required this.totalDurationMinutes,
    this.cancellationReason,
    this.cancellationNotes,
    this.cancelledAt,
    this.createdAt,
    this.updatedAt,
    required this.branch,
    required this.services,
    this.assignedStaff,
  });

  bool get hasAnyCheckIn => services.any((s) => s.hasQueueCheckIn);

  /// Customers may only cancel or reschedule confirmed appointments that have no
  /// associated queue entries (even terminal queue entries).
  bool get isEligibleForCustomerMutation =>
      status == AppointmentStatus.confirmed && !hasAnyCheckIn;

  List<String> get orderedBranchServiceIds => services
      .map((s) => s.branchServiceId)
      .where((id) => id.isNotEmpty)
      .toList();

  String get servicesTitle {
    if (services.isEmpty) return branch.business.name;
    return services.map((s) => s.name).join(', ');
  }

  factory CustomerAppointmentDto.fromJson(Map<String, dynamic> json) {
    final start = _parseUtcDateTime(json['scheduledStart']) ?? DateTime.now().toUtc();
    final end = _parseUtcDateTime(json['scheduledEnd']) ?? start;
    final rawStaff = json['assignedStaff'];
    return CustomerAppointmentDto(
      id: json['id']?.toString() ?? '',
      bookingNumber: json['bookingNumber']?.toString() ?? '',
      status: AppointmentStatus.fromApi(json['status']?.toString()),
      scheduledStart: start,
      scheduledEnd: end,
      totalPrice: asNullableDouble(json['totalPrice']) ?? 0,
      totalDurationMinutes: asInt(json['totalDurationMinutes']),
      cancellationReason: _nonEmptyString(json['cancellationReason']),
      cancellationNotes: _nonEmptyString(json['cancellationNotes']),
      cancelledAt: _parseUtcDateTime(json['cancelledAt']),
      createdAt: _parseUtcDateTime(json['createdAt']),
      updatedAt: _parseUtcDateTime(json['updatedAt']),
      branch: AppointmentBranchDto.fromJson(asJsonMap(json['branch'])),
      services: asJsonMapList(json['services'])
          .map(AppointmentServiceDetailDto.fromJson)
          .toList(),
      assignedStaff: rawStaff is Map
          ? AppointmentStaffDto.fromJson(asJsonMap(rawStaff))
          : null,
    );
  }
}

class BookAppointmentResponseDto {
  final CustomerAppointmentDto appointment;
  final bool wasReplayed;

  const BookAppointmentResponseDto({
    required this.appointment,
    this.wasReplayed = false,
  });
}

class PaginatedAppointmentsDto {
  final List<CustomerAppointmentDto> items;
  final PaginationMeta pagination;

  const PaginatedAppointmentsDto({
    required this.items,
    required this.pagination,
  });

  factory PaginatedAppointmentsDto.fromJson(Map<String, dynamic> json) {
    return PaginatedAppointmentsDto(
      items: asJsonMapList(json['items'])
          .map(CustomerAppointmentDto.fromJson)
          .toList(),
      pagination: PaginationMeta.fromJson(asJsonMap(json['pagination'])),
    );
  }
}
