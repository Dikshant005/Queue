import 'package:dio/dio.dart';
import '../../core/network/api_exception.dart';
import '../../core/network/api_request_helper.dart';
import '../models/activity_models.dart';

abstract class ActivityRepository {
  Future<PaginatedActivityFeedDto> getActivityFeed({
    int page = 1,
    int limit = 20,
    ActivityFeedFilter filter = const ActivityFeedFilter(),
  });

  Future<CustomerActivityDetailDto> getActivityDetail(String activityId);
}

class ApiActivityRepository implements ActivityRepository {
  final Dio _dio;

  const ApiActivityRepository({required this._dio});

  @override
  Future<PaginatedActivityFeedDto> getActivityFeed({
    int page = 1,
    int limit = 20,
    ActivityFeedFilter filter = const ActivityFeedFilter(),
  }) {
    if (!ActivityFeedFilter.isValidDateRange(filter.fromDate, filter.toDate)) {
      return Future.error(
        const ApiException(
          statusCode: 400,
          code: 'VALIDATION_ERROR',
          message: 'fromDate must be on or before toDate.',
        ),
      );
    }

    return runApiCall(() async {
      final response = await _dio.get<Map<String, dynamic>>(
        '/activity',
        queryParameters: filter.toQueryParameters(page: page, limit: limit),
      );
      return PaginatedActivityFeedDto.fromJson(extractDataMap(response));
    });
  }

  @override
  Future<CustomerActivityDetailDto> getActivityDetail(String activityId) {
    final parsed = ParsedActivityId.tryParse(activityId);
    if (parsed == null) {
      return Future.error(
        const ApiException(
          statusCode: 400,
          code: 'VALIDATION_ERROR',
          message: 'activityId must match queue:<uuid> or appointment:<uuid>.',
        ),
      );
    }

    return runApiCall(() async {
      final response = await _dio.get<Map<String, dynamic>>(
        '/activity/${parsed.raw}',
      );
      return CustomerActivityDetailDto.fromJson(extractDataMap(response));
    });
  }
}
