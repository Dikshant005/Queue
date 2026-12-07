import 'package:flutter_riverpod/flutter_riverpod.dart';
import '../../../constant/text_constants.dart';
import '../../../core/location/location_service.dart';
import '../../../core/providers/core_providers.dart';

class LocationNotifier extends Notifier<String> {
  @override
  String build() => TextConstants.defaultLocation;

  void setLocation(String newLocation) {
    state = newLocation;
  }
}

final locationProvider = NotifierProvider<LocationNotifier, String>(
  LocationNotifier.new,
);

final popularLocationsProvider = Provider<List<String>>((ref) {
  return const [
    TextConstants.defaultLocation,
    TextConstants.sampleLocationDehradun,
    TextConstants.sampleLocationDelhi,
    TextConstants.sampleLocationNoida,
  ];
});

/// Live device GPS coordinates and permission state.
class LocationState {
  final AppLocationPermission permission;
  final Coordinates? coordinates;
  final bool isLoading;
  final String? statusMessage;

  const LocationState({
    this.permission = AppLocationPermission.unknown,
    this.coordinates,
    this.isLoading = false,
    this.statusMessage,
  });

  bool get hasCoordinates => coordinates != null;
  bool get isDenied =>
      permission == AppLocationPermission.denied ||
      permission == AppLocationPermission.deniedForever ||
      permission == AppLocationPermission.serviceDisabled;

  String get headerLabel {
    if (hasCoordinates) return 'Current Location';
    if (permission == AppLocationPermission.serviceDisabled) {
      return 'Location Off';
    }
    if (isDenied) return 'Enable Location';
    return 'Location';
  }

  LocationState copyWith({
    AppLocationPermission? permission,
    Coordinates? coordinates,
    bool clearCoordinates = false,
    bool? isLoading,
    String? statusMessage,
    bool clearStatusMessage = false,
  }) {
    return LocationState(
      permission: permission ?? this.permission,
      coordinates:
          clearCoordinates ? null : (coordinates ?? this.coordinates),
      isLoading: isLoading ?? this.isLoading,
      statusMessage:
          clearStatusMessage ? null : (statusMessage ?? this.statusMessage),
    );
  }
}

class LocationController extends Notifier<LocationState> {
  @override
  LocationState build() => const LocationState();

  /// Checks permission silently without triggering an OS prompt.
  Future<LocationState> checkCurrentLocation() async {
    if (state.isLoading) return state;
    state = state.copyWith(isLoading: true, clearStatusMessage: true);
    final result =
        await ref.read(locationServiceProvider).getCurrentLocationIfPermitted();
    final next = LocationState(
      permission: result.permission,
      coordinates: result.coordinates,
      isLoading: false,
      statusMessage: result.message,
    );
    state = next;
    return next;
  }

  /// Requests location permission and fetches GPS coordinates when granted.
  Future<LocationState> requestPermissionAndFetch() async {
    state = state.copyWith(isLoading: true, clearStatusMessage: true);
    final result =
        await ref.read(locationServiceProvider).requestAndGetLocation();
    final next = LocationState(
      permission: result.permission,
      coordinates: result.coordinates,
      isLoading: false,
      statusMessage: result.message,
    );
    state = next;
    return next;
  }

  Future<bool> openAppSettings() {
    return ref.read(locationServiceProvider).openAppSettings();
  }

  Future<bool> openLocationSettings() {
    return ref.read(locationServiceProvider).openLocationSettings();
  }
}

final locationControllerProvider =
    NotifierProvider<LocationController, LocationState>(
  LocationController.new,
);

