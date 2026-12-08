import 'package:dio/dio.dart';
import '../../core/network/api_request_helper.dart';
import '../../core/notifications/push_token_provider.dart';
import '../models/home_models.dart';
import '../models/notification_models.dart';

abstract class NotificationRepository {
  Future<PaginatedNotificationsDto> getNotifications({
    int page = 1,
    int limit = 20,
    NotificationInboxFilter filter = const NotificationInboxFilter(),
  });

  Future<int> getUnreadCount();

  Future<MarkNotificationReadResultDto> markNotificationRead(
    String notificationId,
  );

  Future<MarkAllNotificationsReadResultDto> markAllRead();

  Future<NotificationPreferencesDto> getPreferences();

  Future<NotificationPreferencesDto> updatePreferences({
    bool? pushEnabled,
    bool? queueEnabled,
    bool? appointmentEnabled,
  });

  Future<RegisteredDeviceDto> registerDevice({
    required String fcmToken,
    required PushDevicePlatform platform,
    String? deviceLabel,
  });

  Future<RevokedDeviceResultDto> revokeDeviceByToken({
    required String fcmToken,
  });

  Future<RevokedDeviceResultDto> revokeDeviceById({
    required String deviceId,
  });
}

class ApiNotificationRepository implements NotificationRepository {
  final Dio _dio;

  const ApiNotificationRepository({required this._dio});

  @override
  Future<PaginatedNotificationsDto> getNotifications({
    int page = 1,
    int limit = 20,
    NotificationInboxFilter filter = const NotificationInboxFilter(),
  }) {
    return runApiCall(() async {
      final response = await _dio.get<Map<String, dynamic>>(
        '/notifications',
        queryParameters: filter.toQueryParameters(page: page, limit: limit),
      );
      return PaginatedNotificationsDto.fromJson(extractDataMap(response));
    });
  }

  @override
  Future<int> getUnreadCount() {
    return runApiCall(() async {
      final response = await _dio.get<Map<String, dynamic>>(
        '/notifications/unread-count',
      );
      return asInt(extractDataMap(response)['unreadCount']);
    });
  }

  @override
  Future<MarkNotificationReadResultDto> markNotificationRead(
    String notificationId,
  ) {
    return runApiCall(() async {
      final response = await _dio.patch<Map<String, dynamic>>(
        '/notifications/$notificationId/read',
      );
      return MarkNotificationReadResultDto.fromJson(extractDataMap(response));
    });
  }

  @override
  Future<MarkAllNotificationsReadResultDto> markAllRead() {
    return runApiCall(() async {
      final response = await _dio.patch<Map<String, dynamic>>(
        '/notifications/read-all',
      );
      return MarkAllNotificationsReadResultDto.fromJson(
        extractDataMap(response),
      );
    });
  }

  @override
  Future<NotificationPreferencesDto> getPreferences() {
    return runApiCall(() async {
      final response = await _dio.get<Map<String, dynamic>>(
        '/notifications/preferences',
      );
      return NotificationPreferencesDto.fromJson(extractDataMap(response));
    });
  }

  @override
  Future<NotificationPreferencesDto> updatePreferences({
    bool? pushEnabled,
    bool? queueEnabled,
    bool? appointmentEnabled,
  }) {
    final payload = <String, dynamic>{
      'pushEnabled': ?pushEnabled,
      'queueEnabled': ?queueEnabled,
      'appointmentEnabled': ?appointmentEnabled,
    };

    return runApiCall(() async {
      final response = await _dio.patch<Map<String, dynamic>>(
        '/notifications/preferences',
        data: payload,
      );
      return NotificationPreferencesDto.fromJson(extractDataMap(response));
    });
  }

  @override
  Future<RegisteredDeviceDto> registerDevice({
    required String fcmToken,
    required PushDevicePlatform platform,
    String? deviceLabel,
  }) {
    final payload = <String, dynamic>{
      'fcmToken': fcmToken,
      'platform': platform.apiValue,
      if (deviceLabel != null && deviceLabel.trim().isNotEmpty)
        'deviceLabel': deviceLabel.trim(),
    };

    return runApiCall(() async {
      final response = await _dio.post<Map<String, dynamic>>(
        '/notifications/devices',
        data: payload,
      );
      return RegisteredDeviceDto.fromJson(extractDataMap(response));
    });
  }

  @override
  Future<RevokedDeviceResultDto> revokeDeviceByToken({
    required String fcmToken,
  }) {
    return runApiCall(() async {
      final response = await _dio.post<Map<String, dynamic>>(
        '/notifications/devices/revoke',
        data: {'fcmToken': fcmToken},
      );
      return RevokedDeviceResultDto.fromJson(extractDataMap(response));
    });
  }

  @override
  Future<RevokedDeviceResultDto> revokeDeviceById({
    required String deviceId,
  }) {
    return runApiCall(() async {
      final response = await _dio.delete<Map<String, dynamic>>(
        '/notifications/devices/$deviceId',
      );
      return RevokedDeviceResultDto.fromJson(extractDataMap(response));
    });
  }
}
