import '../config/api_config.dart';

/// Result of normalizing and validating a customer phone number.
class PhoneValidationResult {
  final bool isValid;
  final String normalizedPhone;
  final String? errorMessage;

  const PhoneValidationResult._({
    required this.isValid,
    required this.normalizedPhone,
    this.errorMessage,
  });

  const PhoneValidationResult.valid(String normalizedPhone)
      : this._(isValid: true, normalizedPhone: normalizedPhone);

  const PhoneValidationResult.invalid(String errorMessage)
      : this._(
          isValid: false,
          normalizedPhone: '',
          errorMessage: errorMessage,
        );
}

/// Normalizes and validates Indian 10-digit mobile numbers (`^[6-9]\d{9}$`).
class PhoneValidator {
  PhoneValidator._();

  static final RegExp _indianMobileRegex = RegExp(r'^[6-9]\d{9}$');
  static const String _devTestPhone = '0000000000';

  /// Strips spaces, formatting punctuation, and leading `0` / `+91` / `91` prefix.
  static String normalize(String rawInput) {
    final compact = rawInput.replaceAll(RegExp(r'[\s\-\(\)]'), '');
    if (compact.startsWith('+91') && compact.length == 13) {
      return compact.substring(3);
    }
    if (compact.startsWith('91') && compact.length == 12) {
      return compact.substring(2);
    }
    if (compact.startsWith('0') && compact.length == 11) {
      return compact.substring(1);
    }
    return compact;
  }

  /// Validates [rawInput] and returns a normalized 10-digit phone on success.
  static PhoneValidationResult validate(
    String rawInput, {
    bool? allowDevTestPhone,
  }) {
    final normalized = normalize(rawInput);
    if (normalized.isEmpty) {
      return const PhoneValidationResult.invalid(
        'Please enter your phone number.',
      );
    }

    final allowTestPhone = allowDevTestPhone ?? ApiConfig.allowDevTestPhone;
    if (allowTestPhone && normalized == _devTestPhone) {
      return const PhoneValidationResult.valid(_devTestPhone);
    }

    if (!_indianMobileRegex.hasMatch(normalized)) {
      return const PhoneValidationResult.invalid(
        'Enter a valid 10-digit Indian mobile number.',
      );
    }

    return PhoneValidationResult.valid(normalized);
  }
}
