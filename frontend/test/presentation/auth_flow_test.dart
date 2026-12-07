import 'package:flowguard/constant/text_constants.dart';
import 'package:flowguard/core/location/location_service.dart';
import 'package:flowguard/core/network/api_exception.dart';
import 'package:flowguard/core/providers/core_providers.dart';
import 'package:flowguard/core/storage/token_storage.dart';
import 'package:flowguard/data/models/auth_models.dart';
import 'package:flowguard/data/models/home_models.dart';
import 'package:flowguard/data/repositories/auth_repository.dart';
import 'package:flowguard/data/repositories/home_repository.dart';
import 'package:flowguard/presentation/auth_screens/auth_screen.dart';
import 'package:flowguard/presentation/auth_screens/otp_verification_screen/otp_verification_screen.dart';
import 'package:flowguard/presentation/auth_screens/providers/auth_provider.dart';
import 'package:flowguard/presentation/profile_screen/providers/profile_provider.dart';
import 'package:flowguard/presentation/settings_screen/settings_screen.dart';
import 'package:flowguard/presentation/splash_screen/providers/splash_provider.dart';
import 'package:flowguard/presentation/splash_screen/splash_screen.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';

class _FakeAuthRepository implements AuthRepository {
  AuthUser? restoredUser;
  ApiException? sendOtpError;
  ApiException? verifyOtpError;
  bool logoutShouldFail = false;

  String? lastLoginPhone;
  String? lastSignupName;
  String? lastSignupPhone;
  String? lastVerifyPhone;
  String? lastVerifyOtp;
  int sendLoginCount = 0;
  int sendSignupCount = 0;
  int logoutCount = 0;

  @override
  Future<AuthUser> getMe() async =>
      restoredUser ??
      const AuthUser(id: 'u1', fullName: 'Test User', phone: '9876543210');

  @override
  Future<void> logout() async {
    logoutCount++;
    if (logoutShouldFail) {
      // Mirrors ApiAuthRepository behavior: remote failure is swallowed locally.
      return;
    }
  }

  @override
  Future<AuthTokens> refreshSession(String refreshToken) async =>
      const AuthTokens(accessToken: 'acc', refreshToken: 'ref');

  @override
  Future<AuthUser?> restoreSession() async => restoredUser;

  @override
  Future<OtpSendResponse> sendLoginOtp({required String phone}) async {
    sendLoginCount++;
    lastLoginPhone = phone;
    if (sendOtpError != null) throw sendOtpError!;
    return OtpSendResponse(
      requestId: 'req-login',
      expiresAt: DateTime.now().add(const Duration(minutes: 5)),
    );
  }

  @override
  Future<OtpSendResponse> sendSignupOtp({
    required String fullName,
    required String phone,
  }) async {
    sendSignupCount++;
    lastSignupName = fullName;
    lastSignupPhone = phone;
    if (sendOtpError != null) throw sendOtpError!;
    return OtpSendResponse(
      requestId: 'req-signup',
      expiresAt: DateTime.now().add(const Duration(minutes: 5)),
    );
  }

  @override
  Future<VerifyOtpResponse> verifyOtp({
    required String phone,
    required String otp,
  }) async {
    lastVerifyPhone = phone;
    lastVerifyOtp = otp;
    if (verifyOtpError != null) throw verifyOtpError!;
    return VerifyOtpResponse(
      status: 'authenticated',
      accessToken: 'acc-123',
      refreshToken: 'ref-123',
      user: AuthUser(
        id: 'u-1',
        fullName: lastSignupName ?? 'Aarav',
        phone: phone,
      ),
    );
  }
}

class _FakeLocationService implements LocationService {
  @override
  Future<LocationFetchResult> getCurrentLocationIfPermitted() async =>
      const LocationFetchResult(permission: AppLocationPermission.denied);

  @override
  Future<bool> openAppSettings() async => true;

  @override
  Future<bool> openLocationSettings() async => true;

  @override
  Future<LocationFetchResult> requestAndGetLocation() async =>
      const LocationFetchResult(permission: AppLocationPermission.denied);
}

class _FakeHomeRepository implements HomeRepository {
  @override
  Future<List<CategoryDto>> getCategories() async => const [];

  @override
  Future<HomeDashboardDto> getHome({
    double? latitude,
    double? longitude,
    double radiusKm = 10,
    int page = 1,
    int limit = 20,
  }) async =>
      const HomeDashboardDto(
        customer: HomeCustomerDto(
          id: 'u-1',
          fullName: 'Restored User',
          firstName: 'Restored',
        ),
        categories: [],
        nearbyBusinesses: PaginatedNearbyBusinesses(
          items: [],
          pagination: PaginationMeta(
            page: 1,
            limit: 20,
            total: 0,
            totalPages: 0,
            hasNext: false,
          ),
        ),
        unreadNotificationCount: 0,
      );

  @override
  Future<PaginatedNearbyBusinesses> getNearbyBusinesses({
    required double latitude,
    required double longitude,
    double radiusKm = 10,
    int page = 1,
    int limit = 20,
  }) async =>
      const PaginatedNearbyBusinesses(
        items: [],
        pagination: PaginationMeta(
          page: 1,
          limit: 20,
          total: 0,
          totalPages: 0,
          hasNext: false,
        ),
      );
}

void main() {
  group('Auth & Session UI Flow', () {
    testWidgets('AuthScreen validates phone & sends normalized signup/login OTP',
        (tester) async {
      final fakeRepo = _FakeAuthRepository();

      await tester.pumpWidget(
        ProviderScope(
          overrides: [
            authRepositoryProvider.overrideWithValue(fakeRepo),
          ],
          child: const MaterialApp(home: AuthScreen()),
        ),
      );

      // Invalid phone prevents navigation and shows validation message.
      await tester.enterText(find.byType(TextField).first, '12345');
      await tester.tap(find.text(TextConstants.sendOtp));
      await tester.pumpAndSettle();
      expect(
        find.text('Enter a valid 10-digit Indian mobile number.'),
        findsOneWidget,
      );
      expect(fakeRepo.sendLoginCount, 0);

      // Switch to Sign Up, enter name and +91 formatted phone.
      await tester.tap(find.text(TextConstants.signUpTab));
      await tester.pumpAndSettle();

      final fields = find.byType(TextField);
      await tester.enterText(fields.at(0), 'Aarav Sharma');
      await tester.enterText(fields.at(1), '+91 98765 43210');
      await tester.tap(find.text(TextConstants.sendOtp));
      await tester.pumpAndSettle();

      expect(fakeRepo.sendSignupCount, 1);
      expect(fakeRepo.lastSignupName, 'Aarav Sharma');
      expect(fakeRepo.lastSignupPhone, '9876543210');
      expect(find.text(TextConstants.verifyOtpTitle), findsOneWidget);
      expect(find.textContaining('9876543210'), findsOneWidget);
    });

    testWidgets('AuthScreen displays backend error when OTP send fails',
        (tester) async {
      final fakeRepo = _FakeAuthRepository()
        ..sendOtpError = const ApiException(
          statusCode: 404,
          code: 'CUSTOMER_NOT_FOUND',
          message:
              'No account found with this phone number. Please sign up first.',
        );

      await tester.pumpWidget(
        ProviderScope(
          overrides: [
            authRepositoryProvider.overrideWithValue(fakeRepo),
          ],
          child: const MaterialApp(home: AuthScreen()),
        ),
      );

      await tester.enterText(find.byType(TextField).first, '9876543210');
      await tester.tap(find.text(TextConstants.sendOtp));
      await tester.pumpAndSettle();

      expect(
        find.text(
          'No account found with this phone number. Please sign up first.',
        ),
        findsOneWidget,
      );
      expect(find.text(TextConstants.verifyOtpTitle), findsNothing);
    });

    testWidgets(
        'OtpVerificationScreen shows error on invalid OTP and authenticates on valid OTP',
        (tester) async {
      final fakeRepo = _FakeAuthRepository()
        ..verifyOtpError = const ApiException(
          statusCode: 400,
          code: 'INVALID_OTP',
          message: 'Invalid OTP code. Please check and try again.',
        );

      late ProviderContainer container;
      await tester.pumpWidget(
        ProviderScope(
          overrides: [
            authRepositoryProvider.overrideWithValue(fakeRepo),
          ],
          child: Consumer(
            builder: (context, ref, _) {
              container = ProviderScope.containerOf(context);
              return const MaterialApp(
                home: OtpVerificationScreen(
                  phoneNumber: '9876543210',
                  authTab: AuthTab.login,
                ),
              );
            },
          ),
        ),
      );

      final otpBoxes = find.byType(TextField);
      for (var i = 0; i < 6; i++) {
        await tester.enterText(otpBoxes.at(i), '1');
      }

      await tester.tap(find.text(TextConstants.verifyButton));
      await tester.pumpAndSettle();

      expect(
        find.text('Invalid OTP code. Please check and try again.'),
        findsOneWidget,
      );
      expect(find.text(TextConstants.allowLocationTitle), findsNothing);

      // Now succeed with backend verification.
      fakeRepo.verifyOtpError = null;
      await tester.tap(find.text(TextConstants.verifyButton));
      await tester.pumpAndSettle();

      expect(fakeRepo.lastVerifyPhone, '9876543210');
      expect(fakeRepo.lastVerifyOtp, '111111');
      expect(container.read(authControllerProvider).isAuthenticated, isTrue);
      expect(container.read(profileProvider).name, 'Aarav');
      expect(find.text(TextConstants.allowLocationTitle), findsOneWidget);
    });

    testWidgets('SplashScreen routes to HomeScreen when session is restored',
        (tester) async {
      final fakeRepo = _FakeAuthRepository()
        ..restoredUser = const AuthUser(
          id: 'u-1',
          fullName: 'Restored User',
          phone: '9876543210',
        );

      await tester.pumpWidget(
        ProviderScope(
          overrides: [
            authRepositoryProvider.overrideWithValue(fakeRepo),
            homeRepositoryProvider.overrideWithValue(_FakeHomeRepository()),
            locationServiceProvider.overrideWithValue(_FakeLocationService()),
            splashLoadingProvider.overrideWith((ref) async {
              return ref
                  .read(authControllerProvider.notifier)
                  .restoreSession();
            }),
          ],
          child: const MaterialApp(home: SplashScreen()),
        ),
      );

      await tester.pumpAndSettle();
      expect(find.text(TextConstants.nearbyBusinesses), findsOneWidget);
    });

    testWidgets('SplashScreen routes to AuthScreen when unauthenticated',
        (tester) async {
      final fakeRepo = _FakeAuthRepository()..restoredUser = null;

      await tester.pumpWidget(
        ProviderScope(
          overrides: [
            authRepositoryProvider.overrideWithValue(fakeRepo),
            homeRepositoryProvider.overrideWithValue(_FakeHomeRepository()),
            locationServiceProvider.overrideWithValue(_FakeLocationService()),
            splashLoadingProvider.overrideWith((ref) async {
              return ref
                  .read(authControllerProvider.notifier)
                  .restoreSession();
            }),
          ],
          child: const MaterialApp(home: SplashScreen()),
        ),
      );

      await tester.pumpAndSettle();
      expect(find.text(TextConstants.welcomeBack), findsOneWidget);
    });

    testWidgets('SettingsScreen logout calls repository and navigates to AuthScreen',
        (tester) async {
      final fakeRepo = _FakeAuthRepository();

      await tester.pumpWidget(
        ProviderScope(
          overrides: [
            authRepositoryProvider.overrideWithValue(fakeRepo),
          ],
          child: const MaterialApp(home: SettingsScreen()),
        ),
      );

      await tester.ensureVisible(find.text(TextConstants.logOutButton));
      await tester.pumpAndSettle();
      await tester.tap(find.text(TextConstants.logOutButton));
      await tester.pumpAndSettle();

      await tester.tap(find.text('Log Out').last);
      await tester.pumpAndSettle();

      expect(fakeRepo.logoutCount, 1);
      expect(find.text(TextConstants.welcomeBack), findsOneWidget);
    });

    testWidgets(
        'OtpVerificationScreen resends OTP via signup endpoint after countdown',
        (tester) async {
      final fakeRepo = _FakeAuthRepository();

      await tester.pumpWidget(
        ProviderScope(
          overrides: [
            authRepositoryProvider.overrideWithValue(fakeRepo),
          ],
          child: const MaterialApp(
            home: OtpVerificationScreen(
              phoneNumber: '9876543210',
              authTab: AuthTab.signUp,
              fullName: 'Aarav Sharma',
            ),
          ),
        ),
      );

      // Resend disabled while countdown is active.
      await tester.tap(find.text(TextConstants.resendButton));
      await tester.pump();
      expect(fakeRepo.sendSignupCount, 0);

      // Advance countdown 45 seconds.
      for (var i = 0; i < 45; i++) {
        await tester.pump(const Duration(seconds: 1));
      }

      await tester.tap(find.text(TextConstants.resendButton));
      await tester.pumpAndSettle();

      expect(fakeRepo.sendSignupCount, 1);
      expect(fakeRepo.lastSignupName, 'Aarav Sharma');
      expect(fakeRepo.lastSignupPhone, '9876543210');
      expect(find.text('New OTP sent!'), findsOneWidget);
    });
  });
}
