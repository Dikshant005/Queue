import 'package:dio/dio.dart';
import '../../core/network/api_request_helper.dart';
import '../models/discovery_models.dart';

/// Contract for public customer discovery, business, branch, service, and review APIs.
abstract class DiscoveryRepository {
  Future<SearchResultsDto> search({
    required String query,
    String? categoryId,
    double? latitude,
    double? longitude,
    double radiusKm = 10,
    int page = 1,
    int limit = 20,
  });

  Future<PaginatedCategoryBusinesses> getCategoryBusinesses({
    required String categoryId,
    int page = 1,
    int limit = 20,
  });

  Future<BusinessDetailsDto> getBusinessDetails(String businessId);

  Future<PaginatedBusinessBranches> getBusinessBranches({
    required String businessId,
    int page = 1,
    int limit = 20,
  });

  Future<BranchDetailsDto> getBranchDetails(String branchId);

  Future<PaginatedBranchServices> getBranchServices({
    required String branchId,
    int page = 1,
    int limit = 20,
  });

  Future<BusinessReviewsPageDto> getBusinessReviews({
    required String businessId,
    int page = 1,
    int limit = 20,
  });
}

/// Dio-backed [DiscoveryRepository].
class ApiDiscoveryRepository implements DiscoveryRepository {
  final Dio _dio;

  ApiDiscoveryRepository({required this._dio});

  @override
  Future<SearchResultsDto> search({
    required String query,
    String? categoryId,
    double? latitude,
    double? longitude,
    double radiusKm = 10,
    int page = 1,
    int limit = 20,
  }) {
    return runApiCall(() async {
      final queryParameters = <String, dynamic>{
        'q': query.trim(),
        'radiusKm': radiusKm,
        'page': page,
        'limit': limit,
        if (categoryId != null && categoryId.isNotEmpty)
          'categoryId': categoryId,
        if (latitude != null && longitude != null) ...{
          'latitude': latitude,
          'longitude': longitude,
        },
      };
      final response = await _dio.get<Map<String, dynamic>>(
        '/search',
        queryParameters: queryParameters,
      );
      return SearchResultsDto.fromJson(extractDataMap(response));
    });
  }

  @override
  Future<PaginatedCategoryBusinesses> getCategoryBusinesses({
    required String categoryId,
    int page = 1,
    int limit = 20,
  }) {
    return runApiCall(() async {
      final response = await _dio.get<Map<String, dynamic>>(
        '/categories/$categoryId/businesses',
        queryParameters: {'page': page, 'limit': limit},
      );
      return PaginatedCategoryBusinesses.fromJson(extractDataMap(response));
    });
  }

  @override
  Future<BusinessDetailsDto> getBusinessDetails(String businessId) {
    return runApiCall(() async {
      final response =
          await _dio.get<Map<String, dynamic>>('/businesses/$businessId');
      return BusinessDetailsDto.fromJson(extractDataMap(response));
    });
  }

  @override
  Future<PaginatedBusinessBranches> getBusinessBranches({
    required String businessId,
    int page = 1,
    int limit = 20,
  }) {
    return runApiCall(() async {
      final response = await _dio.get<Map<String, dynamic>>(
        '/businesses/$businessId/branches',
        queryParameters: {'page': page, 'limit': limit},
      );
      return PaginatedBusinessBranches.fromJson(extractDataMap(response));
    });
  }

  @override
  Future<BranchDetailsDto> getBranchDetails(String branchId) {
    return runApiCall(() async {
      final response =
          await _dio.get<Map<String, dynamic>>('/branches/$branchId');
      return BranchDetailsDto.fromJson(extractDataMap(response));
    });
  }

  @override
  Future<PaginatedBranchServices> getBranchServices({
    required String branchId,
    int page = 1,
    int limit = 20,
  }) {
    return runApiCall(() async {
      final response = await _dio.get<Map<String, dynamic>>(
        '/branches/$branchId/services',
        queryParameters: {'page': page, 'limit': limit},
      );
      return PaginatedBranchServices.fromJson(extractDataMap(response));
    });
  }

  @override
  Future<BusinessReviewsPageDto> getBusinessReviews({
    required String businessId,
    int page = 1,
    int limit = 20,
  }) {
    return runApiCall(() async {
      final response = await _dio.get<Map<String, dynamic>>(
        '/businesses/$businessId/reviews',
        queryParameters: {'page': page, 'limit': limit},
      );
      return BusinessReviewsPageDto.fromJson(extractDataMap(response));
    });
  }
}
