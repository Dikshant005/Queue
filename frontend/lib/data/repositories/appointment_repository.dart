import 'package:dio/dio.dart';
import '../../core/network/api_request_helper.dart';
import '../models/appointment_models.dart';
import '../models/home_models.dart';

abstract class AppointmentRepository {
  Future<AppointmentAvailabilityDto> getAvailableSlots({
    required String branchId,
    required String date,
    required List<String> branchServiceIds,
  });

  Future<BookAppointmentResponseDto> bookAppointment({
    required String branchId,
    required List<String> branchServiceIds,
    required String scheduledStartIso,
    String? idempotencyKey,
  });

  Future<UpcomingAppointmentSummaryDto?> getUpcomingAppointment();

  Future<PaginatedAppointmentsDto> getMyAppointments({
    int page = 1,
    int limit = 20,
  });

  Future<PaginatedAppointmentsDto> getMyAppointmentHistory({
    int page = 1,
    int limit = 20,
  });

  Future<CustomerAppointmentDto> getAppointmentDetail(String appointmentId);

  Future<CustomerAppointmentDto> cancelAppointment({
    required String appointmentId,
    String? reason,
    String? notes,
  });

  Future<CustomerAppointmentDto> rescheduleAppointment({
    required String appointmentId,
    required String scheduledStartIso,
  });
}

class ApiAppointmentRepository implements AppointmentRepository {
  final Dio _dio;

  const ApiAppointmentRepository({required this._dio});

  @override
  Future<AppointmentAvailabilityDto> getAvailableSlots({
    required String branchId,
    required String date,
    required List<String> branchServiceIds,
  }) {
    return runApiCall(() async {
      final response = await _dio.get<Map<String, dynamic>>(
        '/branches/$branchId/appointment-slots',
        queryParameters: {
          'date': date,
          'branchServiceIds': branchServiceIds.join(','),
        },
      );
      return AppointmentAvailabilityDto.fromJson(extractDataMap(response));
    });
  }

  @override
  Future<BookAppointmentResponseDto> bookAppointment({
    required String branchId,
    required List<String> branchServiceIds,
    required String scheduledStartIso,
    String? idempotencyKey,
  }) {
    return runApiCall(() async {
      final trimmedKey = idempotencyKey?.trim();
      final response = await _dio.post<Map<String, dynamic>>(
        '/branches/$branchId/appointments',
        data: {
          'branchServiceIds': branchServiceIds,
          'scheduledStart': scheduledStartIso,
          if (trimmedKey != null && trimmedKey.isNotEmpty)
            'idempotencyKey': trimmedKey,
        },
      );
      return BookAppointmentResponseDto(
        appointment: CustomerAppointmentDto.fromJson(extractDataMap(response)),
        wasReplayed: response.statusCode == 200,
      );
    });
  }

  @override
  Future<UpcomingAppointmentSummaryDto?> getUpcomingAppointment() {
    return runApiCall(() async {
      final response =
          await _dio.get<Map<String, dynamic>>('/appointments/me/upcoming');
      final root = asJsonMap(response.data);
      final rawData = root['data'];
      if (rawData == null) return null;
      if (rawData is Map) {
        return UpcomingAppointmentSummaryDto.fromJson(asJsonMap(rawData));
      }
      return null;
    });
  }

  @override
  Future<PaginatedAppointmentsDto> getMyAppointments({
    int page = 1,
    int limit = 20,
  }) {
    return runApiCall(() async {
      final response = await _dio.get<Map<String, dynamic>>(
        '/appointments/me',
        queryParameters: {'page': page, 'limit': limit},
      );
      return PaginatedAppointmentsDto.fromJson(extractDataMap(response));
    });
  }

  @override
  Future<PaginatedAppointmentsDto> getMyAppointmentHistory({
    int page = 1,
    int limit = 20,
  }) {
    return runApiCall(() async {
      final response = await _dio.get<Map<String, dynamic>>(
        '/appointments/me/history',
        queryParameters: {'page': page, 'limit': limit},
      );
      return PaginatedAppointmentsDto.fromJson(extractDataMap(response));
    });
  }

  @override
  Future<CustomerAppointmentDto> getAppointmentDetail(String appointmentId) {
    return runApiCall(() async {
      final response = await _dio.get<Map<String, dynamic>>(
        '/appointments/$appointmentId',
      );
      return CustomerAppointmentDto.fromJson(extractDataMap(response));
    });
  }

  @override
  Future<CustomerAppointmentDto> cancelAppointment({
    required String appointmentId,
    String? reason,
    String? notes,
  }) {
    return runApiCall(() async {
      final trimmedReason = reason?.trim();
      final trimmedNotes = notes?.trim();
      final response = await _dio.post<Map<String, dynamic>>(
        '/appointments/$appointmentId/cancel',
        data: {
          if (trimmedReason != null && trimmedReason.isNotEmpty)
            'reason': trimmedReason,
          if (trimmedNotes != null && trimmedNotes.isNotEmpty)
            'notes': trimmedNotes,
        },
      );
      return CustomerAppointmentDto.fromJson(extractDataMap(response));
    });
  }

  @override
  Future<CustomerAppointmentDto> rescheduleAppointment({
    required String appointmentId,
    required String scheduledStartIso,
  }) {
    return runApiCall(() async {
      final response = await _dio.post<Map<String, dynamic>>(
        '/appointments/$appointmentId/reschedule',
        data: {'scheduledStart': scheduledStartIso},
      );
      return CustomerAppointmentDto.fromJson(extractDataMap(response));
    });
  }
}
