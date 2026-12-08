import 'dart:async';

/// Supported push device platforms accepted by `POST /api/v1/notifications/devices`.
enum PushDevicePlatform {
  android('android'),
  ios('ios'),
  web('web');

  final String apiValue;
  const PushDevicePlatform(this.apiValue);
}

/// Token + platform snapshot returned only by a real configured push SDK.
class PushDeviceRegistrationData {
  final String token;
  final PushDevicePlatform platform;
  final String? deviceLabel;

  const PushDeviceRegistrationData({
    required this.token,
    required this.platform,
    this.deviceLabel,
  });

  @override
  String toString() =>
      'PushDeviceRegistrationData(platform: ${platform.apiValue}, token: [REDACTED])';
}

/// Abstraction for native push-token providers (e.g., FCM).
/// Never fabricates tokens or logs token values.
abstract class PushTokenProvider {
  bool get isConfigured;
  String? get unconfiguredReason;

  Future<PushDeviceRegistrationData?> getDeviceRegistration();
  Stream<String> get onTokenRefresh;
}

/// Default provider used while Firebase/FCM runtime credentials are absent.
class UnconfiguredPushTokenProvider implements PushTokenProvider {
  const UnconfiguredPushTokenProvider();

  @override
  bool get isConfigured => false;

  @override
  String? get unconfiguredReason =>
      'Firebase Cloud Messaging (FCM) is not configured in this build.';

  @override
  Future<PushDeviceRegistrationData?> getDeviceRegistration() async => null;

  @override
  Stream<String> get onTokenRefresh => const Stream.empty();
}
