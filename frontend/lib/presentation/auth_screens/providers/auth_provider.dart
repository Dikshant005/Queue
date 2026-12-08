import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../core/network/api_exception.dart';
import '../../../core/providers/core_providers.dart';
import '../../../core/utils/phone_validator.dart';
import '../../../data/models/auth_models.dart';
import '../../notifications_screen/providers/notifications_provider.dart';

enum AuthTab {
  login,
  signUp;

  bool get isLogin => this == AuthTab.login;
  bool get isSignUp => this == AuthTab.signUp;
}

class AuthNotifier extends Notifier<AuthTab> {
  @override
  AuthTab build() => AuthTab.login;

  void selectTab(AuthTab tab) {
    state = tab;
  }
}

final authTabProvider = NotifierProvider<AuthNotifier, AuthTab>(
  AuthNotifier.new,
);

enum AuthStatus {
  unknown,
  authenticated,
  unauthenticated,
  guest,
}

/// Captures the active OTP request so verification and resend stay aligned.
class PendingOtpSession {
  final AuthTab purpose;
  final String phone;
  final String? fullName;
  final String requestId;
  final DateTime expiresAt;

  const PendingOtpSession({
    required this.purpose,
    required this.phone,
    this.fullName,
    required this.requestId,
    required this.expiresAt,
  });
}

/// Global customer authentication state held in Riverpod.
class AuthState {
  final AuthStatus status;
  final AuthUser? user;
  final bool isSubmitting;
  final String? errorMessage;
  final PendingOtpSession? pendingOtp;
  final bool sessionExpiredNotice;

  const AuthState({
    this.status = AuthStatus.unknown,
    this.user,
    this.isSubmitting = false,
    this.errorMessage,
    this.pendingOtp,
    this.sessionExpiredNotice = false,
  });

  bool get isAuthenticated => status == AuthStatus.authenticated && user != null;
  bool get isGuest => status == AuthStatus.guest;

  AuthState copyWith({
    AuthStatus? status,
    AuthUser? user,
    bool clearUser = false,
    bool? isSubmitting,
    String? errorMessage,
    bool clearError = false,
    PendingOtpSession? pendingOtp,
    bool clearPendingOtp = false,
    bool? sessionExpiredNotice,
  }) {
    return AuthState(
      status: status ?? this.status,
      user: clearUser ? null : (user ?? this.user),
      isSubmitting: isSubmitting ?? this.isSubmitting,
      errorMessage: clearError ? null : (errorMessage ?? this.errorMessage),
      pendingOtp: clearPendingOtp ? null : (pendingOtp ?? this.pendingOtp),
      sessionExpiredNotice:
          sessionExpiredNotice ?? this.sessionExpiredNotice,
    );
  }
}

/// Coordinates OTP auth, session restoration, logout, and expiration transitions.
class AuthController extends Notifier<AuthState> {
  @override
  AuthState build() => const AuthState();

  void clearError() {
    if (state.errorMessage != null) {
      state = state.copyWith(clearError: true);
    }
  }

  /// Restores any persisted session via `/auth/refresh` (as needed) and `/auth/me`.
  Future<bool> restoreSession() async {
    try {
      final repo = ref.read(authRepositoryProvider);
      final user = await repo.restoreSession();
      if (user != null) {
        state = state.copyWith(
          status: AuthStatus.authenticated,
          user: user,
          clearError: true,
          clearPendingOtp: true,
          sessionExpiredNotice: false,
        );
        return true;
      }

      state = state.copyWith(
        status: AuthStatus.unauthenticated,
        clearUser: true,
        clearPendingOtp: true,
        sessionExpiredNotice: false,
      );
      return false;
    } catch (_) {
      state = state.copyWith(
        status: AuthStatus.unauthenticated,
        clearUser: true,
        clearPendingOtp: true,
        sessionExpiredNotice: false,
      );
      return false;
    }
  }

  /// Sends a signup or login OTP after client-side normalization and validation.
  Future<bool> sendOtp({
    required AuthTab tab,
    required String phoneInput,
    String? fullNameInput,
  }) async {
    final trimmedName = fullNameInput?.trim() ?? '';
    if (tab.isSignUp) {
      if (trimmedName.isEmpty) {
        state = state.copyWith(errorMessage: 'Please enter your full name.');
        return false;
      }
      if (trimmedName.length > 100) {
        state = state.copyWith(
          errorMessage: 'Full name must be 100 characters or fewer.',
        );
        return false;
      }
    }

    final phoneResult = PhoneValidator.validate(phoneInput);
    if (!phoneResult.isValid) {
      state = state.copyWith(errorMessage: phoneResult.errorMessage);
      return false;
    }

    state = state.copyWith(
      isSubmitting: true,
      clearError: true,
      sessionExpiredNotice: false,
    );

    try {
      final repo = ref.read(authRepositoryProvider);
      final response = tab.isSignUp
          ? await repo.sendSignupOtp(
              fullName: trimmedName,
              phone: phoneResult.normalizedPhone,
            )
          : await repo.sendLoginOtp(phone: phoneResult.normalizedPhone);

      state = state.copyWith(
        isSubmitting: false,
        clearError: true,
        pendingOtp: PendingOtpSession(
          purpose: tab,
          phone: phoneResult.normalizedPhone,
          fullName: tab.isSignUp ? trimmedName : null,
          requestId: response.requestId,
          expiresAt: response.expiresAt,
        ),
      );
      return true;
    } on ApiException catch (error) {
      state = state.copyWith(
        isSubmitting: false,
        errorMessage: error.message,
      );
      return false;
    } catch (_) {
      state = state.copyWith(
        isSubmitting: false,
        errorMessage: 'Unable to send OTP. Please try again.',
      );
      return false;
    }
  }

  /// Resends OTP using the active [PendingOtpSession] or fallback inputs.
  Future<bool> resendOtp({
    required AuthTab fallbackTab,
    required String fallbackPhone,
    String? fallbackFullName,
  }) {
    final pending = state.pendingOtp;
    final tab = pending?.purpose ?? fallbackTab;
    final phone = pending?.phone ?? fallbackPhone;
    final fullName = pending?.fullName ?? fallbackFullName;
    return sendOtp(
      tab: tab,
      phoneInput: phone,
      fullNameInput: fullName,
    );
  }

  /// Verifies the 6-digit OTP, persists tokens securely, and authenticates state.
  Future<bool> verifyOtp({
    required String phoneInput,
    required String otp,
  }) async {
    final normalizedOtp = otp.trim();
    if (!RegExp(r'^\d{6}$').hasMatch(normalizedOtp)) {
      state = state.copyWith(
        errorMessage: 'Please enter the 6-digit verification code.',
      );
      return false;
    }

    final pending = state.pendingOtp;
    final phoneResult = PhoneValidator.validate(pending?.phone ?? phoneInput);
    if (!phoneResult.isValid) {
      state = state.copyWith(errorMessage: phoneResult.errorMessage);
      return false;
    }

    state = state.copyWith(isSubmitting: true, clearError: true);

    try {
      final repo = ref.read(authRepositoryProvider);
      final verified = await repo.verifyOtp(
        phone: phoneResult.normalizedPhone,
        otp: normalizedOtp,
      );

      state = state.copyWith(
        status: AuthStatus.authenticated,
        user: verified.user,
        isSubmitting: false,
        clearError: true,
        clearPendingOtp: true,
        sessionExpiredNotice: false,
      );
      return true;
    } on ApiException catch (error) {
      state = state.copyWith(
        isSubmitting: false,
        errorMessage: error.message,
      );
      return false;
    } catch (_) {
      state = state.copyWith(
        isSubmitting: false,
        errorMessage: 'OTP verification failed. Please try again.',
      );
      return false;
    }
  }

  /// Enters unauthenticated guest preview mode; protected APIs remain blocked.
  void enterGuestMode() {
    state = const AuthState(status: AuthStatus.guest);
  }

  /// Revokes remote session if possible and always clears local credentials.
  Future<void> logout() async {
    state = state.copyWith(isSubmitting: true, clearError: true);
    try {
      if (ref.read(pushTokenProvider).isConfigured) {
        await ref
            .read(notificationDeviceControllerProvider.notifier)
            .revokeRegisteredDeviceBeforeLogout();
      }
      await ref.read(authRepositoryProvider).logout();
    } finally {
      state = const AuthState(status: AuthStatus.unauthenticated);
    }
  }

  /// Transitions to unauthenticated when token refresh fails or is revoked.
  void handleSessionExpired() {
    final wasAuthenticated = state.status == AuthStatus.authenticated;
    state = AuthState(
      status: AuthStatus.unauthenticated,
      sessionExpiredNotice: wasAuthenticated,
    );
  }
}

final authControllerProvider = NotifierProvider<AuthController, AuthState>(
  AuthController.new,
);

