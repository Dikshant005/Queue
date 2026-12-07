import 'dart:convert';
import 'dart:typed_data';
import 'package:dio/dio.dart';
import 'package:flowguard/core/network/api_exception.dart';
import 'package:flowguard/core/network/dio_client.dart';
import 'package:flowguard/core/storage/token_storage.dart';
import 'package:flowguard/data/models/queue_models.dart';
import 'package:flowguard/data/repositories/queue_repository.dart';
import 'package:flutter_test/flutter_test.dart';

class _InMemoryTokenStorage implements TokenStorage {
  AuthTokens? _tokens;
  _InMemoryTokenStorage(this._tokens);

  @override
  Future<void> clearTokens() async => _tokens = null;
  @override
  Future<String?> readAccessToken() async => _tokens?.accessToken;
  @override
  Future<String?> readRefreshToken() async => _tokens?.refreshToken;
  @override
  Future<AuthTokens?> readTokens() async => _tokens;
  @override
  Future<void> saveTokens(AuthTokens tokens) async => _tokens = tokens;
}

class _MockAdapter implements HttpClientAdapter {
  final Future<ResponseBody> Function(
    RequestOptions options,
    Map<String, dynamic>? body,
  ) handler;

  _MockAdapter(this.handler);

  @override
  void close({bool force = false}) {}

  @override
  Future<ResponseBody> fetch(
    RequestOptions options,
    Stream<Uint8List>? requestStream,
    Future<void>? cancelFuture,
  ) async {
    Map<String, dynamic>? body;
    if (requestStream != null) {
      final bytes = await requestStream.expand((chunk) => chunk).toList();
      if (bytes.isNotEmpty) {
        final decoded = jsonDecode(utf8.decode(bytes));
        if (decoded is Map<String, dynamic>) body = decoded;
      }
    }
    return handler(options, body);
  }
}

ResponseBody _json(int statusCode, Map<String, dynamic> body) {
  return ResponseBody.fromString(
    jsonEncode(body),
    statusCode,
    headers: {
      Headers.contentTypeHeader: [Headers.jsonContentType],
    },
  );
}

DioClient _createClient(_MockAdapter adapter) {
  final client = DioClient(
    baseUrl: 'http://localhost:3000/api/v1',
    tokenStorage: _InMemoryTokenStorage(
      const AuthTokens(accessToken: 'acc', refreshToken: 'ref'),
    ),
    onSessionExpired: () {},
    httpClientAdapter: adapter,
  );
  return client;
}

Map<String, dynamic> _entryJson({
  required String id,
  required String status,
  String entryType = 'CUSTOMER_VISIT',
  Map<String, dynamic>? token,
  String? declineReason,
  String? cancellationReason,
  String? deadlineAt,
}) =>
    {
      'id': id,
      'entryType': entryType,
      'status': status,
      'branch': {
        'id': 'br-1',
        'name': 'North Branch',
        'address': '12 Rajpur Rd',
        'city': 'Dehradun',
        'business': {
          'id': 'biz-1',
          'name': 'Sunrise Clinic',
          'logo': null,
        },
      },
      'lane': {
        'id': 'lane-1',
        'kind': entryType == 'CUSTOMER_TASK' ? 'TASK' : 'VISIT',
        'name': entryType == 'CUSTOMER_TASK' ? 'ECG Desk' : 'Main Queue',
      },
      'session': {
        'id': 'sess-1',
        'status': 'open',
        'startsAt': null,
        'endsAt': null,
        'openedAt': '2026-12-08T08:00:00.000Z',
        'closedAt': null,
      },
      'services': [
        {
          'branchServiceId': 'bs-1',
          'name': 'General Consultation',
          'price': 350,
          'durationMinutes': 20,
          'order': 0,
        },
      ],
      'token': token,
      'appointment': null,
      'presenceConfirmationDeadlineAt': deadlineAt,
      'declineReason': declineReason,
      'cancellationReason': cancellationReason,
      'createdAt': '2026-12-08T09:00:00.000Z',
      'updatedAt': '2026-12-08T09:05:00.000Z',
      'approvedAt': status == 'PENDING_APPROVAL' ? null : '2026-12-08T09:02:00.000Z',
      'declinedAt': status == 'DECLINED' ? '2026-12-08T09:04:00.000Z' : null,
      'calledAt': status == 'CALLED' ? '2026-12-08T09:10:00.000Z' : null,
      'presenceConfirmedAt':
          status == 'READY_FOR_SERVICE' ? '2026-12-08T09:11:00.000Z' : null,
      'serviceStartedAt':
          status == 'IN_SERVICE' ? '2026-12-08T09:12:00.000Z' : null,
      'completedAt':
          status == 'COMPLETED' ? '2026-12-08T09:30:00.000Z' : null,
      'cancelledAt':
          status == 'CANCELLED' ? '2026-12-08T09:08:00.000Z' : null,
      'noShowAt': status == 'NO_SHOW' ? '2026-12-08T09:20:00.000Z' : null,
    };

void main() {
  group('QueueRepository', () {
    test('parses VISIT, TASK, and NO_ACTIVE_SESSION public branch queue info',
        () async {
      final client = _createClient(_MockAdapter((options, body) async {
        if (options.path == '/branches/br-visit/queue') {
          return _json(200, {
            'data': {
              'branch': {
                'id': 'br-visit',
                'name': 'North Branch',
                'businessName': 'Sunrise Clinic',
                'operatingModel': 'VISIT',
              },
              'configurationStatus': 'CONFIGURED',
              'availability': 'OPEN',
              'session': {
                'status': 'open',
                'openedAt': '2026-12-08T08:00:00.000Z',
                'acceptsIncoming': true,
              },
              'lanes': [
                {
                  'name': 'Main Queue',
                  'type': 'VISIT',
                  'active': true,
                  'service': null,
                  'paused': false,
                  'capacity': 20,
                  'availableCapacity': 16,
                  'waitingCount': 3,
                  'calledCount': 1,
                  'currentlyServing': ['A-001'],
                  'acceptsNewRequests': true,
                },
              ],
              'services': [
                {
                  'id': 'svc-1',
                  'branchServiceId': 'bs-1',
                  'name': 'General Consultation',
                  'active': true,
                  'queueEnabled': true,
                  'acceptsNewRequests': true,
                },
              ],
            },
          });
        }
        return _json(200, {
          'data': {
            'branch': {
              'id': 'br-task',
              'name': 'Diag Center',
              'businessName': 'LabCare',
              'operatingModel': 'TASK',
            },
            'configurationStatus': 'CONFIGURED',
            'availability': 'NO_ACTIVE_SESSION',
            'session': null,
            'lanes': [
              {
                'name': 'ECG',
                'type': 'TASK',
                'active': true,
                'service': {'id': 'svc-ecg', 'name': 'ECG'},
                'paused': null,
                'capacity': 10,
                'availableCapacity': null,
                'waitingCount': null,
                'calledCount': null,
                'currentlyServing': <String>[],
                'acceptsNewRequests': false,
              },
            ],
            'services': [],
          },
        });
      }));
      final repo = ApiQueueRepository(dio: client.dio);

      final visit = await repo.getBranchQueueInfo('br-visit');
      expect(visit.branch.isVisitModel, isTrue);
      expect(visit.isAcceptingRequests, isTrue);
      expect(visit.lanes.single.currentlyServing, ['A-001']);
      expect(visit.lanes.single.waitingCount, 3);
      expect(visit.services.single.submissionServiceId, 'bs-1');

      final task = await repo.getBranchQueueInfo('br-task');
      expect(task.branch.isTaskModel, isTrue);
      expect(task.hasActiveSession, isFalse);
      expect(task.isAcceptingRequests, isFalse);
      expect(task.lanes.single.waitingCount, isNull);
    });

    test('submitQueueEntry sends payload, parses 201 CREATED and 200 REPLAYED',
        () async {
      Map<String, dynamic>? capturedBody;
      var callCount = 0;

      final client = _createClient(_MockAdapter((options, body) async {
        callCount++;
        capturedBody = body;
        return _json(callCount == 1 ? 201 : 200, {
          'data': {
            'id': 'entry-10',
            'entryType': 'CUSTOMER_VISIT',
            'status': 'PENDING_APPROVAL',
            'createdAt': '2026-12-08T09:00:00.000Z',
            'services': [
              {
                'branchServiceId': 'bs-1',
                'name': 'Consultation',
                'price': 300,
                'durationMinutes': 15,
                'order': 0,
              },
            ],
          },
        });
      }));
      final repo = ApiQueueRepository(dio: client.dio);

      final created = await repo.submitQueueEntry(
        branchId: 'br-1',
        branchServiceIds: const ['bs-1'],
        idempotencyKey: 'idem-key-1',
      );
      expect(capturedBody?['branchServiceIds'], ['bs-1']);
      expect(capturedBody?['idempotencyKey'], 'idem-key-1');
      expect(created.status, QueueEntryStatus.pendingApproval);
      expect(created.wasReplayed, isFalse);
      expect(created.token, isNull);

      final replayed = await repo.submitQueueEntry(
        branchId: 'br-1',
        branchServiceIds: const ['bs-1'],
        idempotencyKey: 'idem-key-1',
      );
      expect(replayed.wasReplayed, isTrue);
    });

    test('getActiveQueueEntries parses data.items collection with nullable token',
        () async {
      final client = _createClient(_MockAdapter((options, body) async {
        expect(options.path, '/queues/me/active');
        return _json(200, {
          'data': {
            'items': [
              _entryJson(id: 'e-pending', status: 'PENDING_APPROVAL'),
              _entryJson(
                id: 'e-waiting',
                status: 'WAITING',
                token: {
                  'id': 'tok-1',
                  'tokenNumber': 12,
                  'tokenLetter': 'A',
                  'tokenDisplay': 'A-012',
                  'status': 'waiting',
                  'joinedAt': '2026-12-08T09:02:00.000Z',
                  'calledAt': null,
                  'completedAt': null,
                },
              ),
            ],
          },
        });
      }));
      final repo = ApiQueueRepository(dio: client.dio);

      final items = await repo.getActiveQueueEntries();
      expect(items, hasLength(2));
      expect(items[0].status, QueueEntryStatus.pendingApproval);
      expect(items[0].hasIssuedToken, isFalse);
      expect(items[1].status, QueueEntryStatus.waiting);
      expect(items[1].token?.tokenDisplay, 'A-012');
    });

    test('getQueueEntryDetail parses all statuses and deadline/reasons',
        () async {
      final statuses = [
        'PENDING_APPROVAL',
        'WAITING',
        'CALLED',
        'READY_FOR_SERVICE',
        'IN_SERVICE',
        'COMPLETED',
        'CANCELLED',
        'NO_SHOW',
        'DECLINED',
      ];
      var idx = 0;
      final client = _createClient(_MockAdapter((options, body) async {
        final s = statuses[idx++];
        return _json(200, {
          'data': _entryJson(
            id: 'e-$s',
            status: s,
            deadlineAt: s == 'CALLED' ? '2026-12-08T09:15:00.000Z' : null,
            declineReason: s == 'DECLINED' ? 'Branch closing soon' : null,
            cancellationReason: s == 'CANCELLED' ? 'Changed plans' : null,
          ),
        });
      }));
      final repo = ApiQueueRepository(dio: client.dio);

      for (final raw in statuses) {
        final detail = await repo.getQueueEntryDetail('e-$raw');
        expect(detail.status.apiValue, raw);
        if (raw == 'CALLED') {
          expect(detail.presenceConfirmationDeadlineAt, isNotNull);
        }
        if (raw == 'DECLINED') {
          expect(detail.declineReason, 'Branch closing soon');
          expect(detail.status.isTerminal, isTrue);
          expect(detail.isCustomerCancellable, isFalse);
        }
        if (raw == 'IN_SERVICE') {
          expect(detail.status.isActive, isTrue);
          expect(detail.isCustomerCancellable, isFalse);
        }
      }
    });

    test('getQueueHistory parses paginated history entries', () async {
      final client = _createClient(_MockAdapter((options, body) async {
        expect(options.path, '/queues/me/history');
        expect(options.queryParameters['page'], 2);
        return _json(200, {
          'data': {
            'items': [
              _entryJson(id: 'h-1', status: 'COMPLETED'),
            ],
            'pagination': {
              'page': 2,
              'limit': 20,
              'total': 21,
              'totalPages': 2,
              'hasNext': false,
            },
          },
        });
      }));
      final repo = ApiQueueRepository(dio: client.dio);

      final history = await repo.getQueueHistory(page: 2, limit: 20);
      expect(history.items.single.id, 'h-1');
      expect(history.items.single.status, QueueEntryStatus.completed);
      expect(history.pagination.page, 2);
      expect(history.pagination.hasNext, isFalse);
    });

    test('cancelQueueEntry handles cancellation with nullable token & TokenData keys',
        () async {
      final client = _createClient(_MockAdapter((options, body) async {
        expect(options.path, '/queue/entries/e-1/cancel');
        expect(body?['reason'], 'Running late');
        return _json(200, {
          'data': {
            'entry': {
              'id': 'e-1',
              'branchId': 'br-1',
              'status': 'CANCELLED',
              'cancelledAt': '2026-12-08T09:10:00.000Z',
              'capacityReserved': false,
              'capacityReleasedAt': '2026-12-08T09:10:00.000Z',
              'reason': 'Running late',
            },
            'token': {
              'id': 'tok-1',
              'number': 24,
              'prefix': 'A',
              'display': 'A-024',
              'status': 'cancelled',
            },
          },
        });
      }));
      final repo = ApiQueueRepository(dio: client.dio);

      final cancelled = await repo.cancelQueueEntry(
        entryId: 'e-1',
        reason: 'Running late',
      );
      expect(cancelled.entry.status, QueueEntryStatus.cancelled);
      expect(cancelled.entry.reason, 'Running late');
      expect(cancelled.token?.tokenDisplay, 'A-024');
      expect(cancelled.token?.tokenNumber, 24);
    });

    test('maps queue backend conflict codes to clear customer messages',
        () async {
      final codes = [
        'NO_ACTIVE_SESSION',
        'QUEUE_STOPPING_INCOMING',
        'TASK_REQUIRES_ONE_SERVICE',
        'QUEUE_LANE_PAUSED',
        'DUPLICATE_ACTIVE_ENTRY',
        'INVALID_STATE_TRANSITION',
      ];
      var i = 0;
      final client = _createClient(_MockAdapter((options, body) async {
        final code = codes[i++];
        return _json(409, {'status': code});
      }));
      final repo = ApiQueueRepository(dio: client.dio);

      for (final code in codes) {
        await expectLater(
          () => repo.submitQueueEntry(
            branchId: 'br-1',
            branchServiceIds: const ['bs-1'],
            idempotencyKey: 'k-$code',
          ),
          throwsA(
            isA<ApiException>()
                .having((e) => e.code, 'code', code)
                .having(
                  (e) => e.message,
                  'message',
                  isNot('Request failed. Please try again.'),
                ),
          ),
        );
      }
    });
  });
}
