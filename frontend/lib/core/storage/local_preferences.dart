import 'package:shared_preferences/shared_preferences.dart';

/// Non-sensitive local preferences wrapper backed by [SharedPreferences].
///
/// Never store authentication tokens here; use [TokenStorage] instead.
class LocalPreferences {
  static const String _onboardingCompletedKey = 'flowguard_onboarding_completed';
  static const String _savedLocationKey = 'flowguard_saved_location';

  final Future<SharedPreferences> Function() _prefsProvider;

  LocalPreferences({
    Future<SharedPreferences> Function()? prefsProvider,
  }) : _prefsProvider = prefsProvider ?? SharedPreferences.getInstance;

  Future<bool> isOnboardingCompleted() async {
    final prefs = await _prefsProvider();
    return prefs.getBool(_onboardingCompletedKey) ?? false;
  }

  Future<void> setOnboardingCompleted(bool value) async {
    final prefs = await _prefsProvider();
    await prefs.setBool(_onboardingCompletedKey, value);
  }

  Future<String?> getSavedLocation() async {
    final prefs = await _prefsProvider();
    return prefs.getString(_savedLocationKey);
  }

  Future<void> setSavedLocation(String location) async {
    final prefs = await _prefsProvider();
    await prefs.setString(_savedLocationKey, location);
  }
}
