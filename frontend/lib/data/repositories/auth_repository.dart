import 'package:dio/dio.dart';
import '../../core/network/api_exception.dart';
import '../../core/network/auth_interceptor.dart';
import '../../core/storage/token_storage.dart';
import '../models/auth_models.dart';

/// Contract for customer authentication and session operations.
abstract class AuthRepository {
  Future<OtpSendResponse> sendSignupOtp({
    required String fullName,
    required String phone,
  });

  Future<OtpSendResponse> sendLoginOtp({
    required String phone,
  });

  Future<VerifyOtpResponse> verifyOtp({
    required String phone,
    required String otp,
  });

  Future<AuthTokens> refreshSession(String refreshToken);

  Future<AuthUser> getMe();

  Future<AuthUser?> restoreSession();

  Future<void> logout();
}

/// Dio-backed implementation of [AuthRepository].
class ApiAuthRepository implements AuthRepository {
  final Dio _dio;
  final Dio _refreshDio;
  final TokenStorage _tokenStorage;

  ApiAuthRepository({
    required this._dio,
    required this._refreshDio,
    required this._tokenStorage,
  });

  @override
  Future<OtpSendResponse> sendSignupOtp({
    required String fullName,
    required String phone,
  }) async {
    try {
      final response = await _dio.post<Map<String, dynamic>>(
        '/auth/signup/otp/send',
        data: SendSignupOtpRequest(fullName: fullName, phone: phone).toJson(),
      );
      return OtpSendResponse.fromJson(response.data ?? const {});
    } on DioException catch (error) {
      throw ApiException.fromDioException(error);
    }
  }

  @override
  Future<OtpSendResponse> sendLoginOtp({
    required String phone,
  }) async {
    try {
      final response = await _dio.post<Map<String, dynamic>>(
        '/auth/login/otp/send',
        data: SendLoginOtpRequest(phone: phone).toJson(),
      );
      return OtpSendResponse.fromJson(response.data ?? const {});
    } on DioException catch (error) {
      throw ApiException.fromDioException(error);
    }
  }

  @override
  Future<VerifyOtpResponse> verifyOtp({
    required String phone,
    required String otp,
  }) async {
    try {
      final response = await _dio.post<Map<String, dynamic>>(
        '/auth/otp/verify',
        data: VerifyOtpRequest(phone: phone, otp: otp).toJson(),
      );
      final parsed = VerifyOtpResponse.fromJson(response.data ?? const {});
      final tokens = parsed.toTokens();
      if (!tokens.hasValidPair) {
        throw const ApiException(
          code: 'INVALID_AUTH_RESPONSE',
          message: 'Authentication response was incomplete. Please try again.',
        );
      }
      await _tokenStorage.saveTokens(tokens);
      return parsed;
    } on DioException catch (error) {
      throw ApiException.fromDioException(error);
    }
  }

  bool _shouldPreserveTokensOnRefreshError(ApiException error) {
    return error.isUncertainOutcome ||
        error.statusCode == 429 ||
        (error.statusCode == 409 && error.code == 'SESSION_ROTATION_CONFLICT');
  }

  @override
  Future<AuthTokens> refreshSession(String refreshToken) async {
    try {
      final response = await _refreshDio.post<Map<String, dynamic>>(
        '/auth/refresh',
        data: {'refreshToken': refreshToken},
        options: Options(
          extra: const {
            AuthInterceptor.skipAuthKey: true,
            AuthInterceptor.skipAuthRefreshKey: true,
          },
        ),
      );
      final data = response.data ?? const {};
      final accessToken = data['accessToken']?.toString() ?? '';
      final nextRefreshToken = data['refreshToken']?.toString() ?? '';
      final tokens = AuthTokens(
        accessToken: accessToken,
        refreshToken: nextRefreshToken,
      );
      if (!tokens.hasValidPair) {
        await _tokenStorage.clearTokens();
        throw const ApiException(
          statusCode: 401,
          code: 'SESSION_EXPIRED',
          message: 'Your session has expired. Please log in again.',
        );
      }
      await _tokenStorage.saveTokens(tokens);
      return tokens;
    } on DioException catch (error) {
      final apiError = ApiException.fromDioException(error);
      if (!_shouldPreserveTokensOnRefreshError(apiError)) {
        await _tokenStorage.clearTokens();
      }
      throw apiError;
    }
  }

  @override
  Future<AuthUser> getMe() async {
    try {
      final response = await _dio.get<Map<String, dynamic>>('/auth/me');
      return AuthUser.fromJson(response.data ?? const {});
    } on DioException catch (error) {
      throw ApiException.fromDioException(error);
    }
  }

  @override
  Future<AuthUser?> restoreSession() async {
    final storedAccess = await _tokenStorage.readAccessToken();
    final storedRefresh = await _tokenStorage.readRefreshToken();

    if ((storedAccess == null || storedAccess.isEmpty) &&
        (storedRefresh == null || storedRefresh.isEmpty)) {
      return null;
    }

    try {
      // If only a refresh token is stored, refresh explicitly before calling /auth/me.
      if (storedAccess == null || storedAccess.isEmpty) {
        await refreshSession(storedRefresh!);
      }
      return await getMe();
    } on ApiException catch (error) {
      if (!_shouldPreserveTokensOnRefreshError(error)) {
        await _tokenStorage.clearTokens();
      }
      return null;
    }
  }

  @override
  Future<void> logout() async {
    final refreshToken = await _tokenStorage.readRefreshToken();
    try {
      if (refreshToken != null && refreshToken.isNotEmpty) {
        await _dio.post<Map<String, dynamic>>(
          '/auth/logout',
          data: {'refreshToken': refreshToken},
          options: Options(
            extra: const {
              AuthInterceptor.skipAuthKey: true,
              AuthInterceptor.skipAuthRefreshKey: true,
            },
          ),
        );
      }
    } on DioException {
      // Remote revocation failures must still clear local session credentials.
    } finally {
      await _tokenStorage.clearTokens();
    }
  }
}
