import 'dart:async';
import 'package:dio/dio.dart';
import '../storage/token_storage.dart';

typedef SessionExpiredCallback = FutureOr<void> Function();

/// Attaches Bearer access tokens and handles single-flight 401 token refresh.
///
/// Concurrent 401 responses await the exact same refresh future so the backend's
/// atomic refresh-token rotation never receives parallel refresh calls.
class AuthInterceptor extends Interceptor {
  static const String retryAfterRefreshKey = '_retryAfterRefresh';
  static const String skipAuthKey = '_skipAuth';
  static const String skipAuthRefreshKey = '_skipAuthRefresh';
  static const String _sentAccessTokenKey = '_sentAccessToken';

  static const Set<String> _publicAuthSuffixes = {
    '/auth/signup/otp/send',
    '/auth/login/otp/send',
    '/auth/otp/verify',
    '/auth/refresh',
    '/auth/logout',
  };

  final TokenStorage _tokenStorage;
  final Dio _refreshAndRetryDio;
  final SessionExpiredCallback? _onSessionExpired;

  Future<AuthTokens?>? _activeRefreshFuture;

  AuthInterceptor({
    required this._tokenStorage,
    required this._refreshAndRetryDio,
    this._onSessionExpired,
  });

  static bool isPublicAuthPath(String path) {
    final normalized = path.split('?').first.replaceFirst(RegExp(r'/+$'), '');
    return _publicAuthSuffixes.any(normalized.endsWith);
  }

  @override
  Future<void> onRequest(
    RequestOptions options,
    RequestInterceptorHandler handler,
  ) async {
    if (options.extra[skipAuthKey] == true || isPublicAuthPath(options.path)) {
      handler.next(options);
      return;
    }

    final accessToken = await _tokenStorage.readAccessToken();
    if (accessToken != null && accessToken.isNotEmpty) {
      options.headers['Authorization'] = 'Bearer $accessToken';
      options.extra[_sentAccessTokenKey] = accessToken;
    }

    handler.next(options);
  }

  @override
  Future<void> onError(
    DioException err,
    ErrorInterceptorHandler handler,
  ) async {
    if (err.response?.statusCode != 401 ||
        _shouldSkipRefresh(err.requestOptions)) {
      handler.next(err);
      return;
    }

    final failedAccessToken =
        err.requestOptions.extra[_sentAccessTokenKey] as String?;
    if (failedAccessToken == null || failedAccessToken.isEmpty) {
      handler.next(err);
      return;
    }

    final refreshedTokens =
        await _refreshTokensSingleFlight(failedAccessToken);
    if (refreshedTokens == null || !refreshedTokens.hasValidPair) {
      handler.next(err);
      return;
    }

    try {
      final retryOptions = err.requestOptions;
      retryOptions.headers['Authorization'] =
          'Bearer ${refreshedTokens.accessToken}';
      retryOptions.extra[retryAfterRefreshKey] = true;
      retryOptions.extra[_sentAccessTokenKey] = refreshedTokens.accessToken;

      final response = await _refreshAndRetryDio.fetch<dynamic>(retryOptions);
      handler.resolve(response);
    } on DioException catch (retryError) {
      handler.next(retryError);
    } catch (_) {
      handler.next(err);
    }
  }

  bool _shouldSkipRefresh(RequestOptions options) {
    return options.extra[skipAuthKey] == true ||
        options.extra[skipAuthRefreshKey] == true ||
        options.extra[retryAfterRefreshKey] == true ||
        isPublicAuthPath(options.path);
  }

  /// Synchronously coalesces concurrent callers onto one refresh future before
  /// any asynchronous gap occurs.
  Future<AuthTokens?> _refreshTokensSingleFlight(String failedAccessToken) {
    final existingFuture = _activeRefreshFuture;
    if (existingFuture != null) {
      return existingFuture;
    }

    final createdFuture = _executeRefresh(failedAccessToken);
    _activeRefreshFuture = createdFuture;
    return createdFuture;
  }

  Future<AuthTokens?> _executeRefresh(String failedAccessToken) async {
    try {
      final stored = await _tokenStorage.readTokens();
      if (stored == null) {
        await _handleRefreshFailure();
        return null;
      }

      // Another request wave already rotated the token before we read storage.
      if (stored.accessToken != failedAccessToken) {
        return stored;
      }

      final response = await _refreshAndRetryDio.post<Map<String, dynamic>>(
        '/auth/refresh',
        data: {'refreshToken': stored.refreshToken},
        options: Options(
          extra: const {
            skipAuthKey: true,
            skipAuthRefreshKey: true,
          },
        ),
      );

      final body = response.data;
      final accessToken = body?['accessToken']?.toString();
      final refreshToken = body?['refreshToken']?.toString();

      if (accessToken == null ||
          accessToken.isEmpty ||
          refreshToken == null ||
          refreshToken.isEmpty) {
        await _handleRefreshFailure();
        return null;
      }

      final nextTokens = AuthTokens(
        accessToken: accessToken,
        refreshToken: refreshToken,
      );
      await _tokenStorage.saveTokens(nextTokens);
      return nextTokens;
    } catch (_) {
      await _handleRefreshFailure();
      return null;
    } finally {
      _activeRefreshFuture = null;
    }
  }

  Future<void> _handleRefreshFailure() async {
    await _tokenStorage.clearTokens();
    await _onSessionExpired?.call();
  }
}
