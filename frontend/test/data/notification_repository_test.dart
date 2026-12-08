import 'dart:convert';
import 'dart:typed_data';
import 'package:dio/dio.dart';
import 'package:flowguard/core/network/api_exception.dart';
import 'package:flowguard/core/notifications/push_token_provider.dart';
import 'package:flowguard/data/models/notification_models.dart';
import 'package:flowguard/data/repositories/notification_repository.dart';
import 'package:flutter_test/flutter_test.dart';

class _NotifRecordingAdapter implements HttpClientAdapter {
  final List<RequestOptions> requests = [];
  ResponseBody Function(RequestOptions options)? handler;

  @override
  void close({bool force = false}) {}

  @override
  Future<ResponseBody> fetch(
    RequestOptions options,
    Stream<Uint8List>? requestStream,
    Future<void>? cancelFuture,
  ) async {
    requests.add(options);
    if (handler != null) {
      return handler!(options);
    }
    return _jsonResponse({'data': {}});
  }
}

ResponseBody _jsonResponse(Map<String, dynamic> body, {int statusCode = 200}) {
  return ResponseBody.fromString(
    jsonEncode(body),
    statusCode,
    headers: {
      Headers.contentTypeHeader: [Headers.jsonContentType],
    },
  );
}

void main() {
  test('CustomerNotificationDto resolves queue, appointment, and unsupported support targets safely',
      () {
    final queueItem = CustomerNotificationDto.fromJson({
      'id': 'n-1',
      'category': 'QUEUE',
      'eventType': 'QUEUE_TOKEN_CALLED',
      'title': 'Token V-001 called',
      'message': 'Please confirm presence.',
      'queueEntryId': 'q-entry-1',
      'payload': {
        'targetType': 'QUEUE_ENTRY',
        'queueEntryId': 'q-entry-1',
      },
      'isRead': false,
      'readAt': null,
      'createdAt': '2026-12-08T10:00:00.000Z',
    });
    expect(queueItem.isNavigable, isTrue);
    expect(queueItem.resolveNavigationTarget().type, NotificationTargetType.queueEntry);
    expect(queueItem.resolveNavigationTarget().entityId, 'q-entry-1');

    final apptItem = CustomerNotificationDto.fromJson({
      'id': 'n-2',
      'category': 'APPOINTMENT',
      'eventType': 'APPOINTMENT_BOOKED',
      'title': 'Appointment confirmed',
      'message': 'APT-100 confirmed.',
      'appointmentId': 'appt-1',
      'payload': {
        'targetType': 'APPOINTMENT',
        'appointmentId': 'appt-1',
      },
      'isRead': true,
      'readAt': '2026-12-08T10:05:00.000Z',
      'createdAt': '2026-12-08T10:00:00.000Z',
    });
    expect(apptItem.isNavigable, isTrue);
    expect(apptItem.resolveNavigationTarget().type, NotificationTargetType.appointment);
    expect(apptItem.resolveNavigationTarget().entityId, 'appt-1');

    final supportItem = CustomerNotificationDto.fromJson({
      'id': 'n-3',
      'category': 'SYSTEM',
      'eventType': 'SUPPORT_TICKET_CREATED',
      'title': 'Support ticket opened',
      'message': 'Ticket T-1 created.',
      'referenceId': 'ticket-1',
      'payload': {
        'targetType': 'SUPPORT_TICKET',
        'ticketId': 'ticket-1',
      },
      'isRead': false,
      'createdAt': '2026-12-08T10:00:00.000Z',
    });
    expect(supportItem.isNavigable, isFalse);
    expect(supportItem.resolveNavigationTarget().type, NotificationTargetType.none);
  });

  test('ApiNotificationRepository parses paginated inbox, filters, unread count, and read mutations',
      () async {
    final adapter = _NotifRecordingAdapter();
    final dio = Dio(BaseOptions(baseUrl: 'http://localhost:3000/api/v1'))
      ..httpClientAdapter = adapter;
    final repo = ApiNotificationRepository(dio: dio);

    adapter.handler = (req) {
      if (req.path == '/notifications') {
        return _jsonResponse({
          'data': {
            'items': [
              {
                'id': 'n-1',
                'category': 'QUEUE',
                'eventType': 'QUEUE_TOKEN_ISSUED',
                'title': 'Queue token issued',
                'message': 'Your token V-002 has been issued.',
                'queueEntryId': 'entry-2',
                'isRead': false,
                'readAt': null,
                'createdAt': '2026-12-08T10:00:00.000Z',
              },
            ],
            'unreadCount': 3,
            'pagination': {
              'page': 1,
              'limit': 15,
              'total': 4,
              'totalPages': 1,
              'hasNext': false,
            },
          },
        });
      }
      if (req.path == '/notifications/unread-count') {
        return _jsonResponse({'data': {'unreadCount': 2}});
      }
      if (req.path == '/notifications/n-1/read') {
        return _jsonResponse({
          'data': {
            'id': 'n-1',
            'isRead': true,
            'readAt': '2026-12-08T10:10:00.000Z',
          },
        });
      }
      if (req.path == '/notifications/missing-id/read') {
        return _jsonResponse({'status': 'NOTIFICATION_NOT_FOUND'}, statusCode: 404);
      }
      if (req.path == '/notifications/read-all') {
        return _jsonResponse({
          'data': {
            'updatedCount': 2,
            'readAt': '2026-12-08T10:15:00.000Z',
          },
        });
      }
      return _jsonResponse({}, statusCode: 404);
    };

    final inbox = await repo.getNotifications(
      page: 1,
      limit: 15,
      filter: const NotificationInboxFilter(
        category: NotificationCategory.queue,
        unreadOnly: true,
      ),
    );
    expect(adapter.requests[0].queryParameters, {
      'page': 1,
      'limit': 15,
      'unreadOnly': true,
      'category': 'QUEUE',
    });
    expect(inbox.unreadCount, 3);
    expect(inbox.items.single.title, 'Queue token issued');
    expect(inbox.items.single.message, 'Your token V-002 has been issued.');

    expect(await repo.getUnreadCount(), 2);

    final marked = await repo.markNotificationRead('n-1');
    expect(adapter.requests[2].method, 'PATCH');
    expect(marked.isRead, isTrue);

    await expectLater(
      repo.markNotificationRead('missing-id'),
      throwsA(
        isA<ApiException>()
            .having((e) => e.statusCode, 'statusCode', 404)
            .having((e) => e.code, 'code', 'NOTIFICATION_NOT_FOUND'),
      ),
    );

    final markedAll = await repo.markAllRead();
    expect(adapter.requests[4].method, 'PATCH');
    expect(markedAll.updatedCount, 2);
  });

  test('ApiNotificationRepository handles preferences and device registration/revocation without logging tokens',
      () async {
    final adapter = _NotifRecordingAdapter();
    final dio = Dio(BaseOptions(baseUrl: 'http://localhost:3000/api/v1'))
      ..httpClientAdapter = adapter;
    final repo = ApiNotificationRepository(dio: dio);

    adapter.handler = (req) {
      if (req.path == '/notifications/preferences' && req.method == 'GET') {
        return _jsonResponse({
          'data': {
            'pushEnabled': true,
            'queueEnabled': true,
            'appointmentEnabled': false,
          },
        });
      }
      if (req.path == '/notifications/preferences' && req.method == 'PATCH') {
        return _jsonResponse({
          'data': {
            'pushEnabled': false,
            'queueEnabled': true,
            'appointmentEnabled': false,
          },
        });
      }
      if (req.path == '/notifications/devices' && req.method == 'POST') {
        return _jsonResponse({
          'data': {
            'id': 'dev-1',
            'platform': 'android',
            'deviceLabel': 'Pixel 8',
            'isActive': true,
            'lastSeenAt': '2026-12-08T10:20:00.000Z',
          },
        }, statusCode: 201);
      }
      if (req.path == '/notifications/devices/revoke' && req.method == 'POST') {
        return _jsonResponse({
          'data': {
            'id': 'dev-1',
            'isActive': false,
            'revokedAt': '2026-12-08T10:25:00.000Z',
          },
        });
      }
      return _jsonResponse({'status': 'DEVICE_NOT_FOUND'}, statusCode: 404);
    };

    final prefs = await repo.getPreferences();
    expect(prefs.pushEnabled, isTrue);
    expect(prefs.appointmentEnabled, isFalse);

    final updatedPrefs = await repo.updatePreferences(pushEnabled: false);
    expect(updatedPrefs.pushEnabled, isFalse);
    expect(adapter.requests[1].data, {'pushEnabled': false});

    const regSnapshot = PushDeviceRegistrationData(
      token: 'secret-device-token-12345',
      platform: PushDevicePlatform.android,
      deviceLabel: 'Pixel 8',
    );
    expect(regSnapshot.toString(), isNot(contains('secret-device-token-12345')));

    final registered = await repo.registerDevice(
      fcmToken: regSnapshot.token,
      platform: regSnapshot.platform,
      deviceLabel: regSnapshot.deviceLabel,
    );
    expect(registered.id, 'dev-1');
    expect(registered.isActive, isTrue);

    final revoked = await repo.revokeDeviceByToken(fcmToken: regSnapshot.token);
    expect(revoked.id, 'dev-1');
    expect(revoked.isActive, isFalse);
  });
}
