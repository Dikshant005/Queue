import 'package:dio/dio.dart';
import '../../core/network/api_request_helper.dart';
import '../models/favorite_models.dart';

/// Contract for authenticated customer favorites management.
abstract class FavoritesRepository {
  Future<PaginatedFavoritesDto> listFavorites({
    FavoriteType? type,
    int page = 1,
    int limit = 20,
  });

  Future<FavoriteItemDto> addFavorite({
    required FavoriteType type,
    required String targetId,
  });

  Future<bool> checkFavorite({
    required FavoriteType type,
    required String targetId,
  });

  Future<void> deleteFavorite(String favoriteId);
}

/// Dio-backed [FavoritesRepository].
class ApiFavoritesRepository implements FavoritesRepository {
  final Dio _dio;

  ApiFavoritesRepository({required this._dio});

  @override
  Future<PaginatedFavoritesDto> listFavorites({
    FavoriteType? type,
    int page = 1,
    int limit = 20,
  }) {
    return runApiCall(() async {
      final response = await _dio.get<Map<String, dynamic>>(
        '/favorites',
        queryParameters: {
          if (type != null) 'type': type.apiValue,
          'page': page,
          'limit': limit,
        },
      );
      return PaginatedFavoritesDto.fromJson(extractDataMap(response));
    });
  }

  @override
  Future<FavoriteItemDto> addFavorite({
    required FavoriteType type,
    required String targetId,
  }) {
    return runApiCall(() async {
      final response = await _dio.post<Map<String, dynamic>>(
        '/favorites',
        data: {
          'type': type.apiValue,
          'targetId': targetId,
        },
      );
      return FavoriteItemDto.fromJson(extractDataMap(response));
    });
  }

  @override
  Future<bool> checkFavorite({
    required FavoriteType type,
    required String targetId,
  }) {
    return runApiCall(() async {
      final response = await _dio.get<Map<String, dynamic>>(
        '/favorites/check',
        queryParameters: {
          'type': type.apiValue,
          'targetId': targetId,
        },
      );
      final data = extractDataMap(response);
      return data['isFavorited'] == true;
    });
  }

  @override
  Future<void> deleteFavorite(String favoriteId) {
    return runApiCall(() async {
      await _dio.delete<void>('/favorites/$favoriteId');
    });
  }
}
