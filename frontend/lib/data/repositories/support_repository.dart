import 'package:dio/dio.dart';
import '../../core/network/api_exception.dart';
import '../../core/network/api_request_helper.dart';
import '../models/support_models.dart';

abstract class SupportRepository {
  Future<SupportTicketDetailDto> createTicket({
    required String subject,
    required String description,
    required SupportCategory category,
    String? queueEntryId,
    String? appointmentId,
    String? reviewId,
    String? idempotencyKey,
  });

  Future<PaginatedSupportTicketsDto> getMyTickets({
    int page = 1,
    int limit = 20,
    SupportTicketStatus? status,
    SupportCategory? category,
  });

  Future<SupportTicketDetailDto> getTicketDetail(String ticketId);

  Future<AddSupportMessageResultDto> addMessage({
    required String ticketId,
    required String message,
    String? idempotencyKey,
  });

  Future<SupportTicketDetailDto> closeTicket({
    required String ticketId,
    String? reason,
  });

  Future<SupportTicketDetailDto> reopenTicket({
    required String ticketId,
    String? reason,
  });
}

class ApiSupportRepository implements SupportRepository {
  final Dio _dio;

  const ApiSupportRepository({required this._dio});

  @override
  Future<SupportTicketDetailDto> createTicket({
    required String subject,
    required String description,
    required SupportCategory category,
    String? queueEntryId,
    String? appointmentId,
    String? reviewId,
    String? idempotencyKey,
  }) {
    final trimmedQueue = queueEntryId?.trim();
    final trimmedAppt = appointmentId?.trim();
    final trimmedReview = reviewId?.trim();
    final relatedCount = [
      trimmedQueue != null && trimmedQueue.isNotEmpty,
      trimmedAppt != null && trimmedAppt.isNotEmpty,
      trimmedReview != null && trimmedReview.isNotEmpty,
    ].where((present) => present).length;

    if (relatedCount > 1) {
      return Future.error(
        const ApiException(
          statusCode: 400,
          code: 'VALIDATION_ERROR',
          message:
              'Provide at most one related entity (queueEntryId, appointmentId, or reviewId).',
        ),
      );
    }

    final trimmedKey = idempotencyKey?.trim();
    return runApiCall(() async {
      final response = await _dio.post<Map<String, dynamic>>(
        '/support/tickets',
        data: {
          'subject': subject.trim(),
          'description': description.trim(),
          'category': category.apiValue,
          if (trimmedQueue != null && trimmedQueue.isNotEmpty)
            'queueEntryId': trimmedQueue,
          if (trimmedAppt != null && trimmedAppt.isNotEmpty)
            'appointmentId': trimmedAppt,
          if (trimmedReview != null && trimmedReview.isNotEmpty)
            'reviewId': trimmedReview,
          if (trimmedKey != null && trimmedKey.isNotEmpty)
            'idempotencyKey': trimmedKey,
        },
      );
      return SupportTicketDetailDto.fromJson(extractDataMap(response));
    });
  }

  @override
  Future<PaginatedSupportTicketsDto> getMyTickets({
    int page = 1,
    int limit = 20,
    SupportTicketStatus? status,
    SupportCategory? category,
  }) {
    return runApiCall(() async {
      final response = await _dio.get<Map<String, dynamic>>(
        '/support/tickets',
        queryParameters: {
          'page': page,
          'limit': limit,
          if (status != null) 'status': status.apiValue,
          if (category != null) 'category': category.apiValue,
        },
      );
      return PaginatedSupportTicketsDto.fromJson(extractDataMap(response));
    });
  }

  @override
  Future<SupportTicketDetailDto> getTicketDetail(String ticketId) {
    return runApiCall(() async {
      final response = await _dio.get<Map<String, dynamic>>(
        '/support/tickets/$ticketId',
      );
      return SupportTicketDetailDto.fromJson(extractDataMap(response));
    });
  }

  @override
  Future<AddSupportMessageResultDto> addMessage({
    required String ticketId,
    required String message,
    String? idempotencyKey,
  }) {
    final trimmedKey = idempotencyKey?.trim();
    return runApiCall(() async {
      final response = await _dio.post<Map<String, dynamic>>(
        '/support/tickets/$ticketId/messages',
        data: {
          'message': message.trim(),
          if (trimmedKey != null && trimmedKey.isNotEmpty)
            'idempotencyKey': trimmedKey,
        },
      );
      return AddSupportMessageResultDto.fromJson(extractDataMap(response));
    });
  }

  @override
  Future<SupportTicketDetailDto> closeTicket({
    required String ticketId,
    String? reason,
  }) {
    final trimmedReason = reason?.trim();
    return runApiCall(() async {
      final response = await _dio.post<Map<String, dynamic>>(
        '/support/tickets/$ticketId/close',
        data: {
          if (trimmedReason != null && trimmedReason.isNotEmpty)
            'reason': trimmedReason,
        },
      );
      return SupportTicketDetailDto.fromJson(extractDataMap(response));
    });
  }

  @override
  Future<SupportTicketDetailDto> reopenTicket({
    required String ticketId,
    String? reason,
  }) {
    final trimmedReason = reason?.trim();
    return runApiCall(() async {
      final response = await _dio.post<Map<String, dynamic>>(
        '/support/tickets/$ticketId/reopen',
        data: {
          if (trimmedReason != null && trimmedReason.isNotEmpty)
            'reason': trimmedReason,
        },
      );
      return SupportTicketDetailDto.fromJson(extractDataMap(response));
    });
  }
}
