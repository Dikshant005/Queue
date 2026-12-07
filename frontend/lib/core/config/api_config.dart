import 'package:flutter/foundation.dart';

/// Environment-driven API and timeout configuration.
///
/// Configure the backend URL with `--dart-define=API_BASE_URL=...`.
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

  static const String androidEmulatorDefaultUrl = 'http://10.0.2.2:3000';
  static const String localDefaultUrl = 'http://localhost:3000';

  static const Duration connectTimeout = Duration(seconds: 15);
  static const Duration receiveTimeout = Duration(seconds: 15);
  static const Duration sendTimeout = Duration(seconds: 15);

  /// Resolves the backend origin without a trailing slash.
  static String get baseUrl => resolveBaseUrl(_envApiBaseUrl);

  /// Resolves the versioned customer API base URL (`/api/v1`).
  static String get apiV1BaseUrl => '$baseUrl/api/v1';

  /// Normalizes a configured URL or falls back to the platform local origin.
  static String resolveBaseUrl(String configuredUrl) {
    final trimmed = configuredUrl.trim();
    if (trimmed.isNotEmpty) {
      return trimmed.replaceFirst(RegExp(r'/+$'), '');
    }
    if (!kIsWeb && defaultTargetPlatform == TargetPlatform.android) {
      return androidEmulatorDefaultUrl;
    }
    return localDefaultUrl;
  }
}
