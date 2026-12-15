/// Environment-driven API and timeout configuration.
///
/// Uses the hosted production backend by default, or an explicit override via
/// `--dart-define=API_BASE_URL=...`.
class ApiConfig {
  ApiConfig._();

  static const String _envApiBaseUrl = String.fromEnvironment(
    'API_BASE_URL',
    defaultValue: '',
  );

  static const bool allowDevTestPhone = bool.fromEnvironment(
    'ALLOW_DEV_TEST_PHONE',
    defaultValue: false,
  );

  static const String productionDefaultUrl = 'https://queue-prvb.onrender.com';

  static const Duration connectTimeout = Duration(seconds: 15);
  static const Duration receiveTimeout = Duration(seconds: 15);
  static const Duration sendTimeout = Duration(seconds: 15);

  /// Resolves the backend origin without a trailing slash or `/api/v1` suffix.
  static String get baseUrl => resolveBaseUrl(_envApiBaseUrl);

  /// Resolves the versioned customer API base URL (`/api/v1`).
  static String get apiV1BaseUrl => resolveApiV1BaseUrl(_envApiBaseUrl);

  /// Normalizes a configured URL or falls back to the hosted production origin.
  static String resolveBaseUrl(String configuredUrl) {
    final trimmed = configuredUrl.trim().replaceFirst(RegExp(r'/+$'), '');
    if (trimmed.isNotEmpty) {
      return trimmed.replaceFirst(RegExp(r'/api/v1$'), '');
    }
    return productionDefaultUrl;
  }

  /// Resolves a versioned `/api/v1` base URL without duplicating `/api/v1`.
  static String resolveApiV1BaseUrl(String configuredUrl) {
    return '${resolveBaseUrl(configuredUrl)}/api/v1';
  }
}
