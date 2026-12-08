import '../../core/notifications/push_token_provider.dart';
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

/// Backend-supported notification categories (`QUEUE`, `APPOINTMENT`, `SYSTEM`).
enum NotificationCategory {
  queue('QUEUE'),
  appointment('APPOINTMENT'),
  system('SYSTEM');

  final String apiValue;
  const NotificationCategory(this.apiValue);

  static NotificationCategory fromApi(String? raw) {
    final normalized = raw?.trim().toUpperCase();
    for (final value in NotificationCategory.values) {
      if (value.apiValue == normalized) return value;
    }
    return NotificationCategory.system;
  }

  String get displayLabel {
    switch (this) {
      case NotificationCategory.queue:
        return 'Queue';
      case NotificationCategory.appointment:
        return 'Appointments';
      case NotificationCategory.system:
        return 'System';
    }
  }
}

/// Navigation target resolved strictly from verified notification entity IDs/payload.
enum NotificationTargetType {
  queueEntry,
  appointment,
  none,
}

class NotificationTarget {
  final NotificationTargetType type;
  final String? entityId;

  const NotificationTarget.queueEntry(String id)
      : type = NotificationTargetType.queueEntry,
        entityId = id;

  const NotificationTarget.appointment(String id)
      : type = NotificationTargetType.appointment,
        entityId = id;

  const NotificationTarget.none()
      : type = NotificationTargetType.none,
        entityId = null;

  bool get isNavigable =>
      type != NotificationTargetType.none &&
      entityId != null &&
      entityId!.isNotEmpty;
}

/// Filters accepted by `GET /api/v1/notifications`.
class NotificationInboxFilter {
  final NotificationCategory? category;
  final bool unreadOnly;

  const NotificationInboxFilter({
    this.category,
    this.unreadOnly = false,
  });

  NotificationInboxFilter copyWith({
    NotificationCategory? category,
    bool clearCategory = false,
    bool? unreadOnly,
  }) {
    return NotificationInboxFilter(
      category: clearCategory ? null : (category ?? this.category),
      unreadOnly: unreadOnly ?? this.unreadOnly,
    );
  }

  Map<String, dynamic> toQueryParameters({
    required int page,
    required int limit,
  }) {
    final params = <String, dynamic>{
      'page': page,
      'limit': limit,
    };
    if (unreadOnly) {
      params['unreadOnly'] = true;
    }
    if (category != null) {
      params['category'] = category!.apiValue;
    }
    return params;
  }

  @override
  bool operator ==(Object other) {
    return other is NotificationInboxFilter &&
        other.category == category &&
        other.unreadOnly == unreadOnly;
  }

  @override
  int get hashCode => Object.hash(category, unreadOnly);
}

class CustomerNotificationDto {
  final String id;
  final NotificationCategory category;
  final String eventType;
  final String title;
  final String message;
  final String? referenceId;
  final Map<String, dynamic>? payload;
  final String? businessId;
  final String? branchId;
  final String? queueEntryId;
  final String? appointmentId;
  final bool isRead;
  final DateTime? readAt;
  final DateTime createdAt;

  const CustomerNotificationDto({
    required this.id,
    required this.category,
    required this.eventType,
    required this.title,
    required this.message,
    this.referenceId,
    this.payload,
    this.businessId,
    this.branchId,
    this.queueEntryId,
    this.appointmentId,
    required this.isRead,
    this.readAt,
    required this.createdAt,
  });

  /// Resolves a verified deep-link target without guessing unsupported types.
  NotificationTarget resolveNavigationTarget() {
    final payloadTargetType =
        _nonEmptyString(payload?['targetType'])?.toUpperCase();

    if (payloadTargetType == 'SUPPORT_TICKET') {
      return const NotificationTarget.none();
    }

    final payloadQueueId = _nonEmptyString(payload?['queueEntryId']);
    final payloadAppointmentId = _nonEmptyString(payload?['appointmentId']);

    if (payloadTargetType == 'QUEUE_ENTRY') {
      final resolved = queueEntryId ?? payloadQueueId;
      if (resolved != null && resolved.isNotEmpty) {
        return NotificationTarget.queueEntry(resolved);
      }
      return const NotificationTarget.none();
    }

    if (payloadTargetType == 'APPOINTMENT') {
      final resolved = appointmentId ?? payloadAppointmentId;
      if (resolved != null && resolved.isNotEmpty) {
        return NotificationTarget.appointment(resolved);
      }
      return const NotificationTarget.none();
    }

    if (queueEntryId != null && queueEntryId!.isNotEmpty) {
      return NotificationTarget.queueEntry(queueEntryId!);
    }
    if (appointmentId != null && appointmentId!.isNotEmpty) {
      return NotificationTarget.appointment(appointmentId!);
    }
    if (payloadQueueId != null && payloadQueueId.isNotEmpty) {
      return NotificationTarget.queueEntry(payloadQueueId);
    }
    if (payloadAppointmentId != null && payloadAppointmentId.isNotEmpty) {
      return NotificationTarget.appointment(payloadAppointmentId);
    }
    return const NotificationTarget.none();
  }

  bool get isNavigable => resolveNavigationTarget().isNavigable;

  CustomerNotificationDto copyWith({
    bool? isRead,
    DateTime? readAt,
  }) {
    return CustomerNotificationDto(
      id: id,
      category: category,
      eventType: eventType,
      title: title,
      message: message,
      referenceId: referenceId,
      payload: payload,
      businessId: businessId,
      branchId: branchId,
      queueEntryId: queueEntryId,
      appointmentId: appointmentId,
      isRead: isRead ?? this.isRead,
      readAt: readAt ?? this.readAt,
      createdAt: createdAt,
    );
  }

  factory CustomerNotificationDto.fromJson(Map<String, dynamic> json) {
    final rawPayload = json['payload'];
    final parsedPayload =
        rawPayload is Map ? Map<String, dynamic>.from(rawPayload) : null;

    return CustomerNotificationDto(
      id: json['id']?.toString() ?? '',
      category: NotificationCategory.fromApi(json['category']?.toString()),
      eventType: json['eventType']?.toString() ?? '',
      title: json['title']?.toString() ?? '',
      message: json['message']?.toString() ?? '',
      referenceId: _nonEmptyString(json['referenceId']),
      payload: parsedPayload,
      businessId: _nonEmptyString(json['businessId']),
      branchId: _nonEmptyString(json['branchId']),
      queueEntryId: _nonEmptyString(json['queueEntryId']),
      appointmentId: _nonEmptyString(json['appointmentId']),
      isRead: json['isRead'] == true,
      readAt: _parseUtcDateTime(json['readAt']),
      createdAt:
          _parseUtcDateTime(json['createdAt']) ?? DateTime.now().toUtc(),
    );
  }
}

class PaginatedNotificationsDto {
  final List<CustomerNotificationDto> items;
  final int unreadCount;
  final PaginationMeta pagination;

  const PaginatedNotificationsDto({
    required this.items,
    required this.unreadCount,
    required this.pagination,
  });

  factory PaginatedNotificationsDto.fromJson(Map<String, dynamic> json) {
    return PaginatedNotificationsDto(
      items: asJsonMapList(json['items'])
          .map(CustomerNotificationDto.fromJson)
          .toList(),
      unreadCount: asInt(json['unreadCount']),
      pagination: PaginationMeta.fromJson(asJsonMap(json['pagination'])),
    );
  }
}

class MarkNotificationReadResultDto {
  final String id;
  final bool isRead;
  final DateTime? readAt;

  const MarkNotificationReadResultDto({
    required this.id,
    required this.isRead,
    this.readAt,
  });

  factory MarkNotificationReadResultDto.fromJson(Map<String, dynamic> json) {
    return MarkNotificationReadResultDto(
      id: json['id']?.toString() ?? '',
      isRead: json['isRead'] == true,
      readAt: _parseUtcDateTime(json['readAt']),
    );
  }
}

class MarkAllNotificationsReadResultDto {
  final int updatedCount;
  final DateTime? readAt;

  const MarkAllNotificationsReadResultDto({
    required this.updatedCount,
    this.readAt,
  });

  factory MarkAllNotificationsReadResultDto.fromJson(Map<String, dynamic> json) {
    return MarkAllNotificationsReadResultDto(
      updatedCount: asInt(json['updatedCount']),
      readAt: _parseUtcDateTime(json['readAt']),
    );
  }
}

/// Supported customer notification preference flags on `/api/v1/notifications/preferences`.
class NotificationPreferencesDto {
  final bool pushEnabled;
  final bool queueEnabled;
  final bool appointmentEnabled;

  const NotificationPreferencesDto({
    this.pushEnabled = true,
    this.queueEnabled = true,
    this.appointmentEnabled = true,
  });

  NotificationPreferencesDto copyWith({
    bool? pushEnabled,
    bool? queueEnabled,
    bool? appointmentEnabled,
  }) {
    return NotificationPreferencesDto(
      pushEnabled: pushEnabled ?? this.pushEnabled,
      queueEnabled: queueEnabled ?? this.queueEnabled,
      appointmentEnabled: appointmentEnabled ?? this.appointmentEnabled,
    );
  }

  Map<String, dynamic> toJson() => {
        'pushEnabled': pushEnabled,
        'queueEnabled': queueEnabled,
        'appointmentEnabled': appointmentEnabled,
      };

  factory NotificationPreferencesDto.fromJson(Map<String, dynamic> json) {
    return NotificationPreferencesDto(
      pushEnabled: json['pushEnabled'] is bool
          ? json['pushEnabled'] as bool
          : true,
      queueEnabled: json['queueEnabled'] is bool
          ? json['queueEnabled'] as bool
          : true,
      appointmentEnabled: json['appointmentEnabled'] is bool
          ? json['appointmentEnabled'] as bool
          : true,
    );
  }

  @override
  bool operator ==(Object other) {
    return other is NotificationPreferencesDto &&
        other.pushEnabled == pushEnabled &&
        other.queueEnabled == queueEnabled &&
        other.appointmentEnabled == appointmentEnabled;
  }

  @override
  int get hashCode =>
      Object.hash(pushEnabled, queueEnabled, appointmentEnabled);
}

class RegisteredDeviceDto {
  final String id;
  final PushDevicePlatform platform;
  final String? deviceLabel;
  final bool isActive;
  final DateTime? lastSeenAt;

  const RegisteredDeviceDto({
    required this.id,
    required this.platform,
    this.deviceLabel,
    required this.isActive,
    this.lastSeenAt,
  });

  static PushDevicePlatform _parsePlatform(String? raw) {
    final normalized = raw?.trim().toLowerCase();
    for (final p in PushDevicePlatform.values) {
      if (p.apiValue == normalized) return p;
    }
    return PushDevicePlatform.android;
  }

  factory RegisteredDeviceDto.fromJson(Map<String, dynamic> json) {
    return RegisteredDeviceDto(
      id: json['id']?.toString() ?? '',
      platform: _parsePlatform(json['platform']?.toString()),
      deviceLabel: _nonEmptyString(json['deviceLabel']),
      isActive: json['isActive'] == true,
      lastSeenAt: _parseUtcDateTime(json['lastSeenAt']),
    );
  }

  @override
  String toString() =>
      'RegisteredDeviceDto(id: $id, platform: ${platform.apiValue}, isActive: $isActive)';
}

class RevokedDeviceResultDto {
  final String id;
  final bool isActive;
  final DateTime? revokedAt;

  const RevokedDeviceResultDto({
    required this.id,
    required this.isActive,
    this.revokedAt,
  });

  factory RevokedDeviceResultDto.fromJson(Map<String, dynamic> json) {
    return RevokedDeviceResultDto(
      id: json['id']?.toString() ?? '',
      isActive: json['isActive'] == true,
      revokedAt: _parseUtcDateTime(json['revokedAt']),
    );
  }
}
