import 'package:geolocator/geolocator.dart';

enum AppLocationPermission {
  unknown,
  granted,
  denied,
  deniedForever,
  serviceDisabled,
}

class Coordinates {
  final double latitude;
  final double longitude;

  const Coordinates({
    required this.latitude,
    required this.longitude,
  });

  @override
  bool operator ==(Object other) {
    return identical(this, other) ||
        other is Coordinates &&
            latitude == other.latitude &&
            longitude == other.longitude;
  }

  @override
  int get hashCode => Object.hash(latitude, longitude);
}

class LocationFetchResult {
  final AppLocationPermission permission;
  final Coordinates? coordinates;
  final String? message;

  const LocationFetchResult({
    required this.permission,
    this.coordinates,
    this.message,
  });
}

/// Abstracts platform location checks and GPS retrieval for testability.
abstract class LocationService {
  Future<LocationFetchResult> getCurrentLocationIfPermitted();
  Future<LocationFetchResult> requestAndGetLocation();
  Future<bool> openAppSettings();
  Future<bool> openLocationSettings();
}

/// Geolocator-backed implementation of [LocationService].
class GeolocatorLocationService implements LocationService {
  const GeolocatorLocationService();

  @override
  Future<LocationFetchResult> getCurrentLocationIfPermitted() async {
    try {
      final serviceEnabled = await Geolocator.isLocationServiceEnabled();
      if (!serviceEnabled) {
        return const LocationFetchResult(
          permission: AppLocationPermission.serviceDisabled,
          message: 'Location services are turned off.',
        );
      }

      final permission = await Geolocator.checkPermission();
      return await _resolveFromPermission(permission);
    } catch (_) {
      return const LocationFetchResult(
        permission: AppLocationPermission.denied,
        message: 'Unable to determine current location.',
      );
    }
  }

  @override
  Future<LocationFetchResult> requestAndGetLocation() async {
    try {
      final serviceEnabled = await Geolocator.isLocationServiceEnabled();
      if (!serviceEnabled) {
        return const LocationFetchResult(
          permission: AppLocationPermission.serviceDisabled,
          message: 'Please enable device location services.',
        );
      }

      var permission = await Geolocator.checkPermission();
      if (permission == LocationPermission.denied) {
        permission = await Geolocator.requestPermission();
      }

      return await _resolveFromPermission(permission);
    } catch (_) {
      return const LocationFetchResult(
        permission: AppLocationPermission.denied,
        message: 'Unable to obtain location permission.',
      );
    }
  }

  Future<LocationFetchResult> _resolveFromPermission(
    LocationPermission permission,
  ) async {
    switch (permission) {
      case LocationPermission.always:
      case LocationPermission.whileInUse:
        try {
          final position = await Geolocator.getCurrentPosition(
            locationSettings: const LocationSettings(
              accuracy: LocationAccuracy.medium,
              timeLimit: Duration(seconds: 10),
            ),
          );
          return LocationFetchResult(
            permission: AppLocationPermission.granted,
            coordinates: Coordinates(
              latitude: position.latitude,
              longitude: position.longitude,
            ),
          );
        } catch (_) {
          final lastKnown = await Geolocator.getLastKnownPosition();
          if (lastKnown != null) {
            return LocationFetchResult(
              permission: AppLocationPermission.granted,
              coordinates: Coordinates(
                latitude: lastKnown.latitude,
                longitude: lastKnown.longitude,
              ),
            );
          }
          return const LocationFetchResult(
            permission: AppLocationPermission.granted,
            message: 'Location permission granted, waiting for GPS fix.',
          );
        }
      case LocationPermission.denied:
      case LocationPermission.unableToDetermine:
        return const LocationFetchResult(
          permission: AppLocationPermission.denied,
          message: 'Location permission denied.',
        );
      case LocationPermission.deniedForever:
        return const LocationFetchResult(
          permission: AppLocationPermission.deniedForever,
          message:
              'Location permission permanently denied. Enable it in app settings.',
        );
    }
  }

  @override
  Future<bool> openAppSettings() => Geolocator.openAppSettings();

  @override
  Future<bool> openLocationSettings() => Geolocator.openLocationSettings();
}
