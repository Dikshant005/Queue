import 'package:dio/dio.dart';
import '../../core/network/api_exception.dart';
import '../../core/network/api_request_helper.dart';
import '../models/review_models.dart';

abstract class ReviewRepository {
  Future<CustomerReviewDto> createReview({
    String? queueEntryId,
    String? appointmentId,
    String? serviceId,
    required int rating,
    String? comment,
    List<String>? tags,
  });

  Future<PaginatedCustomerReviewsDto> getMyReviews({
    int page = 1,
    int limit = 20,
    int? rating,
    String? businessId,
    String? branchId,
  });

  Future<CustomerReviewDto> getMyReviewDetail(String reviewId);

  Future<CustomerReviewDto> updateReview({
    required String reviewId,
    int? rating,
    String? comment,
    bool clearComment = false,
    List<String>? tags,
  });

  Future<DeleteReviewResultDto> deleteReview(String reviewId);

  Future<ReviewReportResultDto> reportReview({
    required String reviewId,
    required String reason,
    String? details,
  });
}

class ApiReviewRepository implements ReviewRepository {
  final Dio _dio;

  const ApiReviewRepository({required this._dio});

  @override
  Future<CustomerReviewDto> createReview({
    String? queueEntryId,
    String? appointmentId,
    String? serviceId,
    required int rating,
    String? comment,
    List<String>? tags,
  }) {
    final trimmedQueueId = queueEntryId?.trim();
    final trimmedApptId = appointmentId?.trim();
    final hasQueue = trimmedQueueId != null && trimmedQueueId.isNotEmpty;
    final hasAppt = trimmedApptId != null && trimmedApptId.isNotEmpty;

    if (hasQueue == hasAppt) {
      return Future.error(
        const ApiException(
          statusCode: 400,
          code: 'VALIDATION_ERROR',
          message:
              'Exactly one of queueEntryId or appointmentId must be provided.',
        ),
      );
    }

    final trimmedComment = comment?.trim();
    final normalizedTags = _normalizeTags(tags);

    final payload = <String, dynamic>{
      if (hasQueue) 'queueEntryId': trimmedQueueId,
      if (hasAppt) 'appointmentId': trimmedApptId,
      if (serviceId != null && serviceId.trim().isNotEmpty)
        'serviceId': serviceId.trim(),
      'rating': rating,
      if (trimmedComment != null && trimmedComment.isNotEmpty)
        'comment': trimmedComment,
      if (normalizedTags != null && normalizedTags.isNotEmpty)
        'tags': normalizedTags,
    };

    return runApiCall(() async {
      final response = await _dio.post<Map<String, dynamic>>(
        '/reviews',
        data: payload,
      );
      return CustomerReviewDto.fromJson(extractDataMap(response));
    });
  }

  @override
  Future<PaginatedCustomerReviewsDto> getMyReviews({
    int page = 1,
    int limit = 20,
    int? rating,
    String? businessId,
    String? branchId,
  }) {
    return runApiCall(() async {
      final response = await _dio.get<Map<String, dynamic>>(
        '/reviews/me',
        queryParameters: {
          'page': page,
          'limit': limit,
          'rating': ?rating,
          if (businessId != null && businessId.trim().isNotEmpty)
            'businessId': businessId.trim(),
          if (branchId != null && branchId.trim().isNotEmpty)
            'branchId': branchId.trim(),
        },
      );
      return PaginatedCustomerReviewsDto.fromJson(extractDataMap(response));
    });
  }

  @override
  Future<CustomerReviewDto> getMyReviewDetail(String reviewId) {
    return runApiCall(() async {
      final response = await _dio.get<Map<String, dynamic>>(
        '/reviews/$reviewId',
      );
      return CustomerReviewDto.fromJson(extractDataMap(response));
    });
  }

  @override
  Future<CustomerReviewDto> updateReview({
    required String reviewId,
    int? rating,
    String? comment,
    bool clearComment = false,
    List<String>? tags,
  }) {
    final trimmedComment = comment?.trim();
    final normalizedTags = _normalizeTags(tags);

    final payload = <String, dynamic>{
      'rating': ?rating,
      if (clearComment)
        'comment': null
      else if (trimmedComment != null && trimmedComment.isNotEmpty)
        'comment': trimmedComment,
      'tags': ?normalizedTags,
    };

    return runApiCall(() async {
      final response = await _dio.patch<Map<String, dynamic>>(
        '/reviews/$reviewId',
        data: payload,
      );
      return CustomerReviewDto.fromJson(extractDataMap(response));
    });
  }

  @override
  Future<DeleteReviewResultDto> deleteReview(String reviewId) {
    return runApiCall(() async {
      final response = await _dio.delete<Map<String, dynamic>>(
        '/reviews/$reviewId',
      );
      return DeleteReviewResultDto.fromJson(extractDataMap(response));
    });
  }

  @override
  Future<ReviewReportResultDto> reportReview({
    required String reviewId,
    required String reason,
    String? details,
  }) {
    final trimmedDetails = details?.trim();
    return runApiCall(() async {
      final response = await _dio.post<Map<String, dynamic>>(
        '/reviews/$reviewId/report',
        data: {
          'reason': reason.trim(),
          if (trimmedDetails != null && trimmedDetails.isNotEmpty)
            'details': trimmedDetails,
        },
      );
      return ReviewReportResultDto.fromJson(extractDataMap(response));
    });
  }

  List<String>? _normalizeTags(List<String>? tags) {
    if (tags == null) return null;
    final seen = <String>{};
    final result = <String>[];
    for (final raw in tags) {
      final trimmed = raw.trim();
      if (trimmed.isEmpty) continue;
      final lower = trimmed.toLowerCase();
      if (seen.add(lower)) {
        result.add(trimmed);
      }
      if (result.length >= 10) break;
    }
    return result;
  }
}
