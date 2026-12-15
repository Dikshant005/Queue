import 'package:flowguard/core/config/api_config.dart';
import 'package:flowguard/core/utils/phone_validator.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  group('PhoneValidator', () {
    test('accepts valid 10-digit Indian mobile numbers starting with 6-9', () {
      for (final phone in ['6000000000', '7890123456', '8123456789', '9876543210']) {
        final result = PhoneValidator.validate(phone);
        expect(result.isValid, isTrue);
        expect(result.normalizedPhone, phone);
        expect(result.errorMessage, isNull);
      }
    });

    test('normalizes +91, 91, leading 0, spaces, and hyphens', () {
      final inputs = [
        '+91 98765 43210',
        '+919876543210',
        '91 98765-43210',
        '09876543210',
        ' 98765 43210 ',
      ];
      for (final raw in inputs) {
        final result = PhoneValidator.validate(raw);
        expect(result.isValid, isTrue, reason: 'Expected valid for $raw');
        expect(result.normalizedPhone, '9876543210');
      }
    });

    test('rejects invalid prefixes, lengths, and non-digit inputs', () {
      for (final invalid in [
        '',
        '   ',
        '5876543210',
        '1234567890',
        '987654321',
        '98765432100',
        '98765abcde',
        '+1 9876543210',
      ]) {
        final result = PhoneValidator.validate(invalid);
        expect(result.isValid, isFalse, reason: 'Expected invalid for $invalid');
        expect(result.errorMessage, isNotNull);
      }
    });
  });

  group('ApiConfig', () {
    test('defaults to the hosted production backend without local fallback', () {
      expect(ApiConfig.baseUrl, 'https://queue-prvb.onrender.com');
      expect(ApiConfig.apiV1BaseUrl, 'https://queue-prvb.onrender.com/api/v1');
      expect(
        ApiConfig.resolveBaseUrl(''),
        'https://queue-prvb.onrender.com',
      );
      expect(
        ApiConfig.resolveApiV1BaseUrl('   '),
        'https://queue-prvb.onrender.com/api/v1',
      );
    });

    test('strips trailing slashes and avoids duplicating /api/v1', () {
      expect(
        ApiConfig.resolveBaseUrl('https://api.example.com///'),
        'https://api.example.com',
      );
      expect(
        ApiConfig.resolveBaseUrl('http://192.168.1.50:3000/'),
        'http://192.168.1.50:3000',
      );
      expect(
        ApiConfig.resolveApiV1BaseUrl('https://queue-prvb.onrender.com/api/v1/'),
        'https://queue-prvb.onrender.com/api/v1',
      );
      expect(
        ApiConfig.resolveApiV1BaseUrl('https://queue-prvb.onrender.com'),
        'https://queue-prvb.onrender.com/api/v1',
      );
    });
  });
}
