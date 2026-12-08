import 'dart:convert';
import 'dart:typed_data';
import 'package:dio/dio.dart';
import 'package:flowguard/core/network/api_exception.dart';
import 'package:flowguard/data/models/review_models.dart';
import 'package:flowguard/data/models/support_models.dart';
import 'package:flowguard/data/repositories/review_repository.dart';
import 'package:flowguard/data/repositories/support_repository.dart';
import 'package:flutter_test/flutter_test.dart';

class _Phase8RecordingAdapter implements HttpClientAdapter {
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

Map<String, dynamic> _sampleReviewJson({
  required String id,
  String sourceType = 'QUEUE_ENTRY',
  String? queueEntryId = '11111111-1111-4111-8111-111111111111',
  String? appointmentId,
  int rating = 5,
}) {
  return {
    'id': id,
    'sourceType': sourceType,
    'appointmentId': appointmentId,
    'queueEntryId': queueEntryId,
    'queueTokenId': 'tok-1',
    'rating': rating,
    'comment': 'Great service',
    'tags': ['Cleanliness', 'Short Wait Time'],
    'moderationStatus': 'PUBLISHED',
    'business': {'id': 'biz-1', 'name': 'Northside Clinic', 'logo': null},
    'branch': {'id': 'br-1', 'name': 'Main Branch', 'city': 'Dehradun'},
    'service': {'id': 'svc-1', 'name': 'Dental Checkup'},
    'businessResponse': {
      'text': 'Thank you for visiting!',
      'createdAt': '2026-12-08T12:00:00.000Z',
      'updatedAt': '2026-12-08T12:00:00.000Z',
    },
    'createdAt': '2026-12-08T10:00:00.000Z',
    'updatedAt': '2026-12-08T10:00:00.000Z',
  };
}

Map<String, dynamic> _sampleTicketDetailJson({
  required String id,
  String status = 'OPEN',
  String priority = 'HIGH',
  bool includeInternalNote = false,
}) {
  return {
    'id': id,
    'ticketNumber': 'SUP-20261208-ABC12',
    'subject': 'Token did not advance',
    'category': 'QUEUE_ISSUE',
    'description': 'Waiting at counter for 40 minutes without call.',
    'priority': priority,
    'status': status,
    'relatedEntity': {
      'type': 'QUEUE_ENTRY',
      'id': '11111111-1111-4111-8111-111111111111',
    },
    'business': {'id': 'biz-1', 'name': 'Northside Clinic'},
    'branch': {'id': 'br-1', 'name': 'Main Branch'},
    'messageCount': 2,
    'resolvedAt': null,
    'closedAt': status == 'CLOSED' ? '2026-12-08T14:00:00.000Z' : null,
    'reopenedAt': null,
    'lastMessageAt': '2026-12-08T11:00:00.000Z',
    'createdAt': '2026-12-08T10:00:00.000Z',
    'updatedAt': '2026-12-08T11:00:00.000Z',
    'messages': [
      {
        'id': 'msg-1',
        'senderRole': 'CUSTOMER',
        'message': 'Waiting at counter for 40 minutes without call.',
        'createdAt': '2026-12-08T10:00:00.000Z',
      },
      if (includeInternalNote)
        {
          'id': 'msg-internal',
          'senderRole': 'SUPPORT_STAFF',
          'isInternalNote': true,
          'message': 'SECRET INTERNAL STAFF NOTE',
          'createdAt': '2026-12-08T10:30:00.000Z',
        },
      {
        'id': 'msg-2',
        'senderRole': 'SUPPORT_STAFF',
        'message': 'We are checking with the branch manager.',
        'createdAt': '2026-12-08T11:00:00.000Z',
      },
    ],
    'events': [
      {
        'id': 'ev-1',
        'action': 'CREATED',
        'previousStatus': null,
        'newStatus': 'OPEN',
        'actorRole': 'CUSTOMER',
        'createdAt': '2026-12-08T10:00:00.000Z',
      },
    ],
  };
}

void main() {
  group('ReviewRepository Contracts', () {
    test('rejects missing or simultaneous queueEntryId + appointmentId before HTTP call',
        () async {
      final adapter = _Phase8RecordingAdapter();
      final dio = Dio(BaseOptions(baseUrl: 'http://localhost:3000/api/v1'))
        ..httpClientAdapter = adapter;
      final repo = ApiReviewRepository(dio: dio);

      await expectLater(
        repo.createReview(rating: 5),
        throwsA(isA<ApiException>().having((e) => e.statusCode, 'code', 400)),
      );
      await expectLater(
        repo.createReview(
          queueEntryId: 'q-1',
          appointmentId: 'a-1',
          rating: 5,
        ),
        throwsA(isA<ApiException>().having((e) => e.statusCode, 'code', 400)),
      );
      expect(adapter.requests, isEmpty);
    });

    test('create, list, detail, update, delete, report and error mappings match backend contracts',
        () async {
      final adapter = _Phase8RecordingAdapter();
      final dio = Dio(BaseOptions(baseUrl: 'http://localhost:3000/api/v1'))
        ..httpClientAdapter = adapter;
      final repo = ApiReviewRepository(dio: dio);

      adapter.handler = (req) {
        if (req.path == '/reviews' && req.method == 'POST') {
          return _jsonResponse(
            {'data': _sampleReviewJson(id: 'rev-1')},
            statusCode: 201,
          );
        }
        if (req.path == '/reviews/me' && req.method == 'GET') {
          return _jsonResponse({
            'data': {
              'items': [_sampleReviewJson(id: 'rev-1')],
              'pagination': {
                'page': 1,
                'limit': 20,
                'total': 1,
                'totalPages': 1,
                'hasNext': false,
              },
            },
          });
        }
        if (req.path == '/reviews/rev-1' && req.method == 'GET') {
          return _jsonResponse({'data': _sampleReviewJson(id: 'rev-1')});
        }
        if (req.path == '/reviews/rev-1' && req.method == 'PATCH') {
          return _jsonResponse({'data': _sampleReviewJson(id: 'rev-1', rating: 3)});
        }
        if (req.path == '/reviews/rev-1' && req.method == 'DELETE') {
          return _jsonResponse({
            'data': {
              'id': 'rev-1',
              'deletedAt': '2026-12-08T13:00:00.000Z',
            },
          });
        }
        if (req.path == '/reviews/rev-other/report' && req.method == 'POST') {
          return _jsonResponse({
            'data': {
              'reportId': 'rep-1',
              'reviewId': 'rev-other',
              'moderationStatus': 'FLAGGED',
            },
          }, statusCode: 201);
        }
        if (req.path == '/reviews/rev-own/report' && req.method == 'POST') {
          return _jsonResponse(
            {'status': 'CANNOT_REPORT_OWN_REVIEW'},
            statusCode: 409,
          );
        }
        return _jsonResponse({'status': 'REVIEW_NOT_FOUND'}, statusCode: 404);
      };

      final created = await repo.createReview(
        queueEntryId: '11111111-1111-4111-8111-111111111111',
        rating: 5,
        comment: 'Great service',
        tags: ['Cleanliness', 'cleanliness', 'Short Wait Time'],
      );
      expect(adapter.requests[0].data['tags'], ['Cleanliness', 'Short Wait Time']);
      expect(created.sourceType, ReviewSourceType.queueEntry);
      expect(created.businessResponse?.text, 'Thank you for visiting!');

      final mine = await repo.getMyReviews(rating: 5);
      expect(mine.items, hasLength(1));

      final detail = await repo.getMyReviewDetail('rev-1');
      expect(detail.id, 'rev-1');

      final updated = await repo.updateReview(
        reviewId: 'rev-1',
        rating: 3,
        clearComment: true,
      );
      expect(adapter.requests[3].data['comment'], isNull);
      expect(updated.rating, 3);

      final deleted = await repo.deleteReview('rev-1');
      expect(deleted.id, 'rev-1');

      final reported = await repo.reportReview(
        reviewId: 'rev-other',
        reason: 'Spam content',
      );
      expect(reported.moderationStatus, ReviewModerationStatus.flagged);

      await expectLater(
        repo.reportReview(reviewId: 'rev-own', reason: 'Self test'),
        throwsA(
          isA<ApiException>()
              .having((e) => e.statusCode, 'code', 409)
              .having((e) => e.code, 'reason', 'CANNOT_REPORT_OWN_REVIEW'),
        ),
      );
    });
  });

  group('SupportRepository Contracts', () {
    test('rejects >1 related entity locally before HTTP request', () async {
      final adapter = _Phase8RecordingAdapter();
      final dio = Dio(BaseOptions(baseUrl: 'http://localhost:3000/api/v1'))
        ..httpClientAdapter = adapter;
      final repo = ApiSupportRepository(dio: dio);

      await expectLater(
        repo.createTicket(
          subject: 'Help needed',
          description: 'Need help with two separate items here.',
          category: SupportCategory.queueIssue,
          queueEntryId: 'q-1',
          appointmentId: 'a-1',
        ),
        throwsA(isA<ApiException>().having((e) => e.statusCode, 'code', 400)),
      );
      expect(adapter.requests, isEmpty);
    });

    test('create, list, detail (filtering internal notes), reply, close, reopen & rejection mapping',
        () async {
      final adapter = _Phase8RecordingAdapter();
      final dio = Dio(BaseOptions(baseUrl: 'http://localhost:3000/api/v1'))
        ..httpClientAdapter = adapter;
      final repo = ApiSupportRepository(dio: dio);

      adapter.handler = (req) {
        if (req.path == '/support/tickets' && req.method == 'POST') {
          return _jsonResponse(
            {'data': _sampleTicketDetailJson(id: 'tick-1')},
            statusCode: 201,
          );
        }
        if (req.path == '/support/tickets' && req.method == 'GET') {
          return _jsonResponse({
            'data': {
              'items': [_sampleTicketDetailJson(id: 'tick-1')],
              'pagination': {
                'page': 1,
                'limit': 20,
                'total': 1,
                'totalPages': 1,
                'hasNext': false,
              },
            },
          });
        }
        if (req.path == '/support/tickets/tick-1' && req.method == 'GET') {
          return _jsonResponse({
            'data': _sampleTicketDetailJson(
              id: 'tick-1',
              includeInternalNote: true,
            ),
          });
        }
        if (req.path == '/support/tickets/tick-1/messages' &&
            req.method == 'POST') {
          return _jsonResponse({
            'data': {
              'message': {
                'id': 'msg-3',
                'senderRole': 'CUSTOMER',
                'message': 'Thanks for checking!',
                'createdAt': '2026-12-08T11:30:00.000Z',
              },
              'ticketStatus': 'IN_PROGRESS',
            },
          }, statusCode: 201);
        }
        if (req.path == '/support/tickets/tick-1/close' &&
            req.method == 'POST') {
          return _jsonResponse({
            'data': _sampleTicketDetailJson(id: 'tick-1', status: 'CLOSED'),
          });
        }
        if (req.path == '/support/tickets/tick-1/reopen' &&
            req.method == 'POST') {
          return _jsonResponse(
            {'status': 'REOPEN_WINDOW_EXPIRED'},
            statusCode: 409,
          );
        }
        return _jsonResponse({'status': 'TICKET_NOT_FOUND'}, statusCode: 404);
      };

      final created = await repo.createTicket(
        subject: 'Token did not advance',
        description: 'Waiting at counter for 40 minutes without call.',
        category: SupportCategory.queueIssue,
        queueEntryId: '11111111-1111-4111-8111-111111111111',
        idempotencyKey: 'idem-ticket-1',
      );
      expect(adapter.requests[0].data.containsKey('priority'), isFalse);
      expect(adapter.requests[0].data['category'], 'QUEUE_ISSUE');
      expect(created.ticket.priority, SupportTicketPriority.high);

      final list = await repo.getMyTickets(status: SupportTicketStatus.open);
      expect(list.items, hasLength(1));

      final detail = await repo.getTicketDetail('tick-1');
      // Defensively stripped if ever present + backend omits it.
      expect(
        detail.messages.any((m) => m.message.contains('SECRET INTERNAL')),
        isFalse,
      );
      expect(detail.messages, hasLength(2));

      final reply = await repo.addMessage(
        ticketId: 'tick-1',
        message: 'Thanks for checking!',
        idempotencyKey: 'idem-msg-1',
      );
      expect(reply.ticketStatus, SupportTicketStatus.inProgress);

      final closed = await repo.closeTicket(ticketId: 'tick-1', reason: 'Done');
      expect(closed.ticket.status, SupportTicketStatus.closed);

      await expectLater(
        repo.reopenTicket(ticketId: 'tick-1'),
        throwsA(
          isA<ApiException>()
              .having((e) => e.statusCode, 'code', 409)
              .having((e) => e.code, 'reason', 'REOPEN_WINDOW_EXPIRED'),
        ),
      );
    });
  });
}
