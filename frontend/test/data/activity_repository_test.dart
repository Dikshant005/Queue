import 'dart:convert';
import 'dart:typed_data';
import 'package:dio/dio.dart';
import 'package:flowguard/core/network/api_exception.dart';
import 'package:flowguard/data/models/activity_models.dart';
import 'package:flowguard/data/models/appointment_models.dart';
import 'package:flowguard/data/models/queue_models.dart';
import 'package:flowguard/data/repositories/activity_repository.dart';
import 'package:flutter_test/flutter_test.dart';

class _ActivityRecordingAdapter implements HttpClientAdapter {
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
    return ResponseBody.fromString(jsonEncode({'data': {}}), 200, headers: {
      Headers.contentTypeHeader: [Headers.jsonContentType],
    });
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

Map<String, dynamic> _sampleQueueFeedItem({
  required String entryId,
  String? linkedAppointmentId,
  String? linkedBookingNumber,
  String? tokenDisplay = 'V-001',
}) {
  return {
    'activityId': 'queue:$entryId',
    'activityType': 'QUEUE',
    'sourceEntity': {
      'kind': 'QUEUE_ENTRY',
      'id': entryId,
    },
    'latestStatus': 'COMPLETED',
    'activityAt': '2026-12-08T10:30:00.000Z',
    'createdAt': '2026-12-08T09:50:00.000Z',
    'branch': {
      'id': 'branch-1',
      'name': 'Main Branch',
      'address': '500 Activity Blvd',
      'city': 'Dehradun',
      'timezone': 'Asia/Kolkata',
      'business': {
        'id': 'biz-1',
        'name': 'Northside Clinic',
        'logo': null,
      },
    },
    'services': [
      {
        'branchServiceId': 'bs-1',
        'name': 'Dental Checkup',
        'price': 500,
        'durationMinutes': 30,
        'order': 0,
      },
    ],
    'totalPrice': 500,
    'totalDurationMinutes': 30,
    'queue': {
      'entryType':
          linkedAppointmentId != null ? 'APPOINTMENT_SERVICE' : 'CUSTOMER_VISIT',
      'lane': {
        'id': 'lane-1',
        'kind': 'VISIT',
        'name': 'Main Visit Lane',
      },
      'token': tokenDisplay == null
          ? null
          : {
              'id': 'token-1',
              'tokenNumber': 1,
              'tokenLetter': 'V',
              'tokenDisplay': tokenDisplay,
              'status': 'COMPLETED',
            },
      'reason': null,
      'appointment': linkedAppointmentId == null
          ? null
          : {
              'appointmentId': linkedAppointmentId,
              'appointmentServiceId': 'appt-svc-1',
              'bookingNumber': linkedBookingNumber ?? 'APT-100',
              'scheduledStart': '2026-12-08T10:00:00.000Z',
              'scheduledEnd': '2026-12-08T10:30:00.000Z',
            },
    },
    'appointment': null,
    'latestEvent': {
      'id': 'evt-1',
      'action': 'COMPLETED',
      'previousStatus': 'IN_SERVICE',
      'newStatus': 'COMPLETED',
      'reason': null,
      'createdAt': '2026-12-08T10:30:00.000Z',
    },
    'events': [
      {
        'id': 'evt-1',
        'action': 'COMPLETED',
        'previousStatus': 'IN_SERVICE',
        'newStatus': 'COMPLETED',
        'reason': null,
        'createdAt': '2026-12-08T10:30:00.000Z',
      },
    ],
  };
}

Map<String, dynamic> _sampleAppointmentFeedItem({
  required String appointmentId,
  String bookingNumber = 'APT-100',
  String latestStatus = 'confirmed',
  bool checkedIn = true,
}) {
  return {
    'activityId': 'appointment:$appointmentId',
    'activityType': 'APPOINTMENT',
    'sourceEntity': {
      'kind': 'APPOINTMENT',
      'id': appointmentId,
    },
    'latestStatus': latestStatus,
    'activityAt': '2026-12-08T10:00:00.000Z',
    'createdAt': '2026-12-07T08:00:00.000Z',
    'branch': {
      'id': 'branch-1',
      'name': 'Main Branch',
      'address': '500 Activity Blvd',
      'city': 'Dehradun',
      'timezone': 'Asia/Kolkata',
      'business': {
        'id': 'biz-1',
        'name': 'Northside Clinic',
        'logo': null,
      },
    },
    'services': [
      {
        'branchServiceId': 'bs-1',
        'name': 'Dental Checkup',
        'price': 500,
        'durationMinutes': 30,
        'order': 0,
        'scheduledStart': '2026-12-08T10:00:00.000Z',
        'scheduledEnd': '2026-12-08T10:30:00.000Z',
        'checkedIn': checkedIn,
      },
    ],
    'totalPrice': 500,
    'totalDurationMinutes': 30,
    'queue': null,
    'appointment': {
      'bookingNumber': bookingNumber,
      'scheduledStart': '2026-12-08T10:00:00.000Z',
      'scheduledEnd': '2026-12-08T10:30:00.000Z',
      'cancellationReason': null,
      'cancelledAt': null,
    },
    'latestEvent': {
      'id': 'aevt-1',
      'action': 'BOOKED',
      'previousStatus': null,
      'newStatus': latestStatus,
      'reason': null,
      'createdAt': '2026-12-07T08:00:00.000Z',
      'scheduledStart': '2026-12-08T10:00:00.000Z',
      'scheduledEnd': '2026-12-08T10:30:00.000Z',
    },
    'events': [
      {
        'id': 'aevt-1',
        'action': 'BOOKED',
        'previousStatus': null,
        'newStatus': latestStatus,
        'reason': null,
        'createdAt': '2026-12-07T08:00:00.000Z',
        'scheduledStart': '2026-12-08T10:00:00.000Z',
        'scheduledEnd': '2026-12-08T10:30:00.000Z',
      },
    ],
  };
}

void main() {
  const queueUuid = '11111111-1111-4111-8111-111111111111';
  const apptUuid = '22222222-2222-4222-8222-222222222222';

  test('ParsedActivityId parses canonical prefixes and rejects malformed IDs', () {
    final parsedQueue = ParsedActivityId.parse('QUEUE:${queueUuid.toUpperCase()}');
    expect(parsedQueue.activityType, ActivityType.queue);
    expect(parsedQueue.entityId, queueUuid);
    expect(parsedQueue.raw, 'queue:$queueUuid');

    final parsedAppt = ParsedActivityId.parse('appointment:$apptUuid');
    expect(parsedAppt.activityType, ActivityType.appointment);
    expect(parsedAppt.entityId, apptUuid);

    expect(ParsedActivityId.tryParse('not-prefixed-uuid'), isNull);
    expect(ParsedActivityId.tryParse('other:$queueUuid'), isNull);
    expect(ParsedActivityId.tryParse('queue:1234'), isNull);
  });

  test('ActivityFeedFilter validates calendar dates and date range order', () {
    expect(ActivityFeedFilter.isValidDateString('2026-12-08'), isTrue);
    expect(ActivityFeedFilter.isValidDateString('2026-02-30'), isFalse);
    expect(ActivityFeedFilter.isValidDateRange('2026-12-01', '2026-12-08'), isTrue);
    expect(ActivityFeedFilter.isValidDateRange('2026-12-10', '2026-12-09'), isFalse);
  });

  test('ApiActivityRepository fetches unified feed, filters, and preserves queue + appointment items',
      () async {
    final adapter = _ActivityRecordingAdapter();
    final dio = Dio(BaseOptions(baseUrl: 'http://localhost:3000/api/v1'))
      ..httpClientAdapter = adapter;
    final repo = ApiActivityRepository(dio: dio);

    adapter.handler = (_) => _jsonResponse({
          'data': {
            'items': [
              _sampleQueueFeedItem(
                entryId: queueUuid,
                linkedAppointmentId: apptUuid,
                linkedBookingNumber: 'APT-100',
              ),
              _sampleAppointmentFeedItem(
                appointmentId: apptUuid,
                bookingNumber: 'APT-100',
              ),
            ],
            'pagination': {
              'page': 1,
              'limit': 10,
              'total': 2,
              'totalPages': 1,
              'hasNext': false,
            },
          },
        });

    final feed = await repo.getActivityFeed(
      page: 1,
      limit: 10,
      filter: const ActivityFeedFilter(
        type: ActivityType.queue,
        status: ActivityStatusFilter.completed,
        fromDate: '2026-12-01',
        toDate: '2026-12-08',
      ),
    );

    expect(adapter.requests.single.path, '/activity');
    expect(adapter.requests.single.queryParameters, {
      'page': 1,
      'limit': 10,
      'type': 'QUEUE',
      'status': 'COMPLETED',
      'fromDate': '2026-12-01',
      'toDate': '2026-12-08',
    });

    expect(feed.items, hasLength(2));
    expect(feed.items[0].activityId, 'queue:$queueUuid');
    expect(feed.items[0].queue?.token?.tokenDisplay, 'V-001');
    expect(feed.items[0].queue?.appointment?.bookingNumber, 'APT-100');
    expect(feed.items[0].queueStatus, QueueEntryStatus.completed);
    expect(feed.items[1].activityId, 'appointment:$apptUuid');
    expect(feed.items[1].appointmentStatus, AppointmentStatus.confirmed);
    expect(feed.items[1].hasAnyServiceCheckedIn, isTrue);
  });

  test('ApiActivityRepository rejects invalid date range & invalid activityId before HTTP call',
      () async {
    final adapter = _ActivityRecordingAdapter();
    final dio = Dio(BaseOptions(baseUrl: 'http://localhost:3000/api/v1'))
      ..httpClientAdapter = adapter;
    final repo = ApiActivityRepository(dio: dio);

    await expectLater(
      repo.getActivityFeed(
        filter: const ActivityFeedFilter(
          fromDate: '2026-12-10',
          toDate: '2026-12-01',
        ),
      ),
      throwsA(
        isA<ApiException>().having((e) => e.statusCode, 'statusCode', 400),
      ),
    );

    await expectLater(
      repo.getActivityDetail('invalid-id'),
      throwsA(
        isA<ApiException>().having((e) => e.statusCode, 'statusCode', 400),
      ),
    );

    expect(adapter.requests, isEmpty);
  });

  test('ApiActivityRepository parses queue detail, appointment detail, and maps 404 ACTIVITY_NOT_FOUND',
      () async {
    final adapter = _ActivityRecordingAdapter();
    final dio = Dio(BaseOptions(baseUrl: 'http://localhost:3000/api/v1'))
      ..httpClientAdapter = adapter;
    final repo = ApiActivityRepository(dio: dio);

    adapter.handler = (req) {
      if (req.path == '/activity/queue:$queueUuid') {
        return _jsonResponse({
          'data': {
            ..._sampleQueueFeedItem(entryId: queueUuid),
            'detail': {
              'id': queueUuid,
              'entryType': 'CUSTOMER_VISIT',
              'status': 'COMPLETED',
              'branch': {
                'id': 'branch-1',
                'name': 'Main Branch',
                'business': {'id': 'biz-1', 'name': 'Northside Clinic'},
              },
              'lane': {'id': 'lane-1', 'kind': 'VISIT', 'name': 'Main Visit Lane'},
              'session': {
                'id': 'sess-1',
                'sessionDate': '2026-12-08T00:00:00.000Z',
                'status': 'open',
              },
              'services': [
                {
                  'id': 'qsvc-1',
                  'branchServiceId': 'bs-1',
                  'serviceNameSnapshot': 'Dental Checkup',
                  'servicePriceSnapshot': 500,
                  'durationMinutesSnapshot': 30,
                  'serviceOrder': 0,
                },
              ],
              'token': {
                'id': 'token-1',
                'tokenNumber': 1,
                'tokenLetter': 'V',
                'tokenDisplay': 'V-001',
                'status': 'COMPLETED',
              },
            },
          },
        });
      }
      if (req.path == '/activity/appointment:$apptUuid') {
        return _jsonResponse({
          'data': {
            ..._sampleAppointmentFeedItem(appointmentId: apptUuid),
            'detail': {
              'id': apptUuid,
              'bookingNumber': 'APT-100',
              'status': 'confirmed',
              'scheduledStart': '2026-12-08T10:00:00.000Z',
              'scheduledEnd': '2026-12-08T10:30:00.000Z',
              'totalPrice': 500,
              'totalDurationMinutes': 30,
              'branch': {
                'id': 'branch-1',
                'name': 'Main Branch',
                'timezone': 'Asia/Kolkata',
                'business': {'id': 'biz-1', 'name': 'Northside Clinic'},
              },
              'services': [],
            },
          },
        });
      }
      return _jsonResponse({'status': 'ACTIVITY_NOT_FOUND'}, statusCode: 404);
    };

    final queueDetail = await repo.getActivityDetail('QUEUE:$queueUuid');
    expect(queueDetail.queueDetail, isNotNull);
    expect(queueDetail.queueDetail!.id, queueUuid);
    expect(queueDetail.queueDetail!.token?.tokenDisplay, 'V-001');
    expect(queueDetail.appointmentDetail, isNull);

    final apptDetail = await repo.getActivityDetail('appointment:$apptUuid');
    expect(apptDetail.appointmentDetail, isNotNull);
    expect(apptDetail.appointmentDetail!.bookingNumber, 'APT-100');
    expect(apptDetail.queueDetail, isNull);

    await expectLater(
      repo.getActivityDetail('queue:33333333-3333-4333-8333-333333333333'),
      throwsA(
        isA<ApiException>()
            .having((e) => e.statusCode, 'statusCode', 404)
            .having((e) => e.code, 'code', 'ACTIVITY_NOT_FOUND'),
      ),
    );
  });
}
