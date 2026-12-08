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

/// Exact backend support categories (`SUPPORT_CATEGORIES`).
enum SupportCategory {
  queueIssue('QUEUE_ISSUE', 'Queue Issue'),
  appointmentIssue('APPOINTMENT_ISSUE', 'Appointment Issue'),
  reviewDispute('REVIEW_DISPUTE', 'Review Dispute'),
  accountIssue('ACCOUNT_ISSUE', 'Account Issue'),
  paymentOrBilling('PAYMENT_OR_BILLING', 'Payment or Billing'),
  generalInquiry('GENERAL_INQUIRY', 'General Inquiry'),
  other('OTHER', 'Other');

  final String apiValue;
  final String displayLabel;
  const SupportCategory(this.apiValue, this.displayLabel);

  static SupportCategory fromApi(String? raw) {
    final normalized = raw?.trim().toUpperCase();
    for (final value in SupportCategory.values) {
      if (value.apiValue == normalized) return value;
    }
    return SupportCategory.other;
  }
}

/// Exact backend ticket lifecycle statuses (`SUPPORT_TICKET_STATUSES`).
enum SupportTicketStatus {
  open('OPEN', 'Open'),
  inProgress('IN_PROGRESS', 'In Progress'),
  waitingForCustomer('WAITING_FOR_CUSTOMER', 'Waiting for You'),
  resolved('RESOLVED', 'Resolved'),
  closed('CLOSED', 'Closed');

  final String apiValue;
  final String displayLabel;
  const SupportTicketStatus(this.apiValue, this.displayLabel);

  bool get allowsMessages =>
      this == SupportTicketStatus.open ||
      this == SupportTicketStatus.inProgress ||
      this == SupportTicketStatus.waitingForCustomer;

  bool get allowsClose =>
      this == SupportTicketStatus.open ||
      this == SupportTicketStatus.inProgress ||
      this == SupportTicketStatus.waitingForCustomer ||
      this == SupportTicketStatus.resolved;

  bool get allowsReopen => this == SupportTicketStatus.closed;

  static SupportTicketStatus fromApi(String? raw) {
    final normalized = raw?.trim().toUpperCase();
    for (final value in SupportTicketStatus.values) {
      if (value.apiValue == normalized) return value;
    }
    return SupportTicketStatus.open;
  }
}

/// Server-derived priority enum (`LOW`, `MEDIUM`, `HIGH`).
enum SupportTicketPriority {
  low('LOW', 'Low'),
  medium('MEDIUM', 'Medium'),
  high('HIGH', 'High');

  final String apiValue;
  final String displayLabel;
  const SupportTicketPriority(this.apiValue, this.displayLabel);

  static SupportTicketPriority fromApi(String? raw) {
    final normalized = raw?.trim().toUpperCase();
    for (final value in SupportTicketPriority.values) {
      if (value.apiValue == normalized) return value;
    }
    return SupportTicketPriority.low;
  }
}

/// Entity reference attached to a ticket (at most one of `QUEUE_ENTRY`, `APPOINTMENT`, `REVIEW`).
enum SupportRelatedEntityType {
  queueEntry('QUEUE_ENTRY', 'Queue Entry'),
  appointment('APPOINTMENT', 'Appointment'),
  review('REVIEW', 'Review');

  final String apiValue;
  final String displayLabel;
  const SupportRelatedEntityType(this.apiValue, this.displayLabel);

  static SupportRelatedEntityType? tryFromApi(String? raw) {
    final normalized = raw?.trim().toUpperCase();
    for (final value in SupportRelatedEntityType.values) {
      if (value.apiValue == normalized) return value;
    }
    return null;
  }
}

class SupportRelatedEntityDto {
  final SupportRelatedEntityType type;
  final String id;

  const SupportRelatedEntityDto({
    required this.type,
    required this.id,
  });

  static SupportRelatedEntityDto? tryFromJson(dynamic raw) {
    if (raw is! Map) return null;
    final map = asJsonMap(raw);
    final type = SupportRelatedEntityType.tryFromApi(map['type']?.toString());
    final id = _nonEmptyString(map['id']);
    if (type == null || id == null) return null;
    return SupportRelatedEntityDto(type: type, id: id);
  }
}

class SupportNamedRefDto {
  final String id;
  final String name;

  const SupportNamedRefDto({
    required this.id,
    required this.name,
  });

  static SupportNamedRefDto? tryFromJson(dynamic raw) {
    if (raw is! Map) return null;
    final map = asJsonMap(raw);
    final id = _nonEmptyString(map['id']);
    final name = _nonEmptyString(map['name']);
    if (id == null || name == null) return null;
    return SupportNamedRefDto(id: id, name: name);
  }
}

class SupportTicketSummaryDto {
  final String id;
  final String ticketNumber;
  final String subject;
  final SupportCategory category;
  final String description;
  final SupportTicketPriority priority;
  final SupportTicketStatus status;
  final SupportRelatedEntityDto? relatedEntity;
  final SupportNamedRefDto? business;
  final SupportNamedRefDto? branch;
  final int messageCount;
  final DateTime? resolvedAt;
  final DateTime? closedAt;
  final DateTime? reopenedAt;
  final DateTime? lastMessageAt;
  final DateTime createdAt;
  final DateTime updatedAt;

  const SupportTicketSummaryDto({
    required this.id,
    required this.ticketNumber,
    required this.subject,
    required this.category,
    required this.description,
    required this.priority,
    required this.status,
    this.relatedEntity,
    this.business,
    this.branch,
    required this.messageCount,
    this.resolvedAt,
    this.closedAt,
    this.reopenedAt,
    this.lastMessageAt,
    required this.createdAt,
    required this.updatedAt,
  });

  factory SupportTicketSummaryDto.fromJson(Map<String, dynamic> json) {
    return SupportTicketSummaryDto(
      id: json['id']?.toString() ?? '',
      ticketNumber: json['ticketNumber']?.toString() ?? '',
      subject: json['subject']?.toString() ?? '',
      category: SupportCategory.fromApi(json['category']?.toString()),
      description: json['description']?.toString() ?? '',
      priority: SupportTicketPriority.fromApi(json['priority']?.toString()),
      status: SupportTicketStatus.fromApi(json['status']?.toString()),
      relatedEntity:
          SupportRelatedEntityDto.tryFromJson(json['relatedEntity']),
      business: SupportNamedRefDto.tryFromJson(json['business']),
      branch: SupportNamedRefDto.tryFromJson(json['branch']),
      messageCount: asInt(json['messageCount']),
      resolvedAt: _parseUtcDateTime(json['resolvedAt']),
      closedAt: _parseUtcDateTime(json['closedAt']),
      reopenedAt: _parseUtcDateTime(json['reopenedAt']),
      lastMessageAt: _parseUtcDateTime(json['lastMessageAt']),
      createdAt:
          _parseUtcDateTime(json['createdAt']) ?? DateTime.now().toUtc(),
      updatedAt:
          _parseUtcDateTime(json['updatedAt']) ?? DateTime.now().toUtc(),
    );
  }
}

class PaginatedSupportTicketsDto {
  final List<SupportTicketSummaryDto> items;
  final PaginationMeta pagination;

  const PaginatedSupportTicketsDto({
    required this.items,
    required this.pagination,
  });

  factory PaginatedSupportTicketsDto.fromJson(Map<String, dynamic> json) {
    return PaginatedSupportTicketsDto(
      items: asJsonMapList(json['items'])
          .map(SupportTicketSummaryDto.fromJson)
          .toList(),
      pagination: PaginationMeta.fromJson(asJsonMap(json['pagination'])),
    );
  }
}

class SupportMessageDto {
  final String id;
  final String senderRole;
  final String message;
  final DateTime createdAt;

  const SupportMessageDto({
    required this.id,
    required this.senderRole,
    required this.message,
    required this.createdAt,
  });

  bool get isCustomer => senderRole.trim().toUpperCase() == 'CUSTOMER';

  String get senderLabel => isCustomer ? 'You' : 'Support Team';

  factory SupportMessageDto.fromJson(Map<String, dynamic> json) {
    return SupportMessageDto(
      id: json['id']?.toString() ?? '',
      senderRole: json['senderRole']?.toString() ?? 'CUSTOMER',
      message: json['message']?.toString() ?? '',
      createdAt:
          _parseUtcDateTime(json['createdAt']) ?? DateTime.now().toUtc(),
    );
  }
}

class SupportTicketEventDto {
  final String id;
  final String action;
  final String? previousStatus;
  final String? newStatus;
  final String actorRole;
  final DateTime createdAt;

  const SupportTicketEventDto({
    required this.id,
    required this.action,
    this.previousStatus,
    this.newStatus,
    required this.actorRole,
    required this.createdAt,
  });

  factory SupportTicketEventDto.fromJson(Map<String, dynamic> json) {
    return SupportTicketEventDto(
      id: json['id']?.toString() ?? '',
      action: json['action']?.toString() ?? '',
      previousStatus: _nonEmptyString(json['previousStatus']),
      newStatus: _nonEmptyString(json['newStatus']),
      actorRole: json['actorRole']?.toString() ?? '',
      createdAt:
          _parseUtcDateTime(json['createdAt']) ?? DateTime.now().toUtc(),
    );
  }
}

class SupportTicketDetailDto {
  final SupportTicketSummaryDto ticket;
  final List<SupportMessageDto> messages;
  final List<SupportTicketEventDto> events;

  const SupportTicketDetailDto({
    required this.ticket,
    required this.messages,
    required this.events,
  });

  SupportTicketDetailDto copyWith({
    SupportTicketSummaryDto? ticket,
    List<SupportMessageDto>? messages,
    List<SupportTicketEventDto>? events,
  }) {
    return SupportTicketDetailDto(
      ticket: ticket ?? this.ticket,
      messages: messages ?? this.messages,
      events: events ?? this.events,
    );
  }

  factory SupportTicketDetailDto.fromJson(Map<String, dynamic> json) {
    // Defensive client-side guard ensuring internal staff notes are never shown.
    final visibleMessages = asJsonMapList(json['messages'])
        .where((raw) => raw['isInternalNote'] != true)
        .map(SupportMessageDto.fromJson)
        .toList();

    return SupportTicketDetailDto(
      ticket: SupportTicketSummaryDto.fromJson(json),
      messages: visibleMessages,
      events: asJsonMapList(json['events'])
          .map(SupportTicketEventDto.fromJson)
          .toList(),
    );
  }
}

class AddSupportMessageResultDto {
  final SupportMessageDto message;
  final SupportTicketStatus ticketStatus;

  const AddSupportMessageResultDto({
    required this.message,
    required this.ticketStatus,
  });

  factory AddSupportMessageResultDto.fromJson(Map<String, dynamic> json) {
    return AddSupportMessageResultDto(
      message: SupportMessageDto.fromJson(asJsonMap(json['message'])),
      ticketStatus:
          SupportTicketStatus.fromApi(json['ticketStatus']?.toString()),
    );
  }
}
