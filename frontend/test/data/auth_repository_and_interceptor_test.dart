import 'dart:async';
import 'dart:convert';
import 'dart:typed_data';
import 'package:dio/dio.dart';
import 'package:flowguard/core/network/api_exception.dart';
import 'package:flowguard/core/network/dio_client.dart';
import 'package:flowguard/core/storage/token_storage.dart';
import 'package:flowguard/data/repositories/auth_repository.dart';
import 'package:flutter_test/flutter_test.dart';

class _InMemoryTokenStorage implements TokenStorage {
  AuthTokens? _tokens;

  _InMemoryTokenStorage([this._tokens]);

  @override
  Future<void> clearTokens() async {
    _tokens = null;
  }

  @override
  Future<String?> readAccessToken() async => _tokens?.accessToken;

  @override
  Future<String?> readRefreshToken() async => _tokens?.refreshToken;

  @override
  Future<AuthTokens?> readTokens() async => _tokens;

  @override
  Future<void> saveTokens(AuthTokens tokens) async {
    _tokens = tokens;
  }
}

typedef _RequestHandler = Future<ResponseBody> Function(
  RequestOptions options,
  Map<String, dynamic>? jsonBody,
);

class _MockHttpAdapter implements HttpClientAdapter {
  final _RequestHandler handler;
  final List<RequestOptions> recordedRequests = [];

  _MockHttpAdapter(this.handler);

  @override
  void close({bool force = false}) {}

  @override
  Future<ResponseBody> fetch(
    RequestOptions options,
    Stream<Uint8List>? requestStream,
    Future<void>? cancelFuture,
  ) async {
    recordedRequests.add(options);
    Map<String, dynamic>? body;
    if (requestStream != null) {
      final bytes = await requestStream.expand((chunk) => chunk).toList();
      if (bytes.isNotEmpty) {
        final decoded = jsonDecode(utf8.decode(bytes));
        if (decoded is Map<String, dynamic>) {
          body = decoded;
        }
      }
    }
    return handler(options, body);
  }
}

ResponseBody _jsonResponse(int statusCode, Map<String, dynamic> body) {
  return ResponseBody.fromString(
    jsonEncode(body),
    statusCode,
    headers: {
      Headers.contentTypeHeader: ['application/json'],
    },
  );
}

void main() {
  group('ApiAuthRepository & AuthInterceptor', () {
    test('sendSignupOtp sends trimmed fullName and normalized phone', () async {
      late Map<String, dynamic> capturedBody;
      final adapter = _MockHttpAdapter((options, body) async {
        expect(options.path, '/auth/signup/otp/send');
        expect(options.method, 'POST');
        expect(options.headers['Authorization'], isNull);
        capturedBody = body!;
        return _jsonResponse(201, {
          'requestId': 'req-signup-1',
          'expiresAt': '2026-12-07T14:30:00.000Z',
        });
      });

      final storage = _InMemoryTokenStorage();
      final client = DioClient(
        tokenStorage: storage,
        baseUrl: 'http://localhost:3000/api/v1',
        httpClientAdapter: adapter,
      );
      final repo = ApiAuthRepository(
        dio: client.dio,
        refreshDio: client.refreshDio,
        tokenStorage: storage,
      );

      final res = await repo.sendSignupOtp(
        fullName: '  Aarav Sharma  ',
        phone: '9876543210',
      );

      expect(capturedBody, {
        'fullName': 'Aarav Sharma',
        'phone': '9876543210',
      });
      expect(res.requestId, 'req-signup-1');
    });

    test('sendLoginOtp sends phone and surfaces CUSTOMER_NOT_FOUND', () async {
      final adapter = _MockHttpAdapter((options, body) async {
        expect(options.path, '/auth/login/otp/send');
        expect(body, {'phone': '9876543210'});
        return _jsonResponse(404, {'status': 'CUSTOMER_NOT_FOUND'});
      });

      final storage = _InMemoryTokenStorage();
      final client = DioClient(
        tokenStorage: storage,
        baseUrl: 'http://localhost:3000/api/v1',
        httpClientAdapter: adapter,
      );
      final repo = ApiAuthRepository(
        dio: client.dio,
        refreshDio: client.refreshDio,
        tokenStorage: storage,
      );

      await expectLater(
        () => repo.sendLoginOtp(phone: '9876543210'),
        throwsA(
          isA<ApiException>()
              .having((e) => e.code, 'code', 'CUSTOMER_NOT_FOUND')
              .having((e) => e.statusCode, 'statusCode', 404),
        ),
      );
    });

    test('verifyOtp persists tokens on 200 and throws ApiException on failure',
        () async {
      final storage = _InMemoryTokenStorage();
      var shouldFail = false;

      final adapter = _MockHttpAdapter((options, body) async {
        expect(options.path, '/auth/otp/verify');
        expect(body?['phone'], '9876543210');
        if (shouldFail) {
          return _jsonResponse(400, {'status': 'INVALID_OTP'});
        }
        return _jsonResponse(200, {
          'status': 'authenticated',
          'accessToken': 'access-1',
          'refreshToken': 'refresh-1',
          'user': {
            'id': 'user-uuid-1',
            'fullName': 'Aarav Sharma',
            'phone': '9876543210',
          },
        });
      });

      final client = DioClient(
        tokenStorage: storage,
        baseUrl: 'http://localhost:3000/api/v1',
        httpClientAdapter: adapter,
      );
      final repo = ApiAuthRepository(
        dio: client.dio,
        refreshDio: client.refreshDio,
        tokenStorage: storage,
      );

      final verified = await repo.verifyOtp(
        phone: '9876543210',
        otp: '123456',
      );
      expect(verified.user.fullName, 'Aarav Sharma');
      expect(
        await storage.readTokens(),
        const AuthTokens(accessToken: 'access-1', refreshToken: 'refresh-1'),
      );

      shouldFail = true;
      await expectLater(
        () => repo.verifyOtp(phone: '9876543210', otp: '000000'),
        throwsA(
          isA<ApiException>().having((e) => e.code, 'code', 'INVALID_OTP'),
        ),
      );
    });

    test('refreshes token on 401 and retries original request once', () async {
      final storage = _InMemoryTokenStorage(
        const AuthTokens(accessToken: 'expired-acc', refreshToken: 'ref-1'),
      );
      var meAttempts = 0;
      var refreshCalls = 0;

      final adapter = _MockHttpAdapter((options, body) async {
        if (options.path == '/auth/me') {
          meAttempts++;
          final authHeader = options.headers['Authorization'];
          if (authHeader == 'Bearer expired-acc') {
            return _jsonResponse(401, {'status': 'UNAUTHORIZED'});
          }
          if (authHeader == 'Bearer fresh-acc') {
            return _jsonResponse(200, {
              'id': 'user-1',
              'fullName': 'Aarav',
              'phone': '9876543210',
            });
          }
        }
        if (options.path == '/auth/refresh') {
          refreshCalls++;
          expect(body, {'refreshToken': 'ref-1'});
          return _jsonResponse(200, {
            'accessToken': 'fresh-acc',
            'refreshToken': 'ref-2',
          });
        }
        return _jsonResponse(500, {'status': 'UNEXPECTED'});
      });

      final client = DioClient(
        tokenStorage: storage,
        baseUrl: 'http://localhost:3000/api/v1',
        httpClientAdapter: adapter,
      );
      final repo = ApiAuthRepository(
        dio: client.dio,
        refreshDio: client.refreshDio,
        tokenStorage: storage,
      );

      final user = await repo.getMe();
      expect(user.id, 'user-1');
      expect(meAttempts, 2);
      expect(refreshCalls, 1);
      expect(
        await storage.readTokens(),
        const AuthTokens(accessToken: 'fresh-acc', refreshToken: 'ref-2'),
      );
    });

    test('multiple simultaneous 401 responses share a single refresh request',
        () async {
      final storage = _InMemoryTokenStorage(
        const AuthTokens(accessToken: 'stale-acc', refreshToken: 'ref-1'),
      );
      var refreshCalls = 0;
      var protectedCalls = 0;

      final adapter = _MockHttpAdapter((options, body) async {
        if (options.path == '/auth/refresh') {
          refreshCalls++;
          await Future<void>.delayed(const Duration(milliseconds: 25));
          return _jsonResponse(200, {
            'accessToken': 'rotated-acc',
            'refreshToken': 'ref-2',
          });
        }
        if (options.path.startsWith('/protected/')) {
          protectedCalls++;
          if (options.headers['Authorization'] == 'Bearer stale-acc') {
            return _jsonResponse(401, {'status': 'UNAUTHORIZED'});
          }
          if (options.headers['Authorization'] == 'Bearer rotated-acc') {
            return _jsonResponse(200, {'ok': true, 'path': options.path});
          }
        }
        return _jsonResponse(500, {'status': 'UNEXPECTED'});
      });

      final client = DioClient(
        tokenStorage: storage,
        baseUrl: 'http://localhost:3000/api/v1',
        httpClientAdapter: adapter,
      );

      final responses = await Future.wait([
        client.dio.get<Map<String, dynamic>>('/protected/a'),
        client.dio.get<Map<String, dynamic>>('/protected/b'),
        client.dio.get<Map<String, dynamic>>('/protected/c'),
      ]);

      expect(refreshCalls, 1);
      expect(protectedCalls, 6);
      expect(responses.every((r) => r.data?['ok'] == true), isTrue);
      expect(
        await storage.readTokens(),
        const AuthTokens(accessToken: 'rotated-acc', refreshToken: 'ref-2'),
      );
    });

    test('failed refresh clears tokens and triggers onSessionExpired', () async {
      final storage = _InMemoryTokenStorage(
        const AuthTokens(accessToken: 'stale-acc', refreshToken: 'revoked-ref'),
      );
      var expiredCalled = 0;
      var refreshCalls = 0;

      final adapter = _MockHttpAdapter((options, body) async {
        if (options.path == '/auth/refresh') {
          refreshCalls++;
          return _jsonResponse(401, {'status': 'SESSION_REVOKED'});
        }
        if (options.path == '/auth/me') {
          return _jsonResponse(401, {'status': 'UNAUTHORIZED'});
        }
        return _jsonResponse(500, {'status': 'UNEXPECTED'});
      });

      final client = DioClient(
        tokenStorage: storage,
        baseUrl: 'http://localhost:3000/api/v1',
        httpClientAdapter: adapter,
        onSessionExpired: () {
          expiredCalled++;
        },
      );
      final repo = ApiAuthRepository(
        dio: client.dio,
        refreshDio: client.refreshDio,
        tokenStorage: storage,
      );

      await expectLater(
        repo.getMe,
        throwsA(isA<ApiException>().having((e) => e.statusCode, 'statusCode', 401)),
      );
      expect(refreshCalls, 1);
      expect(expiredCalled, 1);
      expect(await storage.readTokens(), isNull);
    });

    test('non-401 validation errors do not trigger token refresh', () async {
      final storage = _InMemoryTokenStorage(
        const AuthTokens(accessToken: 'valid-acc', refreshToken: 'ref-1'),
      );
      var refreshCalls = 0;

      final adapter = _MockHttpAdapter((options, body) async {
        if (options.path == '/auth/refresh') {
          refreshCalls++;
        }
        return _jsonResponse(400, {
          'errors': [
            {
              'path': ['phone'],
              'message': 'Invalid phone number format',
            }
          ],
        });
      });

      final client = DioClient(
        tokenStorage: storage,
        baseUrl: 'http://localhost:3000/api/v1',
        httpClientAdapter: adapter,
      );
      final repo = ApiAuthRepository(
        dio: client.dio,
        refreshDio: client.refreshDio,
        tokenStorage: storage,
      );

      await expectLater(
        () => repo.sendLoginOtp(phone: 'bad'),
        throwsA(
          isA<ApiException>()
              .having((e) => e.isValidationError, 'isValidationError', isTrue)
              .having(
                (e) => e.message,
                'message',
                'Invalid phone number format',
              ),
        ),
      );
      expect(refreshCalls, 0);
    });

    test('logout revokes remote session and clears local tokens even on failure',
        () async {
      final storage = _InMemoryTokenStorage(
        const AuthTokens(accessToken: 'acc-1', refreshToken: 'ref-1'),
      );
      var failRemoteLogout = false;
      late Map<String, dynamic> logoutBody;

      final adapter = _MockHttpAdapter((options, body) async {
        expect(options.path, '/auth/logout');
        logoutBody = body!;
        if (failRemoteLogout) {
          return _jsonResponse(500, {'status': 'INTERNAL_SERVER_ERROR'});
        }
        return _jsonResponse(200, {'status': 'SESSION_REVOKED'});
      });

      final client = DioClient(
        tokenStorage: storage,
        baseUrl: 'http://localhost:3000/api/v1',
        httpClientAdapter: adapter,
      );
      final repo = ApiAuthRepository(
        dio: client.dio,
        refreshDio: client.refreshDio,
        tokenStorage: storage,
      );

      await repo.logout();
      expect(logoutBody, {'refreshToken': 'ref-1'});
      expect(await storage.readTokens(), isNull);

      await storage.saveTokens(
        const AuthTokens(accessToken: 'acc-2', refreshToken: 'ref-2'),
      );
      failRemoteLogout = true;
      await repo.logout();
      expect(await storage.readTokens(), isNull);
    });

    test('restoreSession handles missing tokens, refresh, and /auth/me check',
        () async {
      final storage = _InMemoryTokenStorage();
      var refreshCalls = 0;

      final adapter = _MockHttpAdapter((options, body) async {
        if (options.path == '/auth/refresh') {
          refreshCalls++;
          return _jsonResponse(200, {
            'accessToken': 'new-acc',
            'refreshToken': 'new-ref',
          });
        }
        if (options.path == '/auth/me') {
          if (options.headers['Authorization'] == 'Bearer old-acc') {
            return _jsonResponse(401, {'status': 'UNAUTHORIZED'});
          }
          if (options.headers['Authorization'] == 'Bearer new-acc') {
            return _jsonResponse(200, {
              'id': 'user-99',
              'fullName': 'Restored User',
              'phone': '9876543210',
              'createdAt': '2026-10-01T10:00:00.000Z',
            });
          }
        }
        return _jsonResponse(500, {'status': 'UNEXPECTED'});
      });

      final client = DioClient(
        tokenStorage: storage,
        baseUrl: 'http://localhost:3000/api/v1',
        httpClientAdapter: adapter,
      );
      final repo = ApiAuthRepository(
        dio: client.dio,
        refreshDio: client.refreshDio,
        tokenStorage: storage,
      );

      expect(await repo.restoreSession(), isNull);
      expect(refreshCalls, 0);

      await storage.saveTokens(
        const AuthTokens(accessToken: 'old-acc', refreshToken: 'old-ref'),
      );
      final restored = await repo.restoreSession();
      expect(restored?.fullName, 'Restored User');
      expect(refreshCalls, 1);
      expect(
        await storage.readTokens(),
        const AuthTokens(accessToken: 'new-acc', refreshToken: 'new-ref'),
      );
    });
  });
}
