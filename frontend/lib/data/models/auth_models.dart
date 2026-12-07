import '../../core/storage/token_storage.dart';

/// Request payload for `POST /api/v1/auth/signup/otp/send`.
class SendSignupOtpRequest {
  final String fullName;
  final String phone;

  const SendSignupOtpRequest({
    required this.fullName,
    required this.phone,
  });

  Map<String, dynamic> toJson() => {
        'fullName': fullName.trim(),
        'phone': phone,
      };
}

/// Request payload for `POST /api/v1/auth/login/otp/send`.
class SendLoginOtpRequest {
  final String phone;

  const SendLoginOtpRequest({required this.phone});

  Map<String, dynamic> toJson() => {'phone': phone};
}

/// Response payload from signup/login OTP send endpoints.
class OtpSendResponse {
  final String requestId;
  final DateTime expiresAt;

  const OtpSendResponse({
    required this.requestId,
    required this.expiresAt,
  });

  factory OtpSendResponse.fromJson(Map<String, dynamic> json) {
    final requestId = json['requestId']?.toString() ?? '';
    final expiresAtRaw = json['expiresAt']?.toString() ?? '';
    return OtpSendResponse(
      requestId: requestId,
      expiresAt: DateTime.tryParse(expiresAtRaw) ?? DateTime.now(),
    );
  }
}

/// Request payload for `POST /api/v1/auth/otp/verify`.
class VerifyOtpRequest {
  final String phone;
  final String otp;

  const VerifyOtpRequest({
    required this.phone,
    required this.otp,
  });

  Map<String, dynamic> toJson() => {
        'phone': phone,
        'otp': otp,
      };
}

/// Authenticated customer user returned by `/auth/otp/verify` and `/auth/me`.
class AuthUser {
  final String id;
  final String fullName;
  final String phone;
  final DateTime? createdAt;

  const AuthUser({
    required this.id,
    required this.fullName,
    required this.phone,
    this.createdAt,
  });

  factory AuthUser.fromJson(Map<String, dynamic> json) {
    final createdAtRaw = json['createdAt']?.toString();
    return AuthUser(
      id: json['id']?.toString() ?? '',
      fullName: json['fullName']?.toString() ?? '',
      phone: json['phone']?.toString() ?? '',
      createdAt:
          createdAtRaw != null ? DateTime.tryParse(createdAtRaw) : null,
    );
  }

  String get initial {
    final trimmed = fullName.trim();
    return trimmed.isNotEmpty ? trimmed[0].toUpperCase() : 'U';
  }

  @override
  bool operator ==(Object other) {
    return identical(this, other) ||
        other is AuthUser &&
            id == other.id &&
            fullName == other.fullName &&
            phone == other.phone;
  }

  @override
  int get hashCode => Object.hash(id, fullName, phone);
}

/// Response payload from `POST /api/v1/auth/otp/verify`.
class VerifyOtpResponse {
  final String status;
  final String accessToken;
  final String refreshToken;
  final AuthUser user;

  const VerifyOtpResponse({
    required this.status,
    required this.accessToken,
    required this.refreshToken,
    required this.user,
  });

  factory VerifyOtpResponse.fromJson(Map<String, dynamic> json) {
    final userRaw = json['user'];
    final userMap = userRaw is Map
        ? Map<String, dynamic>.from(userRaw)
        : const <String, dynamic>{};

    return VerifyOtpResponse(
      status: json['status']?.toString() ?? '',
      accessToken: json['accessToken']?.toString() ?? '',
      refreshToken: json['refreshToken']?.toString() ?? '',
      user: AuthUser.fromJson(userMap),
    );
  }

  AuthTokens toTokens() => AuthTokens(
        accessToken: accessToken,
        refreshToken: refreshToken,
      );

  @override
  String toString() =>
      'VerifyOtpResponse(status: $status, userId: ${user.id}, tokens: [REDACTED])';
}
