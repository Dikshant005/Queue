import 'appointment_models.dart';
import 'home_models.dart';
import 'queue_models.dart';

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

/// Top-level customer activity domains supported by `/api/v1/activity`.
enum ActivityType {
  queue('QUEUE'),
  appointment('APPOINTMENT');

  final String apiValue;
  const ActivityType(this.apiValue);

  static ActivityType? tryFromApi(String? raw) {
    final normalized = raw?.trim().toUpperCase();
    for (final value in ActivityType.values) {
      if (value.apiValue == normalized) return value;
    }
    return null;
  }

  static ActivityType fromApi(String? raw) {
    return tryFromApi(raw) ?? ActivityType.queue;
  }

  String get displayLabel {
    switch (this) {
      case ActivityType.queue:
        return 'Queue';
      case ActivityType.appointment:
        return 'Appointment';
    }
  }
}

/// Source entity discriminator returned inside `CustomerActivityItem.sourceEntity`.
enum ActivitySourceKind {
  queueEntry('QUEUE_ENTRY'),
  appointment('APPOINTMENT');

  final String apiValue;
  const ActivitySourceKind(this.apiValue);

  static ActivitySourceKind? tryFromApi(String? raw) {
    final normalized = raw?.trim().toUpperCase();
    for (final value in ActivitySourceKind.values) {
      if (value.apiValue == normalized) return value;
    }
    return null;
  }
}

/// Validated typed activity identifier (`queue:<uuid>` or `appointment:<uuid>`).
class ParsedActivityId {
  static final RegExp _pattern = RegExp(
    r'^(queue|appointment):([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$',
    caseSensitive: false,
  );

  final String raw;
  final ActivityType activityType;
  final String entityId;

  const ParsedActivityId({
    required this.raw,
    required this.activityType,
    required this.entityId,
  });

  static ParsedActivityId? tryParse(String? input) {
    final trimmed = input?.trim();
    if (trimmed == null || trimmed.isEmpty) return null;
    final match = _pattern.firstMatch(trimmed);
    if (match == null) return null;
    final prefix = match.group(1)!.toLowerCase();
    final uuid = match.group(2)!.toLowerCase();
    final type =
        prefix == 'queue' ? ActivityType.queue : ActivityType.appointment;
    return ParsedActivityId(
      raw: '$prefix:$uuid',
      activityType: type,
      entityId: uuid,
    );
  }

  static ParsedActivityId parse(String input) {
    final parsed = tryParse(input);
    if (parsed == null) {
      throw const FormatException(
        'activityId must match queue:<uuid> or appointment:<uuid>.',
      );
    }
    return parsed;
  }

  @override
  bool operator ==(Object other) {
    return other is ParsedActivityId &&
        other.raw == raw &&
        other.activityType == activityType &&
        other.entityId == entityId;
  }

  @override
  int get hashCode => Object.hash(raw, activityType, entityId);
}

/// Exact status filter values accepted by `GET /api/v1/activity?status=...`.
enum ActivityStatusFilter {
  pendingApproval('PENDING_APPROVAL'),
  waiting('WAITING'),
  called('CALLED'),
  readyForService('READY_FOR_SERVICE'),
  inService('IN_SERVICE'),
  declined('DECLINED'),
  confirmed('CONFIRMED'),
  completed('COMPLETED'),
  cancelled('CANCELLED'),
  noShow('NO_SHOW');

  final String apiValue;
  const ActivityStatusFilter(this.apiValue);

  static ActivityStatusFilter? tryFromApi(String? raw) {
    final normalized = raw?.trim().toUpperCase();
    for (final value in ActivityStatusFilter.values) {
      if (value.apiValue == normalized) return value;
    }
    return null;
  }

  bool supportsType(ActivityType? type) {
    if (type == null) return true;
    switch (type) {
      case ActivityType.queue:
        return this != ActivityStatusFilter.confirmed;
      case ActivityType.appointment:
        return this == ActivityStatusFilter.confirmed ||
            this == ActivityStatusFilter.completed ||
            this == ActivityStatusFilter.cancelled ||
            this == ActivityStatusFilter.noShow;
    }
  }

  static List<ActivityStatusFilter> valuesForType(ActivityType? type) {
    return ActivityStatusFilter.values
        .where((status) => status.supportsType(type))
        .toList();
  }

  String get displayLabel {
    switch (this) {
      case ActivityStatusFilter.pendingApproval:
        return 'Pending Approval';
      case ActivityStatusFilter.waiting:
        return 'Waiting';
      case ActivityStatusFilter.called:
        return 'Called';
      case ActivityStatusFilter.readyForService:
        return 'Ready for Service';
      case ActivityStatusFilter.inService:
        return 'In Service';
      case ActivityStatusFilter.declined:
        return 'Declined';
      case ActivityStatusFilter.confirmed:
        return 'Confirmed';
      case ActivityStatusFilter.completed:
        return 'Completed';
      case ActivityStatusFilter.cancelled:
        return 'Cancelled';
      case ActivityStatusFilter.noShow:
        return 'No Show';
    }
  }
}

/// Query filters supported by `GET /api/v1/activity`.
class ActivityFeedFilter {
  static final RegExp _datePattern = RegExp(r'^\d{4}-\d{2}-\d{2}$');

  final ActivityType? type;
  final ActivityStatusFilter? status;
  final String? fromDate;
  final String? toDate;

  const ActivityFeedFilter({
    this.type,
    this.status,
    this.fromDate,
    this.toDate,
  });

  bool get hasActiveFilters =>
      type != null ||
      status != null ||
      (fromDate != null && fromDate!.isNotEmpty) ||
      (toDate != null && toDate!.isNotEmpty);

  bool get hasDateFilter =>
      (fromDate != null && fromDate!.isNotEmpty) ||
      (toDate != null && toDate!.isNotEmpty);

  ActivityFeedFilter copyWith({
    ActivityType? type,
    bool clearType = false,
    ActivityStatusFilter? status,
    bool clearStatus = false,
    String? fromDate,
    bool clearFromDate = false,
    String? toDate,
    bool clearToDate = false,
  }) {
    return ActivityFeedFilter(
      type: clearType ? null : (type ?? this.type),
      status: clearStatus ? null : (status ?? this.status),
      fromDate: clearFromDate ? null : (fromDate ?? this.fromDate),
      toDate: clearToDate ? null : (toDate ?? this.toDate),
    );
  }

  static bool isValidDateString(String? value) {
    if (value == null || !_datePattern.hasMatch(value)) return false;
    final parts = value.split('-').map(int.parse).toList();
    final year = parts[0];
    final month = parts[1];
    final day = parts[2];
    final dt = DateTime.utc(year, month, day);
    return dt.year == year && dt.month == month && dt.day == day;
  }

  static bool isValidDateRange(String? fromDate, String? toDate) {
    if (fromDate != null && !isValidDateString(fromDate)) return false;
    if (toDate != null && !isValidDateString(toDate)) return false;
    if (fromDate != null && toDate != null && fromDate.compareTo(toDate) > 0) {
      return false;
    }
    return true;
  }

  Map<String, dynamic> toQueryParameters({
    required int page,
    required int limit,
  }) {
    final params = <String, dynamic>{
      'page': page,
      'limit': limit,
    };
    if (type != null) {
      params['type'] = type!.apiValue;
    }
    if (status != null) {
      params['status'] = status!.apiValue;
    }
    if (fromDate != null && fromDate!.isNotEmpty) {
      params['fromDate'] = fromDate;
    }
    if (toDate != null && toDate!.isNotEmpty) {
      params['toDate'] = toDate;
    }
    return params;
  }

  @override
  bool operator ==(Object other) {
    return other is ActivityFeedFilter &&
        other.type == type &&
        other.status == status &&
        other.fromDate == fromDate &&
        other.toDate == toDate;
  }

  @override
  int get hashCode => Object.hash(type, status, fromDate, toDate);
}

class ActivitySourceEntityDto {
  final ActivitySourceKind kind;
  final String id;

  const ActivitySourceEntityDto({
    required this.kind,
    required this.id,
  });

  factory ActivitySourceEntityDto.fromJson(Map<String, dynamic> json) {
    return ActivitySourceEntityDto(
      kind: ActivitySourceKind.tryFromApi(json['kind']?.toString()) ??
          ActivitySourceKind.queueEntry,
      id: json['id']?.toString() ?? '',
    );
  }
}

class ActivityBranchBusinessDto {
  final String id;
  final String name;
  final String? logo;

  const ActivityBranchBusinessDto({
    required this.id,
    required this.name,
    this.logo,
  });

  factory ActivityBranchBusinessDto.fromJson(Map<String, dynamic> json) {
    return ActivityBranchBusinessDto(
      id: json['id']?.toString() ?? '',
      name: json['name']?.toString() ?? '',
      logo: _nonEmptyString(json['logo']),
    );
  }
}

class ActivityBranchDto {
  final String id;
  final String name;
  final String? address;
  final String? city;
  final String? timezone;
  final ActivityBranchBusinessDto business;

  const ActivityBranchDto({
    required this.id,
    required this.name,
    this.address,
    this.city,
    this.timezone,
    required this.business,
  });

  factory ActivityBranchDto.fromJson(Map<String, dynamic> json) {
    return ActivityBranchDto(
      id: json['id']?.toString() ?? '',
      name: json['name']?.toString() ?? '',
      address: _nonEmptyString(json['address']),
      city: _nonEmptyString(json['city']),
      timezone: _nonEmptyString(json['timezone']),
      business:
          ActivityBranchBusinessDto.fromJson(asJsonMap(json['business'])),
    );
  }
}

class ActivityServiceItemDto {
  final String branchServiceId;
  final String name;
  final double price;
  final int durationMinutes;
  final int order;
  final DateTime? scheduledStart;
  final DateTime? scheduledEnd;
  final bool? checkedIn;

  const ActivityServiceItemDto({
    required this.branchServiceId,
    required this.name,
    required this.price,
    required this.durationMinutes,
    required this.order,
    this.scheduledStart,
    this.scheduledEnd,
    this.checkedIn,
  });

  factory ActivityServiceItemDto.fromJson(Map<String, dynamic> json) {
    return ActivityServiceItemDto(
      branchServiceId: json['branchServiceId']?.toString() ?? '',
      name: json['name']?.toString() ?? '',
      price: asNullableDouble(json['price']) ?? 0,
      durationMinutes: asInt(json['durationMinutes']),
      order: asInt(json['order']),
      scheduledStart: _parseUtcDateTime(json['scheduledStart']),
      scheduledEnd: _parseUtcDateTime(json['scheduledEnd']),
      checkedIn: json['checkedIn'] is bool ? json['checkedIn'] as bool : null,
    );
  }
}

class ActivityQueueLaneDto {
  final String id;
  final String kind;
  final String? name;

  const ActivityQueueLaneDto({
    required this.id,
    required this.kind,
    this.name,
  });

  String get displayName {
    final trimmed = name?.trim();
    if (trimmed != null && trimmed.isNotEmpty) return trimmed;
    return kind;
  }

  factory ActivityQueueLaneDto.fromJson(Map<String, dynamic> json) {
    return ActivityQueueLaneDto(
      id: json['id']?.toString() ?? '',
      kind: json['kind']?.toString() ?? '',
      name: _nonEmptyString(json['name']),
    );
  }
}

class ActivityQueueTokenDto {
  final String id;
  final int tokenNumber;
  final String tokenLetter;
  final String tokenDisplay;
  final String status;

  const ActivityQueueTokenDto({
    required this.id,
    required this.tokenNumber,
    required this.tokenLetter,
    required this.tokenDisplay,
    required this.status,
  });

  factory ActivityQueueTokenDto.fromJson(Map<String, dynamic> json) {
    return ActivityQueueTokenDto(
      id: json['id']?.toString() ?? '',
      tokenNumber: asInt(json['tokenNumber']),
      tokenLetter: json['tokenLetter']?.toString() ?? '',
      tokenDisplay: json['tokenDisplay']?.toString() ?? '',
      status: json['status']?.toString() ?? '',
    );
  }
}

class ActivityQueueAppointmentRefDto {
  final String appointmentId;
  final String appointmentServiceId;
  final String bookingNumber;
  final DateTime? scheduledStart;
  final DateTime? scheduledEnd;

  const ActivityQueueAppointmentRefDto({
    required this.appointmentId,
    required this.appointmentServiceId,
    required this.bookingNumber,
    this.scheduledStart,
    this.scheduledEnd,
  });

  factory ActivityQueueAppointmentRefDto.fromJson(Map<String, dynamic> json) {
    return ActivityQueueAppointmentRefDto(
      appointmentId: json['appointmentId']?.toString() ?? '',
      appointmentServiceId: json['appointmentServiceId']?.toString() ?? '',
      bookingNumber: json['bookingNumber']?.toString() ?? '',
      scheduledStart: _parseUtcDateTime(json['scheduledStart']),
      scheduledEnd: _parseUtcDateTime(json['scheduledEnd']),
    );
  }
}

class ActivityQueueSummaryDto {
  final String entryType;
  final ActivityQueueLaneDto lane;
  final ActivityQueueTokenDto? token;
  final String? reason;
  final ActivityQueueAppointmentRefDto? appointment;

  const ActivityQueueSummaryDto({
    required this.entryType,
    required this.lane,
    this.token,
    this.reason,
    this.appointment,
  });

  bool get isAppointmentLinked => appointment != null;

  factory ActivityQueueSummaryDto.fromJson(Map<String, dynamic> json) {
    final rawToken = json['token'];
    final rawAppt = json['appointment'];
    return ActivityQueueSummaryDto(
      entryType: json['entryType']?.toString() ?? '',
      lane: ActivityQueueLaneDto.fromJson(asJsonMap(json['lane'])),
      token: rawToken is Map
          ? ActivityQueueTokenDto.fromJson(asJsonMap(rawToken))
          : null,
      reason: _nonEmptyString(json['reason']),
      appointment: rawAppt is Map
          ? ActivityQueueAppointmentRefDto.fromJson(asJsonMap(rawAppt))
          : null,
    );
  }
}

class ActivityAppointmentSummaryDto {
  final String bookingNumber;
  final DateTime scheduledStart;
  final DateTime scheduledEnd;
  final String? cancellationReason;
  final DateTime? cancelledAt;

  const ActivityAppointmentSummaryDto({
    required this.bookingNumber,
    required this.scheduledStart,
    required this.scheduledEnd,
    this.cancellationReason,
    this.cancelledAt,
  });

  factory ActivityAppointmentSummaryDto.fromJson(Map<String, dynamic> json) {
    final start =
        _parseUtcDateTime(json['scheduledStart']) ?? DateTime.now().toUtc();
    final end = _parseUtcDateTime(json['scheduledEnd']) ?? start;
    return ActivityAppointmentSummaryDto(
      bookingNumber: json['bookingNumber']?.toString() ?? '',
      scheduledStart: start,
      scheduledEnd: end,
      cancellationReason: _nonEmptyString(json['cancellationReason']),
      cancelledAt: _parseUtcDateTime(json['cancelledAt']),
    );
  }
}

class ActivityTimelineEventDto {
  final String id;
  final String action;
  final String? previousStatus;
  final String? newStatus;
  final String? reason;
  final DateTime createdAt;
  final DateTime? scheduledStart;
  final DateTime? scheduledEnd;

  const ActivityTimelineEventDto({
    required this.id,
    required this.action,
    this.previousStatus,
    this.newStatus,
    this.reason,
    required this.createdAt,
    this.scheduledStart,
    this.scheduledEnd,
  });

  String get displayAction {
    final cleaned = action.trim();
    if (cleaned.isEmpty) return 'Updated';
    return cleaned
        .split('_')
        .where((part) => part.isNotEmpty)
        .map((part) => part[0].toUpperCase() + part.substring(1).toLowerCase())
        .join(' ');
  }

  factory ActivityTimelineEventDto.fromJson(Map<String, dynamic> json) {
    return ActivityTimelineEventDto(
      id: json['id']?.toString() ?? '',
      action: json['action']?.toString() ?? '',
      previousStatus: _nonEmptyString(json['previousStatus']),
      newStatus: _nonEmptyString(json['newStatus']),
      reason: _nonEmptyString(json['reason']),
      createdAt: _parseUtcDateTime(json['createdAt']) ?? DateTime.now().toUtc(),
      scheduledStart: _parseUtcDateTime(json['scheduledStart']),
      scheduledEnd: _parseUtcDateTime(json['scheduledEnd']),
    );
  }
}

class CustomerActivityItemDto {
  final String activityId;
  final ActivityType activityType;
  final ActivitySourceEntityDto sourceEntity;
  final String latestStatus;
  final DateTime activityAt;
  final DateTime createdAt;
  final ActivityBranchDto branch;
  final List<ActivityServiceItemDto> services;
  final double totalPrice;
  final int totalDurationMinutes;
  final ActivityQueueSummaryDto? queue;
  final ActivityAppointmentSummaryDto? appointment;
  final ActivityTimelineEventDto? latestEvent;
  final List<ActivityTimelineEventDto> events;

  const CustomerActivityItemDto({
    required this.activityId,
    required this.activityType,
    required this.sourceEntity,
    required this.latestStatus,
    required this.activityAt,
    required this.createdAt,
    required this.branch,
    required this.services,
    required this.totalPrice,
    required this.totalDurationMinutes,
    this.queue,
    this.appointment,
    this.latestEvent,
    required this.events,
  });

  bool get isQueue => activityType == ActivityType.queue;
  bool get isAppointment => activityType == ActivityType.appointment;

  ParsedActivityId? get parsedId => ParsedActivityId.tryParse(activityId);

  String get targetEntityId => parsedId?.entityId ?? sourceEntity.id;

  QueueEntryStatus? get queueStatus =>
      isQueue ? QueueEntryStatus.fromApi(latestStatus) : null;

  AppointmentStatus? get appointmentStatus =>
      isAppointment ? AppointmentStatus.fromApi(latestStatus) : null;

  String get statusLabel {
    if (isQueue) {
      return QueueEntryStatus.fromApi(latestStatus).displayLabel;
    }
    return AppointmentStatus.fromApi(latestStatus).displayLabel;
  }

  bool get hasAnyServiceCheckedIn =>
      services.any((service) => service.checkedIn == true);

  String get servicesTitle {
    if (services.isNotEmpty) {
      return services.map((service) => service.name).join(', ');
    }
    if (branch.business.name.isNotEmpty) {
      return branch.business.name;
    }
    return branch.name;
  }

  factory CustomerActivityItemDto.fromJson(Map<String, dynamic> json) {
    final activityType = ActivityType.fromApi(json['activityType']?.toString());
    final rawQueue = json['queue'];
    final rawAppointment = json['appointment'];
    final rawLatestEvent = json['latestEvent'];

    return CustomerActivityItemDto(
      activityId: json['activityId']?.toString() ?? '',
      activityType: activityType,
      sourceEntity:
          ActivitySourceEntityDto.fromJson(asJsonMap(json['sourceEntity'])),
      latestStatus: json['latestStatus']?.toString() ?? '',
      activityAt:
          _parseUtcDateTime(json['activityAt']) ?? DateTime.now().toUtc(),
      createdAt:
          _parseUtcDateTime(json['createdAt']) ?? DateTime.now().toUtc(),
      branch: ActivityBranchDto.fromJson(asJsonMap(json['branch'])),
      services: asJsonMapList(json['services'])
          .map(ActivityServiceItemDto.fromJson)
          .toList(),
      totalPrice: asNullableDouble(json['totalPrice']) ?? 0,
      totalDurationMinutes: asInt(json['totalDurationMinutes']),
      queue: rawQueue is Map
          ? ActivityQueueSummaryDto.fromJson(asJsonMap(rawQueue))
          : null,
      appointment: rawAppointment is Map
          ? ActivityAppointmentSummaryDto.fromJson(asJsonMap(rawAppointment))
          : null,
      latestEvent: rawLatestEvent is Map
          ? ActivityTimelineEventDto.fromJson(asJsonMap(rawLatestEvent))
          : null,
      events: asJsonMapList(json['events'])
          .map(ActivityTimelineEventDto.fromJson)
          .toList(),
    );
  }
}

class PaginatedActivityFeedDto {
  final List<CustomerActivityItemDto> items;
  final PaginationMeta pagination;

  const PaginatedActivityFeedDto({
    required this.items,
    required this.pagination,
  });

  factory PaginatedActivityFeedDto.fromJson(Map<String, dynamic> json) {
    return PaginatedActivityFeedDto(
      items: asJsonMapList(json['items'])
          .map(CustomerActivityItemDto.fromJson)
          .toList(),
      pagination: PaginationMeta.fromJson(asJsonMap(json['pagination'])),
    );
  }
}

class CustomerActivityDetailDto {
  final CustomerActivityItemDto item;
  final CustomerQueueEntryDto? queueDetail;
  final CustomerAppointmentDto? appointmentDetail;

  const CustomerActivityDetailDto({
    required this.item,
    this.queueDetail,
    this.appointmentDetail,
  });

  ParsedActivityId? get parsedId => item.parsedId;

  String get targetEntityId {
    if (queueDetail != null && queueDetail!.id.isNotEmpty) {
      return queueDetail!.id;
    }
    if (appointmentDetail != null && appointmentDetail!.id.isNotEmpty) {
      return appointmentDetail!.id;
    }
    return item.targetEntityId;
  }

  factory CustomerActivityDetailDto.fromJson(Map<String, dynamic> json) {
    final item = CustomerActivityItemDto.fromJson(json);
    final rawDetail = json['detail'];
    final detailMap = rawDetail is Map ? asJsonMap(rawDetail) : null;

    CustomerQueueEntryDto? queueDetail;
    CustomerAppointmentDto? appointmentDetail;

    if (detailMap != null && detailMap.isNotEmpty) {
      if (item.activityType == ActivityType.queue) {
        queueDetail = CustomerQueueEntryDto.fromJson(detailMap);
      } else {
        appointmentDetail = CustomerAppointmentDto.fromJson(detailMap);
      }
    }

    return CustomerActivityDetailDto(
      item: item,
      queueDetail: queueDetail,
      appointmentDetail: appointmentDetail,
    );
  }
}
