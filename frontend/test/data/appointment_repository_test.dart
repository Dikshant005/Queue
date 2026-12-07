import 'dart:convert';
import 'dart:typed_data';
import 'package:dio/dio.dart';
import 'package:flowguard/core/network/api_exception.dart';
import 'package:flowguard/core/network/dio_client.dart';
import 'package:flowguard/core/storage/token_storage.dart';
import 'package:flowguard/core/utils/branch_time.dart';
import 'package:flowguard/data/models/appointment_models.dart';
import 'package:flowguard/data/repositories/appointment_repository.dart';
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
      Headers.contentTypeHeader: ['application/json'],
    },
  );
}

DioClient _createClient(_MockAdapter adapter) {
  return DioClient(
    baseUrl: 'http://localhost:3000/api/v1',
    tokenStorage: _InMemoryTokenStorage(
      const AuthTokens(accessToken: 'acc', refreshToken: 'ref'),
    ),
    onSessionExpired: () {},
    httpClientAdapter: adapter,
  );
}

Map<String, dynamic> _appointmentJson({
  required String id,
  required String status,
  String bookingNumber = 'APT-20261208-ABC123',
  String timezone = 'America/New_York',
  bool checkedIn = false,
  String? cancellationReason,
}) =>
    {
      'id': id,
      'bookingNumber': bookingNumber,
      'status': status,
      'scheduledStart': '2026-07-15T14:00:00.000Z', // 10:00 AM EDT (-04:00)
      'scheduledEnd': '2026-07-15T14:45:00.000Z',
      'totalPrice': 850,
      'totalDurationMinutes': 45,
      'cancellationReason': cancellationReason,
      'cancellationNotes': status == 'cancelled' ? 'User note' : null,
      'cancelledAt': status == 'cancelled' ? '2026-07-14T18:00:00.000Z' : null,
      'createdAt': '2026-07-14T10:00:00.000Z',
      'updatedAt': '2026-07-14T10:00:00.000Z',
      'branch': {
        'id': 'br-ny',
        'name': 'Midtown Branch',
        'address': '5th Ave',
        'city': 'New York',
        'phone': '2125550100',
        'timezone': timezone,
        'business': {
          'id': 'biz-1',
          'name': 'City Health',
          'logo': null,
        },
      },
      'services': [
        {
          'id': 'as-1',
          'branchServiceId': 'bs-1',
          'serviceId': 'svc-1',
          'name': 'Consult',
          'price': 500,
          'durationMinutes': 30,
          'serviceOrder': 0,
          'scheduledStart': '2026-07-15T14:00:00.000Z',
          'scheduledEnd': '2026-07-15T14:30:00.000Z',
          if (checkedIn) 'checkedIn': true,
          if (checkedIn)
            'checkIn': {
              'queueEntryId': 'qe-1',
              'status': 'WAITING',
              'checkedInAt': '2026-07-15T13:55:00.000Z',
              'token': {'tokenDisplay': 'A-004', 'status': 'waiting'},
            },
        },
        {
          'id': 'as-2',
          'branchServiceId': 'bs-2',
          'serviceId': 'svc-2',
          'name': 'Lab Test',
          'price': 350,
          'durationMinutes': 15,
          'serviceOrder': 1,
          'scheduledStart': '2026-07-15T14:30:00.000Z',
          'scheduledEnd': '2026-07-15T14:45:00.000Z',
          if (checkedIn) 'checkedIn': false,
          if (checkedIn) 'checkIn': null,
        },
      ],
    };

void main() {
  group('BranchTimeHelper', () {
    test('formats UTC instants accurately for arbitrary IANA timezones & DST boundaries', () {
      final summerUtc = DateTime.utc(2026, 7, 15, 1, 30); // July 15 01:30Z
      // In America/New_York (EDT -04:00): still July 14, 9:30 PM!
      expect(
        BranchTimeHelper.toCalendarDate(summerUtc, 'America/New_York'),
        '2026-07-14',
      );
      expect(
        BranchTimeHelper.formatTime12h(summerUtc, 'America/New_York'),
        '9:30 PM',
      );
      expect(
        BranchTimeHelper.formatIsoWithOffset(summerUtc, 'America/New_York'),
        '2026-07-14T21:30:00-04:00',
      );

      // In Asia/Kolkata (IST +05:30): July 15, 7:00 AM!
      expect(
        BranchTimeHelper.toCalendarDate(summerUtc, 'Asia/Kolkata'),
        '2026-07-15',
      );
      expect(
        BranchTimeHelper.formatTime12h(summerUtc, 'Asia/Kolkata'),
        '7:00 AM',
      );
      expect(
        BranchTimeHelper.formatIsoWithOffset(summerUtc, 'Asia/Kolkata'),
        '2026-07-15T07:00:00+05:30',
      );

      // In America/New_York winter (EST -05:00)
      final winterUtc = DateTime.utc(2026, 12, 8, 15, 0);
      expect(
        BranchTimeHelper.formatIsoWithOffset(winterUtc, 'America/New_York'),
        '2026-12-08T10:00:00-05:00',
      );
    });
  });

  group('AppointmentRepository', () {
    test('getAvailableSlots passes multiple ordered branchServiceIds & parses slots',
        () async {
      late RequestOptions captured;
      final client = _createClient(_MockAdapter((options, body) async {
        captured = options;
        return _json(200, {
          'data': {
            'branch': {
              'id': 'br-ny',
              'name': 'Midtown Branch',
              'timezone': 'America/New_York',
              'slotIntervalMinutes': 15,
              'bufferMinutes': 5,
              'bookingCutoffMinutes': 60,
              'maxAdvanceBookingDays': 21,
            },
            'date': '2026-12-08',
            'totalDurationMinutes': 45,
            'totalPrice': 850,
            'slots': [
              {
                'scheduledStart': '2026-12-08T15:00:00.000Z',
                'scheduledEnd': '2026-12-08T15:45:00.000Z',
                'totalDurationMinutes': 45,
                'totalPrice': 850,
                'services': [
                  {
                    'branchServiceId': 'bs-2',
                    'name': 'Lab Test',
                    'price': 350,
                    'durationMinutes': 15,
                    'serviceOrder': 0,
                    'scheduledStart': '2026-12-08T15:00:00.000Z',
                    'scheduledEnd': '2026-12-08T15:15:00.000Z',
                  },
                ],
              },
            ],
          },
        });
      }));
      final repo = ApiAppointmentRepository(dio: client.dio);

      final result = await repo.getAvailableSlots(
        branchId: 'br-ny',
        date: '2026-12-08',
        branchServiceIds: const ['bs-2', 'bs-1'],
      );

      expect(captured.path, '/branches/br-ny/appointment-slots');
      expect(captured.queryParameters['date'], '2026-12-08');
      expect(captured.queryParameters['branchServiceIds'], 'bs-2,bs-1');
      expect(result.branch.timezone, 'America/New_York');
      expect(result.branch.maxAdvanceBookingDays, 21);
      expect(result.slots.single.scheduledStart.isUtc, isTrue);
      expect(result.slots.single.services.single.branchServiceId, 'bs-2');
    });

    test('bookAppointment preserves service order, offset timestamp & handles 201 vs 200',
        () async {
      Map<String, dynamic>? bodySent;
      var call = 0;
      final client = _createClient(_MockAdapter((options, body) async {
        call++;
        bodySent = body;
        return _json(call == 1 ? 201 : 200, {
          'data': _appointmentJson(id: 'apt-1', status: 'confirmed'),
        });
      }));
      final repo = ApiAppointmentRepository(dio: client.dio);

      final created = await repo.bookAppointment(
        branchId: 'br-ny',
        branchServiceIds: const ['bs-2', 'bs-1'],
        scheduledStartIso: '2026-12-08T10:00:00-05:00',
        idempotencyKey: 'idem-1',
      );
      expect(bodySent?['branchServiceIds'], ['bs-2', 'bs-1']);
      expect(bodySent?['scheduledStart'], '2026-12-08T10:00:00-05:00');
      expect(bodySent?['idempotencyKey'], 'idem-1');
      expect(created.wasReplayed, isFalse);
      expect(created.appointment.bookingNumber, 'APT-20261208-ABC123');

      final replayed = await repo.bookAppointment(
        branchId: 'br-ny',
        branchServiceIds: const ['bs-2', 'bs-1'],
        scheduledStartIso: '2026-12-08T10:00:00-05:00',
        idempotencyKey: 'idem-1',
      );
      expect(replayed.wasReplayed, isTrue);
    });

    test('getUpcomingAppointment handles object-or-null response', () async {
      var returnNull = true;
      final client = _createClient(_MockAdapter((options, body) async {
        expect(options.path, '/appointments/me/upcoming');
        if (returnNull) {
          return _json(200, {'data': null});
        }
        return _json(200, {
          'data': {
            'id': 'apt-9',
            'bookingNumber': 'APT-UPCOMING-9',
            'status': 'confirmed',
            'scheduledStart': '2026-12-09T10:00:00.000Z',
            'scheduledEnd': '2026-12-09T10:30:00.000Z',
            'totalPrice': 400,
            'totalDurationMinutes': 30,
            'branch': {
              'id': 'br-1',
              'name': 'Main Branch',
              'address': '1 Rd',
              'city': 'Dehradun',
              'business': {'id': 'biz-1', 'name': 'Clinic', 'logo': null},
            },
            'services': [],
          },
        });
      }));
      final repo = ApiAppointmentRepository(dio: client.dio);

      expect(await repo.getUpcomingAppointment(), isNull);
      returnNull = false;
      final upcoming = await repo.getUpcomingAppointment();
      expect(upcoming?.id, 'apt-9');
      expect(upcoming?.bookingNumber, 'APT-UPCOMING-9');
      expect(upcoming?.branchId, 'br-1');
    });

    test('parses appointment list, history pagination, detail check-in, cancel & reschedule',
        () async {
      final client = _createClient(_MockAdapter((options, body) async {
        if (options.path == '/appointments/me') {
          return _json(200, {
            'data': {
              'items': [_appointmentJson(id: 'apt-list-1', status: 'confirmed')],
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
        if (options.path == '/appointments/me/history') {
          return _json(200, {
            'data': {
              'items': [_appointmentJson(id: 'apt-hist-1', status: 'no_show')],
              'pagination': {
                'page': 2,
                'limit': 20,
                'total': 21,
                'totalPages': 2,
                'hasNext': false,
              },
            },
          });
        }
        if (options.path == '/appointments/apt-det') {
          return _json(200, {
            'data': _appointmentJson(
              id: 'apt-det',
              status: 'completed',
              checkedIn: true,
            ),
          });
        }
        if (options.path == '/appointments/apt-det/cancel') {
          return _json(200, {
            'data': _appointmentJson(
              id: 'apt-det',
              status: 'cancelled',
              cancellationReason: body?['reason']?.toString(),
            ),
          });
        }
        return _json(200, {
          'data': _appointmentJson(id: 'apt-det', status: 'confirmed'),
        });
      }));
      final repo = ApiAppointmentRepository(dio: client.dio);

      final list = await repo.getMyAppointments();
      expect(list.items.single.id, 'apt-list-1');

      final history = await repo.getMyAppointmentHistory(page: 2);
      expect(history.items.single.status, AppointmentStatus.noShow);
      expect(history.pagination.page, 2);

      final detail = await repo.getAppointmentDetail('apt-det');
      expect(detail.status, AppointmentStatus.completed);
      expect(detail.hasAnyCheckIn, isTrue);
      expect(detail.isEligibleForCustomerMutation, isFalse);
      expect(detail.services.first.checkIn?.token?.tokenDisplay, 'A-004');

      final cancelled = await repo.cancelAppointment(
        appointmentId: 'apt-det',
        reason: 'Change of plans',
      );
      expect(cancelled.status, AppointmentStatus.cancelled);
      expect(cancelled.cancellationReason, 'Change of plans');

      final rescheduled = await repo.rescheduleAppointment(
        appointmentId: 'apt-det',
        scheduledStartIso: '2026-07-16T10:00:00-04:00',
      );
      expect(rescheduled.status, AppointmentStatus.confirmed);
    });

    test('maps appointment conflict error codes accurately', () async {
      final codes = [
        'APPOINTMENTS_NOT_ENABLED',
        'OUTSIDE_BOOKING_WINDOW',
        'BOOKING_CUTOFF_PASSED',
        'SLOT_UNAVAILABLE',
        'APPOINTMENT_ALREADY_CHECKED_IN',
        'CANCELLATION_CUTOFF_PASSED',
        'RESCHEDULING_CUTOFF_PASSED',
      ];
      var i = 0;
      final client = _createClient(_MockAdapter((options, body) async {
        return _json(409, {'status': codes[i++]});
      }));
      final repo = ApiAppointmentRepository(dio: client.dio);

      for (final code in codes) {
        await expectLater(
          () => repo.bookAppointment(
            branchId: 'br-1',
            branchServiceIds: const ['bs-1'],
            scheduledStartIso: '2026-12-08T10:00:00+05:30',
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
