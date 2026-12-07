import 'package:dio/dio.dart';
import '../../core/network/api_request_helper.dart';
import '../models/home_models.dart';

/// Contract for authenticated customer home dashboard & nearby discovery endpoints.
abstract class HomeRepository {
  Future<HomeDashboardDto> getHome({
    double? latitude,
    double? longitude,
    double radiusKm = 10,
    int page = 1,
    int limit = 20,
  });

  Future<List<CategoryDto>> getCategories();

  Future<PaginatedNearbyBusinesses> getNearbyBusinesses({
    required double latitude,
    required double longitude,
    double radiusKm = 10,
    int page = 1,
    int limit = 20,
  });
}

/// Dio-backed [HomeRepository].
class ApiHomeRepository implements HomeRepository {
  final Dio _dio;

  ApiHomeRepository({required this._dio});

  @override
  Future<HomeDashboardDto> getHome({
    double? latitude,
    double? longitude,
    double radiusKm = 10,
    int page = 1,
    int limit = 20,
  }) {
    return runApiCall(() async {
      final queryParameters = <String, dynamic>{
        'radiusKm': radiusKm,
        'page': page,
        'limit': limit,
        if (latitude != null && longitude != null) ...{
          'latitude': latitude,
          'longitude': longitude,
        },
      };
      final response = await _dio.get<Map<String, dynamic>>(
        '/home',
        queryParameters: queryParameters,
      );
      return HomeDashboardDto.fromJson(extractDataMap(response));
    });
  }

  @override
  Future<List<CategoryDto>> getCategories() {
    return runApiCall(() async {
      final response = await _dio.get<Map<String, dynamic>>('/categories');
      return extractDataList(response).map(CategoryDto.fromJson).toList();
    });
  }

  @override
  Future<PaginatedNearbyBusinesses> getNearbyBusinesses({
    required double latitude,
    required double longitude,
    double radiusKm = 10,
    int page = 1,
    int limit = 20,
  }) {
    return runApiCall(() async {
      final response = await _dio.get<Map<String, dynamic>>(
        '/businesses/nearby',
        queryParameters: {
          'latitude': latitude,
          'longitude': longitude,
          'radiusKm': radiusKm,
          'page': page,
          'limit': limit,
        },
      );
      return PaginatedNearbyBusinesses.fromJson(extractDataMap(response));
    });
  }
}
