import 'package:dio/dio.dart';
import '../config/api_config.dart';
import '../storage/token_storage.dart';
import 'auth_interceptor.dart';

/// Configured Dio HTTP client for the FlowGuard customer API.
class DioClient {
  final Dio dio;
  final Dio refreshDio;

  DioClient._({
    required this.dio,
    required this.refreshDio,
  });

  factory DioClient({
    required TokenStorage tokenStorage,
    String? baseUrl,
    SessionExpiredCallback? onSessionExpired,
    HttpClientAdapter? httpClientAdapter,
  }) {
    final baseOptions = BaseOptions(
      baseUrl: baseUrl ?? ApiConfig.apiV1BaseUrl,
      connectTimeout: ApiConfig.connectTimeout,
      receiveTimeout: ApiConfig.receiveTimeout,
      sendTimeout: ApiConfig.sendTimeout,
      headers: const {
        'Content-Type': 'application/json',
        'Accept': 'application/json',
      },
    );

    final refreshDio = Dio(baseOptions);
    final dio = Dio(baseOptions);

    if (httpClientAdapter != null) {
      refreshDio.httpClientAdapter = httpClientAdapter;
      dio.httpClientAdapter = httpClientAdapter;
    }

    dio.interceptors.add(
      AuthInterceptor(
        tokenStorage: tokenStorage,
        refreshAndRetryDio: refreshDio,
        onSessionExpired: onSessionExpired,
      ),
    );

    return DioClient._(dio: dio, refreshDio: refreshDio);
  }
}
