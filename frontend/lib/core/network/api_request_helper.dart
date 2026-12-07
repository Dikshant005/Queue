import 'package:dio/dio.dart';
import '../../data/models/home_models.dart';
import 'api_exception.dart';

/// Executes a Dio request and normalizes any [DioException] into [ApiException].
Future<T> runApiCall<T>(Future<T> Function() request) async {
  try {
    return await request();
  } on DioException catch (error) {
    throw ApiException.fromDioException(error);
  }
}

/// Extracts the standard `{ data: ... }` JSON map envelope from a response.
Map<String, dynamic> extractDataMap(Response<dynamic> response) {
  final root = asJsonMap(response.data);
  return asJsonMap(root['data']);
}

/// Extracts the standard `{ data: [...] }` JSON list envelope from a response.
List<Map<String, dynamic>> extractDataList(Response<dynamic> response) {
  final root = asJsonMap(response.data);
  return asJsonMapList(root['data']);
}
