import 'package:flowguard/core/storage/token_storage.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  TestWidgetsFlutterBinding.ensureInitialized();

  group('SecureTokenStorage', () {
    late SecureTokenStorage tokenStorage;

    setUp(() {
      FlutterSecureStorage.setMockInitialValues({});
      tokenStorage = const SecureTokenStorage();
    });

    test('saves, reads, and clears access and refresh tokens', () async {
      expect(await tokenStorage.readTokens(), isNull);

      const tokens = AuthTokens(
        accessToken: 'mock-access-token',
        refreshToken: 'mock-refresh-token',
      );
      await tokenStorage.saveTokens(tokens);

      final loaded = await tokenStorage.readTokens();
      expect(loaded, tokens);
      expect(await tokenStorage.readAccessToken(), 'mock-access-token');
      expect(await tokenStorage.readRefreshToken(), 'mock-refresh-token');

      await tokenStorage.clearTokens();
      expect(await tokenStorage.readTokens(), isNull);
      expect(await tokenStorage.readAccessToken(), isNull);
      expect(await tokenStorage.readRefreshToken(), isNull);
    });

    test('AuthTokens.toString redacts secret token values', () {
      const tokens = AuthTokens(
        accessToken: 'secret-access-value',
        refreshToken: 'secret-refresh-value',
      );
      final stringified = tokens.toString();
      expect(stringified.contains('secret-access-value'), isFalse);
      expect(stringified.contains('secret-refresh-value'), isFalse);
      expect(stringified.contains('[REDACTED]'), isTrue);
    });
  });
}
