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
  bool get isUncertainOutcome =>
      isNetworkError || (statusCode != null && statusCode! >= 500);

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
      'FORBIDDEN': 'You do not have permission to perform this action.',
      'BRANCH_NOT_FOUND': 'This branch could not be found or is inactive.',
      'QUEUE_NOT_CONFIGURED': 'Queue is not configured at this branch.',
      'NO_ACTIVE_SESSION': 'There is no active queue session at this branch right now.',
      'QUEUE_STOPPING_INCOMING':
          'This branch is no longer accepting new queue requests.',
      'TASK_REQUIRES_ONE_SERVICE':
          'This branch accepts exactly one service per queue request.',
      'BRANCH_SERVICE_NOT_FOUND':
          'One or more selected services were not found at this branch.',
      'QUEUE_SERVICE_UNAVAILABLE':
          'Selected service is currently unavailable for the queue.',
      'QUEUE_LANE_UNAVAILABLE': 'The queue lane is currently unavailable.',
      'QUEUE_LANE_PAUSED': 'This queue lane is temporarily paused.',
      'DUPLICATE_ACTIVE_ENTRY':
          'You already have an active queue entry for this selection.',
      'IDEMPOTENCY_KEY_CONFLICT':
          'Duplicate request key conflict. Please try submitting again.',
      'ENTRY_NOT_FOUND': 'Queue entry was not found.',
      'INVALID_STATE_TRANSITION':
          'This queue entry can no longer be cancelled in its current state.',
      'CAPACITY_NOT_RESERVED':
          'Queue capacity state is invalid for cancellation right now.',
      'NO_ISSUED_TOKEN': 'No issued token was found for this queue entry.',
      'QUEUE_SESSION_UNAVAILABLE': 'Queue session is currently unavailable.',
      'SESSION_CLOSED': 'The queue session has already closed.',
      'LANE_NOT_FOUND': 'Queue lane could not be found.',
      'LANE_UNAVAILABLE': 'Queue lane is currently unavailable.',
      'LANE_PAUSED': 'This queue lane is temporarily paused.',
      'CAPACITY_LIMIT_REACHED': 'Queue lane is currently at full capacity.',
      'APPOINTMENT_NOT_FOUND': 'Appointment could not be found.',
      'APPOINTMENTS_NOT_ENABLED':
          'Appointments are not enabled for this branch right now.',
      'APPOINTMENT_SERVICE_UNAVAILABLE':
          'One or more selected services are unavailable for appointments.',
      'OUTSIDE_BOOKING_WINDOW':
          'The selected date is outside this branch booking window.',
      'BOOKING_CUTOFF_PASSED':
          'The booking cutoff time for this slot has passed.',
      'OUTSIDE_OPERATING_HOURS':
          'Selected time is outside the branch operating hours.',
      'INVALID_SLOT_ALIGNMENT':
          'Selected time does not match an available slot.',
      'SLOT_UNAVAILABLE':
          'This time slot is no longer available. Please pick another.',
      'APPOINTMENT_ALREADY_CHECKED_IN':
          'This appointment is already linked to a queue entry and can no longer be changed.',
      'INVALID_APPOINTMENT_STATUS':
          'This appointment cannot be updated in its current status.',
      'CANCELLATION_CUTOFF_PASSED':
          'The cancellation cutoff time for this appointment has passed.',
      'RESCHEDULING_CUTOFF_PASSED':
          'The rescheduling cutoff time for this appointment has passed.',
      'ACTIVITY_NOT_FOUND': 'Activity item was not found.',
      'NOTIFICATION_NOT_FOUND': 'Notification was not found.',
      'DEVICE_NOT_FOUND': 'Registered push device was not found.',
      'QUEUE_ENTRY_NOT_FOUND': 'Queue entry was not found.',
      'REVIEW_NOT_FOUND': 'Review could not be found.',
      'INVALID_REVIEW_SERVICE':
          'Selected service does not match this completed visit or appointment.',
      'INTERACTION_NOT_COMPLETED':
          'Only completed queue visits or appointments can be reviewed.',
      'REVIEW_ALREADY_EXISTS':
          'A review has already been submitted for this interaction.',
      'CANNOT_REPORT_OWN_REVIEW': 'You cannot report your own review.',
      'REVIEW_ALREADY_REPORTED': 'You have already reported this review.',
      'TICKET_NOT_FOUND': 'Support ticket could not be found.',
      'TICKET_NOT_OPEN_FOR_MESSAGES':
          'This ticket is no longer open for new messages.',
      'INVALID_TICKET_STATUS_TRANSITION':
          'This status change is not allowed for the ticket right now.',
      'REOPEN_WINDOW_EXPIRED':
          'The reopen window for this closed ticket has expired.',
      'IDEMPOTENCY_KEY_REUSED_WITH_DIFFERENT_PAYLOAD':
          'This request key was already used with different details. Please submit again.',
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
