import 'package:dio/dio.dart';
import '../../core/network/api_request_helper.dart';
import '../models/home_models.dart';
import '../models/queue_models.dart';

abstract class QueueRepository {
  Future<BranchQueueInfoDto> getBranchQueueInfo(String branchId);

  Future<SubmitQueueEntryResponseDto> submitQueueEntry({
    required String branchId,
    required List<String> branchServiceIds,
    required String idempotencyKey,
  });

  Future<List<CustomerQueueEntryDto>> getActiveQueueEntries();

  Future<CustomerQueueEntryDto> getQueueEntryDetail(String entryId);

  Future<PaginatedQueueHistoryDto> getQueueHistory({
    int page = 1,
    int limit = 20,
  });

  Future<QueueCancellationResultDto> cancelQueueEntry({
    required String entryId,
    String? reason,
  });
}

class ApiQueueRepository implements QueueRepository {
  final Dio _dio;

  const ApiQueueRepository({required this._dio});

  @override
  Future<BranchQueueInfoDto> getBranchQueueInfo(String branchId) {
    return runApiCall(() async {
      final response = await _dio.get<Map<String, dynamic>>(
        '/branches/$branchId/queue',
      );
      return BranchQueueInfoDto.fromJson(extractDataMap(response));
    });
  }

  @override
  Future<SubmitQueueEntryResponseDto> submitQueueEntry({
    required String branchId,
    required List<String> branchServiceIds,
    required String idempotencyKey,
  }) {
    return runApiCall(() async {
      final response = await _dio.post<Map<String, dynamic>>(
        '/branches/$branchId/queue/entries',
        data: {
          'branchServiceIds': branchServiceIds,
          'idempotencyKey': idempotencyKey,
        },
      );
      return SubmitQueueEntryResponseDto.fromJson(
        extractDataMap(response),
        wasReplayed: response.statusCode == 200,
      );
    });
  }

  @override
  Future<List<CustomerQueueEntryDto>> getActiveQueueEntries() {
    return runApiCall(() async {
      final response =
          await _dio.get<Map<String, dynamic>>('/queues/me/active');
      final data = extractDataMap(response);
      return asJsonMapList(data['items'])
          .map(CustomerQueueEntryDto.fromJson)
          .toList();
    });
  }

  @override
  Future<CustomerQueueEntryDto> getQueueEntryDetail(String entryId) {
    return runApiCall(() async {
      final response = await _dio.get<Map<String, dynamic>>(
        '/queue/entries/$entryId',
      );
      return CustomerQueueEntryDto.fromJson(extractDataMap(response));
    });
  }

  @override
  Future<PaginatedQueueHistoryDto> getQueueHistory({
    int page = 1,
    int limit = 20,
  }) {
    return runApiCall(() async {
      final response = await _dio.get<Map<String, dynamic>>(
        '/queues/me/history',
        queryParameters: {'page': page, 'limit': limit},
      );
      return PaginatedQueueHistoryDto.fromJson(extractDataMap(response));
    });
  }

  @override
  Future<QueueCancellationResultDto> cancelQueueEntry({
    required String entryId,
    String? reason,
  }) {
    return runApiCall(() async {
      final trimmedReason = reason?.trim();
      final response = await _dio.post<Map<String, dynamic>>(
        '/queue/entries/$entryId/cancel',
        data: (trimmedReason != null && trimmedReason.isNotEmpty)
            ? {'reason': trimmedReason}
            : const <String, dynamic>{},
      );
      return QueueCancellationResultDto.fromJson(extractDataMap(response));
    });
  }
}
