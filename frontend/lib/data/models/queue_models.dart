import 'home_models.dart';

int? _asNullableInt(dynamic value) {
  if (value == null) return null;
  if (value is int) return value;
  if (value is num) return value.toInt();
  if (value is String) return int.tryParse(value);
  return null;
}

DateTime? _asNullableDateTime(dynamic value) {
  if (value == null) return null;
  if (value is DateTime) return value;
  if (value is String && value.isNotEmpty) {
    return DateTime.tryParse(value)?.toLocal();
  }
  return null;
}

String? _asNullableNonEmptyString(dynamic value) {
  final str = value?.toString().trim();
  if (str == null || str.isEmpty) return null;
  return str;
}

List<String> _asStringList(dynamic value) {
  if (value is! List) return const [];
  return value
      .map((item) => item?.toString().trim() ?? '')
      .where((item) => item.isNotEmpty)
      .toList();
}

/// Queue entry lifecycle statuses defined by the backend.
enum QueueEntryStatus {
  pendingApproval('PENDING_APPROVAL'),
  waiting('WAITING'),
  called('CALLED'),
  readyForService('READY_FOR_SERVICE'),
  inService('IN_SERVICE'),
  completed('COMPLETED'),
  cancelled('CANCELLED'),
  noShow('NO_SHOW'),
  declined('DECLINED'),
  unknown('UNKNOWN');

  final String apiValue;
  const QueueEntryStatus(this.apiValue);

  static QueueEntryStatus fromApi(String? raw) {
    final normalized = raw?.trim().toUpperCase();
    for (final value in QueueEntryStatus.values) {
      if (value.apiValue == normalized) return value;
    }
    return QueueEntryStatus.unknown;
  }

  bool get isActive =>
      this == pendingApproval ||
      this == waiting ||
      this == called ||
      this == readyForService ||
      this == inService;

  bool get isTerminal =>
      this == completed ||
      this == cancelled ||
      this == noShow ||
      this == declined;

  /// Matches backend `cancelCustomerQueueEntry` rules (not allowed IN_SERVICE or terminal).
  bool get isCustomerCancellable =>
      this == pendingApproval ||
      this == waiting ||
      this == called ||
      this == readyForService;

  String get displayLabel {
    switch (this) {
      case QueueEntryStatus.pendingApproval:
        return 'Pending Approval';
      case QueueEntryStatus.waiting:
        return 'Waiting';
      case QueueEntryStatus.called:
        return 'Called';
      case QueueEntryStatus.readyForService:
        return 'Ready for Service';
      case QueueEntryStatus.inService:
        return 'In Service';
      case QueueEntryStatus.completed:
        return 'Completed';
      case QueueEntryStatus.cancelled:
        return 'Cancelled';
      case QueueEntryStatus.noShow:
        return 'No Show';
      case QueueEntryStatus.declined:
        return 'Declined';
      case QueueEntryStatus.unknown:
        return 'Unknown';
    }
  }
}

class PublicQueueBranchRefDto {
  final String id;
  final String name;
  final String businessName;
  final String? operatingModel; // VISIT | TASK | null

  const PublicQueueBranchRefDto({
    required this.id,
    required this.name,
    required this.businessName,
    this.operatingModel,
  });

  bool get isVisitModel => operatingModel?.toUpperCase() == 'VISIT';
  bool get isTaskModel => operatingModel?.toUpperCase() == 'TASK';

  factory PublicQueueBranchRefDto.fromJson(Map<String, dynamic> json) {
    return PublicQueueBranchRefDto(
      id: json['id']?.toString() ?? '',
      name: json['name']?.toString() ?? '',
      businessName: json['businessName']?.toString() ?? '',
      operatingModel: _asNullableNonEmptyString(json['operatingModel']),
    );
  }
}

class PublicQueueSessionDto {
  final String status; // open | stopping_incoming
  final DateTime? openedAt;
  final bool acceptsIncoming;

  const PublicQueueSessionDto({
    required this.status,
    this.openedAt,
    required this.acceptsIncoming,
  });

  bool get isOpen => status == 'open';
  bool get isStoppingIncoming => status == 'stopping_incoming';

  factory PublicQueueSessionDto.fromJson(Map<String, dynamic> json) {
    return PublicQueueSessionDto(
      status: json['status']?.toString() ?? '',
      openedAt: _asNullableDateTime(json['openedAt']),
      acceptsIncoming: json['acceptsIncoming'] == true,
    );
  }
}

class PublicQueueLaneServiceDto {
  final String id;
  final String name;

  const PublicQueueLaneServiceDto({
    required this.id,
    required this.name,
  });

  factory PublicQueueLaneServiceDto.fromJson(Map<String, dynamic> json) {
    return PublicQueueLaneServiceDto(
      id: json['id']?.toString() ?? '',
      name: json['name']?.toString() ?? '',
    );
  }
}

class PublicQueueLaneDto {
  final String? name;
  final String type; // VISIT | TASK
  final bool active;
  final PublicQueueLaneServiceDto? service;
  final bool? paused;
  final int? capacity;
  final int? availableCapacity;
  final int? waitingCount;
  final int? calledCount;
  final List<String> currentlyServing;
  final bool acceptsNewRequests;

  const PublicQueueLaneDto({
    this.name,
    required this.type,
    required this.active,
    this.service,
    this.paused,
    this.capacity,
    this.availableCapacity,
    this.waitingCount,
    this.calledCount,
    required this.currentlyServing,
    required this.acceptsNewRequests,
  });

  String get displayName {
    if (name != null && name!.isNotEmpty) return name!;
    if (service != null && service!.name.isNotEmpty) return service!.name;
    return type == 'TASK' ? 'Task Lane' : 'Visit Lane';
  }

  factory PublicQueueLaneDto.fromJson(Map<String, dynamic> json) {
    final rawService = json['service'];
    return PublicQueueLaneDto(
      name: _asNullableNonEmptyString(json['name']),
      type: json['type']?.toString() ?? '',
      active: json['active'] == true,
      service: rawService is Map
          ? PublicQueueLaneServiceDto.fromJson(asJsonMap(rawService))
          : null,
      paused: json['paused'] is bool ? json['paused'] as bool : null,
      capacity: _asNullableInt(json['capacity']),
      availableCapacity: _asNullableInt(json['availableCapacity']),
      waitingCount: _asNullableInt(json['waitingCount']),
      calledCount: _asNullableInt(json['calledCount']),
      currentlyServing: _asStringList(json['currentlyServing']),
      acceptsNewRequests: json['acceptsNewRequests'] == true,
    );
  }
}

class PublicQueueServiceDto {
  final String id;
  final String? branchServiceId;
  final String name;
  final bool active;
  final bool queueEnabled;
  final bool acceptsNewRequests;

  const PublicQueueServiceDto({
    required this.id,
    this.branchServiceId,
    required this.name,
    required this.active,
    required this.queueEnabled,
    required this.acceptsNewRequests,
  });

  String get submissionServiceId =>
      (branchServiceId != null && branchServiceId!.isNotEmpty)
          ? branchServiceId!
          : id;

  factory PublicQueueServiceDto.fromJson(Map<String, dynamic> json) {
    return PublicQueueServiceDto(
      id: json['id']?.toString() ?? '',
      branchServiceId: _asNullableNonEmptyString(json['branchServiceId']),
      name: json['name']?.toString() ?? '',
      active: json['active'] == true,
      queueEnabled: json['queueEnabled'] == true,
      acceptsNewRequests: json['acceptsNewRequests'] == true,
    );
  }
}

class BranchQueueInfoDto {
  final PublicQueueBranchRefDto branch;
  final String configurationStatus; // CONFIGURED | NOT_CONFIGURED
  final String
      availability; // NOT_CONFIGURED | NO_ACTIVE_SESSION | STOPPING_INCOMING | OPEN | NO_AVAILABLE_LANES
  final PublicQueueSessionDto? session;
  final List<PublicQueueLaneDto> lanes;
  final List<PublicQueueServiceDto> services;

  const BranchQueueInfoDto({
    required this.branch,
    required this.configurationStatus,
    required this.availability,
    this.session,
    required this.lanes,
    required this.services,
  });

  bool get isConfigured => configurationStatus == 'CONFIGURED';
  bool get hasActiveSession => session != null;
  bool get isAcceptingRequests =>
      availability == 'OPEN' && (session?.acceptsIncoming ?? false);

  String get availabilityLabel {
    switch (availability) {
      case 'OPEN':
        return 'Open for Queue';
      case 'STOPPING_INCOMING':
        return 'Intake Stopped';
      case 'NO_ACTIVE_SESSION':
        return 'No Active Session';
      case 'NO_AVAILABLE_LANES':
        return 'No Available Lanes';
      case 'NOT_CONFIGURED':
        return 'Queue Not Configured';
      default:
        return availability.replaceAll('_', ' ');
    }
  }

  String get availabilityDescription {
    switch (availability) {
      case 'OPEN':
        return branch.isTaskModel
            ? 'Accepting new requests. Select 1 service to join.'
            : 'Accepting new requests. Select 1 or more services to join.';
      case 'STOPPING_INCOMING':
        return 'This branch has stopped accepting new queue requests for the current session.';
      case 'NO_ACTIVE_SESSION':
        return 'There is no active queue session open at this branch right now.';
      case 'NO_AVAILABLE_LANES':
        return 'All queue lanes are paused or unavailable right now.';
      case 'NOT_CONFIGURED':
        return 'Queue intake is not configured for this branch.';
      default:
        return 'Queue status unavailable.';
    }
  }

  factory BranchQueueInfoDto.fromJson(Map<String, dynamic> json) {
    final rawSession = json['session'];
    return BranchQueueInfoDto(
      branch: PublicQueueBranchRefDto.fromJson(asJsonMap(json['branch'])),
      configurationStatus: json['configurationStatus']?.toString() ?? '',
      availability: json['availability']?.toString() ?? '',
      session: rawSession is Map
          ? PublicQueueSessionDto.fromJson(asJsonMap(rawSession))
          : null,
      lanes: asJsonMapList(json['lanes'])
          .map(PublicQueueLaneDto.fromJson)
          .toList(),
      services: asJsonMapList(json['services'])
          .map(PublicQueueServiceDto.fromJson)
          .toList(),
    );
  }
}

class QueueTokenDto {
  final String id;
  final int tokenNumber;
  final String tokenLetter;
  final String tokenDisplay;
  final String status;
  final DateTime? joinedAt;
  final DateTime? calledAt;
  final DateTime? completedAt;

  const QueueTokenDto({
    required this.id,
    required this.tokenNumber,
    required this.tokenLetter,
    required this.tokenDisplay,
    required this.status,
    this.joinedAt,
    this.calledAt,
    this.completedAt,
  });

  factory QueueTokenDto.fromJson(Map<String, dynamic> json) {
    return QueueTokenDto(
      id: json['id']?.toString() ?? '',
      tokenNumber: _asNullableInt(json['tokenNumber'] ?? json['number']) ?? 0,
      tokenLetter:
          _asNullableNonEmptyString(json['tokenLetter'] ?? json['prefix']) ??
              '',
      tokenDisplay:
          _asNullableNonEmptyString(json['tokenDisplay'] ?? json['display']) ??
              '',
      status: json['status']?.toString() ?? '',
      joinedAt: _asNullableDateTime(json['joinedAt']),
      calledAt: _asNullableDateTime(json['calledAt']),
      completedAt: _asNullableDateTime(json['completedAt']),
    );
  }
}

class QueueEntryBranchDto {
  final String id;
  final String name;
  final String address;
  final String? city;
  final BusinessSummaryDto business;

  const QueueEntryBranchDto({
    required this.id,
    required this.name,
    required this.address,
    this.city,
    required this.business,
  });

  String formatLocation() {
    if (city != null && city!.trim().isNotEmpty) {
      return '$address, $city';
    }
    return address;
  }

  factory QueueEntryBranchDto.fromJson(Map<String, dynamic> json) {
    return QueueEntryBranchDto(
      id: json['id']?.toString() ?? '',
      name: json['name']?.toString() ?? '',
      address: json['address']?.toString() ?? '',
      city: _asNullableNonEmptyString(json['city']),
      business: BusinessSummaryDto.fromJson(asJsonMap(json['business'])),
    );
  }
}

class QueueEntryLaneDto {
  final String id;
  final String kind;
  final String? name;

  const QueueEntryLaneDto({
    required this.id,
    required this.kind,
    this.name,
  });

  String get displayName =>
      (name != null && name!.isNotEmpty) ? name! : '$kind Lane';

  factory QueueEntryLaneDto.fromJson(Map<String, dynamic> json) {
    return QueueEntryLaneDto(
      id: json['id']?.toString() ?? '',
      kind: json['kind']?.toString() ?? '',
      name: _asNullableNonEmptyString(json['name']),
    );
  }
}

class QueueEntrySessionDto {
  final String id;
  final String status;
  final DateTime? startsAt;
  final DateTime? endsAt;
  final DateTime? openedAt;
  final DateTime? closedAt;

  const QueueEntrySessionDto({
    required this.id,
    required this.status,
    this.startsAt,
    this.endsAt,
    this.openedAt,
    this.closedAt,
  });

  factory QueueEntrySessionDto.fromJson(Map<String, dynamic> json) {
    return QueueEntrySessionDto(
      id: json['id']?.toString() ?? '',
      status: json['status']?.toString() ?? '',
      startsAt: _asNullableDateTime(json['startsAt']),
      endsAt: _asNullableDateTime(json['endsAt']),
      openedAt: _asNullableDateTime(json['openedAt']),
      closedAt: _asNullableDateTime(json['closedAt']),
    );
  }
}

class QueueEntryAppointmentRefDto {
  final String appointmentServiceId;
  final String appointmentId;
  final String bookingNumber;
  final DateTime? scheduledStart;
  final DateTime? scheduledEnd;

  const QueueEntryAppointmentRefDto({
    required this.appointmentServiceId,
    required this.appointmentId,
    required this.bookingNumber,
    this.scheduledStart,
    this.scheduledEnd,
  });

  factory QueueEntryAppointmentRefDto.fromJson(Map<String, dynamic> json) {
    return QueueEntryAppointmentRefDto(
      appointmentServiceId: json['appointmentServiceId']?.toString() ?? '',
      appointmentId: json['appointmentId']?.toString() ?? '',
      bookingNumber: json['bookingNumber']?.toString() ?? '',
      scheduledStart: _asNullableDateTime(json['scheduledStart']),
      scheduledEnd: _asNullableDateTime(json['scheduledEnd']),
    );
  }
}

class CustomerQueueEntryDto {
  final String id;
  final String entryType;
  final QueueEntryStatus status;
  final QueueEntryBranchDto branch;
  final QueueEntryLaneDto lane;
  final QueueEntrySessionDto session;
  final List<QueueEntryServiceDto> services;
  final QueueTokenDto? token;
  final QueueEntryAppointmentRefDto? appointment;
  final DateTime? presenceConfirmationDeadlineAt;
  final String? declineReason;
  final String? cancellationReason;
  final DateTime? createdAt;
  final DateTime? updatedAt;
  final DateTime? approvedAt;
  final DateTime? declinedAt;
  final DateTime? calledAt;
  final DateTime? presenceConfirmedAt;
  final DateTime? serviceStartedAt;
  final DateTime? completedAt;
  final DateTime? cancelledAt;
  final DateTime? noShowAt;

  const CustomerQueueEntryDto({
    required this.id,
    required this.entryType,
    required this.status,
    required this.branch,
    required this.lane,
    required this.session,
    required this.services,
    this.token,
    this.appointment,
    this.presenceConfirmationDeadlineAt,
    this.declineReason,
    this.cancellationReason,
    this.createdAt,
    this.updatedAt,
    this.approvedAt,
    this.declinedAt,
    this.calledAt,
    this.presenceConfirmedAt,
    this.serviceStartedAt,
    this.completedAt,
    this.cancelledAt,
    this.noShowAt,
  });

  bool get hasIssuedToken =>
      token != null && token!.tokenDisplay.trim().isNotEmpty;

  bool get isCustomerCancellable => status.isCustomerCancellable;

  String get displayTokenOrState =>
      hasIssuedToken ? token!.tokenDisplay : status.displayLabel;

  factory CustomerQueueEntryDto.fromJson(Map<String, dynamic> json) {
    final rawToken = json['token'];
    final rawAppointment = json['appointment'];
    return CustomerQueueEntryDto(
      id: json['id']?.toString() ?? '',
      entryType: json['entryType']?.toString() ?? '',
      status: QueueEntryStatus.fromApi(json['status']?.toString()),
      branch: QueueEntryBranchDto.fromJson(asJsonMap(json['branch'])),
      lane: QueueEntryLaneDto.fromJson(asJsonMap(json['lane'])),
      session: QueueEntrySessionDto.fromJson(asJsonMap(json['session'])),
      services: asJsonMapList(json['services'])
          .map(QueueEntryServiceDto.fromJson)
          .toList(),
      token: rawToken is Map ? QueueTokenDto.fromJson(asJsonMap(rawToken)) : null,
      appointment: rawAppointment is Map
          ? QueueEntryAppointmentRefDto.fromJson(asJsonMap(rawAppointment))
          : null,
      presenceConfirmationDeadlineAt:
          _asNullableDateTime(json['presenceConfirmationDeadlineAt']),
      declineReason: _asNullableNonEmptyString(json['declineReason']),
      cancellationReason: _asNullableNonEmptyString(json['cancellationReason']),
      createdAt: _asNullableDateTime(json['createdAt']),
      updatedAt: _asNullableDateTime(json['updatedAt']),
      approvedAt: _asNullableDateTime(json['approvedAt']),
      declinedAt: _asNullableDateTime(json['declinedAt']),
      calledAt: _asNullableDateTime(json['calledAt']),
      presenceConfirmedAt: _asNullableDateTime(json['presenceConfirmedAt']),
      serviceStartedAt: _asNullableDateTime(json['serviceStartedAt']),
      completedAt: _asNullableDateTime(json['completedAt']),
      cancelledAt: _asNullableDateTime(json['cancelledAt']),
      noShowAt: _asNullableDateTime(json['noShowAt']),
    );
  }
}

class SubmitQueueEntryResponseDto {
  final String id;
  final String entryType;
  final QueueEntryStatus status;
  final DateTime? createdAt;
  final List<QueueEntryServiceDto> services;
  final QueueTokenDto? token;
  final bool wasReplayed;

  const SubmitQueueEntryResponseDto({
    required this.id,
    required this.entryType,
    required this.status,
    this.createdAt,
    required this.services,
    this.token,
    this.wasReplayed = false,
  });

  String? get tokenDisplay =>
      (token != null && token!.tokenDisplay.trim().isNotEmpty)
          ? token!.tokenDisplay
          : null;

  factory SubmitQueueEntryResponseDto.fromJson(
    Map<String, dynamic> json, {
    bool wasReplayed = false,
  }) {
    final rawToken = json['token'];
    return SubmitQueueEntryResponseDto(
      id: json['id']?.toString() ?? '',
      entryType: json['entryType']?.toString() ?? '',
      status: QueueEntryStatus.fromApi(json['status']?.toString()),
      createdAt: _asNullableDateTime(json['createdAt']),
      services: asJsonMapList(json['services'])
          .map(QueueEntryServiceDto.fromJson)
          .toList(),
      token: rawToken is Map ? QueueTokenDto.fromJson(asJsonMap(rawToken)) : null,
      wasReplayed: wasReplayed,
    );
  }
}

class PaginatedQueueHistoryDto {
  final List<CustomerQueueEntryDto> items;
  final PaginationMeta pagination;

  const PaginatedQueueHistoryDto({
    required this.items,
    required this.pagination,
  });

  factory PaginatedQueueHistoryDto.fromJson(Map<String, dynamic> json) {
    return PaginatedQueueHistoryDto(
      items: asJsonMapList(json['items'])
          .map(CustomerQueueEntryDto.fromJson)
          .toList(),
      pagination: PaginationMeta.fromJson(asJsonMap(json['pagination'])),
    );
  }
}

class QueueCancellationEntryDto {
  final String id;
  final String branchId;
  final QueueEntryStatus status;
  final DateTime? cancelledAt;
  final bool capacityReserved;
  final DateTime? capacityReleasedAt;
  final String? reason;

  const QueueCancellationEntryDto({
    required this.id,
    required this.branchId,
    required this.status,
    this.cancelledAt,
    required this.capacityReserved,
    this.capacityReleasedAt,
    this.reason,
  });

  factory QueueCancellationEntryDto.fromJson(Map<String, dynamic> json) {
    return QueueCancellationEntryDto(
      id: json['id']?.toString() ?? '',
      branchId: json['branchId']?.toString() ?? '',
      status: QueueEntryStatus.fromApi(json['status']?.toString()),
      cancelledAt: _asNullableDateTime(json['cancelledAt']),
      capacityReserved: json['capacityReserved'] == true,
      capacityReleasedAt: _asNullableDateTime(json['capacityReleasedAt']),
      reason: _asNullableNonEmptyString(json['reason']),
    );
  }
}

class QueueCancellationResultDto {
  final QueueCancellationEntryDto entry;
  final QueueTokenDto? token;

  const QueueCancellationResultDto({
    required this.entry,
    this.token,
  });

  factory QueueCancellationResultDto.fromJson(Map<String, dynamic> json) {
    final rawToken = json['token'];
    return QueueCancellationResultDto(
      entry: QueueCancellationEntryDto.fromJson(asJsonMap(json['entry'])),
      token: rawToken is Map ? QueueTokenDto.fromJson(asJsonMap(rawToken)) : null,
    );
  }
}
