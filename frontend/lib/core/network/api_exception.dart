import 'package:dio/dio.dart';

/// Represents a single validation issue returned by the backend Zod schema.
class ApiFieldError {
  final List<String> path;
  final String message;

  const ApiFieldError({
    required this.path,
    required this.message,
  });

  factory ApiFieldError.fromJson(Map<String, dynamic> json) {
    final rawPath = json['path'];
    final parsedPath = rawPath is List
        ? rawPath.map((item) => item.toString()).toList()
        : const <String>[];
    final rawMessage = json['message']?.toString().trim();
    return ApiFieldError(
      path: parsedPath,
      message: (rawMessage == null || rawMessage.isEmpty)
          ? 'Invalid input.'
          : rawMessage,
    );
  }
}

/// Normalized API exception extracted from Dio/backend HTTP responses.
class ApiException implements Exception {
  final int? statusCode;
  final String code;
  final String message;
  final List<ApiFieldError> fieldErrors;

  const ApiException({
    required this.code,
    required this.message,
    this.statusCode,
    this.fieldErrors = const [],
  });

  bool get isUnauthorized => statusCode == 401;
  bool get isValidationError => statusCode == 400;
  bool get isNetworkError => code == 'NETWORK_ERROR' || code == 'TIMEOUT';

  /// Converts any [DioException] into a safe, user-facing [ApiException].
  factory ApiException.fromDioException(DioException error) {
    switch (error.type) {
      case DioExceptionType.connectionTimeout:
      case DioExceptionType.sendTimeout:
      case DioExceptionType.receiveTimeout:
      case DioExceptionType.transformTimeout:
        return const ApiException(
          code: 'TIMEOUT',
          message: 'Request timed out. Please check your connection and retry.',
        );
      case DioExceptionType.connectionError:
        return const ApiException(
          code: 'NETWORK_ERROR',
          message:
              'Unable to reach server. Please check your internet connection.',
        );
      case DioExceptionType.cancel:
        return const ApiException(
          code: 'REQUEST_CANCELLED',
          message: 'Request was cancelled.',
        );
      case DioExceptionType.badCertificate:
        return const ApiException(
          code: 'BAD_CERTIFICATE',
          message: 'Secure connection failed.',
        );
      case DioExceptionType.badResponse:
        return ApiException.fromResponse(error.response);
      case DioExceptionType.unknown:
        if (error.error is ApiException) {
          return error.error! as ApiException;
        }
        return const ApiException(
          code: 'NETWORK_ERROR',
          message: 'Network error occurred. Please try again.',
        );
    }
  }

  /// Parses backend `{ status, message, errors }` error payloads.
  factory ApiException.fromResponse(Response<dynamic>? response) {
    final statusCode = response?.statusCode;
    final data = response?.data;

    if (data is Map) {
      final map = Map<String, dynamic>.from(data);
      final rawStatus = map['status']?.toString().trim();
      final rawMessage = map['message']?.toString().trim();
      final parsedErrors = _parseFieldErrors(map['errors']);

      final code = (rawStatus != null && rawStatus.isNotEmpty)
          ? rawStatus
          : (parsedErrors.isNotEmpty
              ? 'VALIDATION_ERROR'
              : _defaultCodeForStatus(statusCode));

      final message = _resolveUserMessage(
        code: code,
        backendMessage: rawMessage,
        fieldErrors: parsedErrors,
        statusCode: statusCode,
      );

      return ApiException(
        statusCode: statusCode,
        code: code,
        message: message,
        fieldErrors: parsedErrors,
      );
    }

    final fallbackCode = _defaultCodeForStatus(statusCode);
    return ApiException(
      statusCode: statusCode,
      code: fallbackCode,
      message: _resolveUserMessage(
        code: fallbackCode,
        backendMessage: null,
        fieldErrors: const [],
        statusCode: statusCode,
      ),
    );
  }

  static List<ApiFieldError> _parseFieldErrors(dynamic rawErrors) {
    if (rawErrors is! List) return const [];
    return rawErrors
        .whereType<Map>()
        .map((item) => ApiFieldError.fromJson(Map<String, dynamic>.from(item)))
        .toList();
  }

  static String _defaultCodeForStatus(int? statusCode) {
    if (statusCode == 400) return 'VALIDATION_ERROR';
    if (statusCode == 401) return 'UNAUTHORIZED';
    if (statusCode == 403) return 'FORBIDDEN';
    if (statusCode == 404) return 'NOT_FOUND';
    if (statusCode == 409) return 'CONFLICT';
    if (statusCode == 429) return 'TOO_MANY_REQUESTS';
    if (statusCode != null && statusCode >= 500) return 'INTERNAL_SERVER_ERROR';
    return 'UNKNOWN_ERROR';
  }

  static String _resolveUserMessage({
    required String code,
    required String? backendMessage,
    required List<ApiFieldError> fieldErrors,
    required int? statusCode,
  }) {
    const codeMessages = <String, String>{
      'PHONE_ALREADY_REGISTERED':
          'An account with this phone number already exists. Please log in.',
      'CUSTOMER_NOT_FOUND':
          'No account found with this phone number. Please sign up first.',
      'SMS_QUOTA_EXHAUSTED':
          'SMS delivery limit reached. Please try again later.',
      'SMS_DELIVERY_FAILED':
          'Could not send OTP right now. Please try again.',
      'OTP_NOT_FOUND':
          'No active OTP request found. Please request a new code.',
      'OTP_ALREADY_USED':
          'This OTP has already been used. Please request a new code.',
      'OTP_EXPIRED': 'This OTP has expired. Please request a new code.',
      'OTP_ATTEMPTS_EXCEEDED':
          'Too many failed attempts. Please request a new OTP.',
      'INVALID_OTP': 'Invalid OTP code. Please check and try again.',
      'SESSION_NOT_FOUND': 'Your session has expired. Please log in again.',
      'SESSION_REVOKED': 'Your session was revoked. Please log in again.',
      'SESSION_EXPIRED': 'Your session has expired. Please log in again.',
      'SESSION_ROTATION_CONFLICT':
          'Session refresh conflict. Please log in again.',
      'UNAUTHORIZED': 'Authentication required. Please log in.',
      'INTERNAL_SERVER_ERROR':
          'Something went wrong on our side. Please try again.',
    };

    if (codeMessages.containsKey(code)) {
      return codeMessages[code]!;
    }
    if (fieldErrors.isNotEmpty) {
      return fieldErrors.first.message;
    }
    if (backendMessage != null && backendMessage.isNotEmpty) {
      return backendMessage;
    }
    if (statusCode == 400) {
      return 'Please check your input and try again.';
    }
    return 'Request failed. Please try again.';
  }

  @override
  String toString() => 'ApiException(statusCode: $statusCode, code: $code)';
}
