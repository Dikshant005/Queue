import 'home_models.dart';

DateTime? _parseUtcDateTime(dynamic raw) {
  if (raw == null) return null;
  if (raw is DateTime) return raw.toUtc();
  if (raw is String && raw.trim().isNotEmpty) {
    return DateTime.tryParse(raw.trim())?.toUtc();
  }
  return null;
}

String? _nonEmptyString(dynamic raw) {
  final value = raw?.toString().trim();
  if (value == null || value.isEmpty) return null;
  return value;
}

/// Review origin entity kind returned by `/api/v1/reviews*`.
enum ReviewSourceType {
  appointment('APPOINTMENT'),
  queueEntry('QUEUE_ENTRY');

  final String apiValue;
  const ReviewSourceType(this.apiValue);

  static ReviewSourceType fromApi(String? raw) {
    final normalized = raw?.trim().toUpperCase();
    for (final value in ReviewSourceType.values) {
      if (value.apiValue == normalized) return value;
    }
    return ReviewSourceType.queueEntry;
  }

  String get displayLabel {
    switch (this) {
      case ReviewSourceType.appointment:
        return 'Appointment';
      case ReviewSourceType.queueEntry:
        return 'Queue Visit';
    }
  }
}

/// Moderation state exposed on customer review objects.
enum ReviewModerationStatus {
  published('PUBLISHED'),
  flagged('FLAGGED'),
  hidden('HIDDEN');

  final String apiValue;
  const ReviewModerationStatus(this.apiValue);

  static ReviewModerationStatus fromApi(String? raw) {
    final normalized = raw?.trim().toUpperCase();
    for (final value in ReviewModerationStatus.values) {
      if (value.apiValue == normalized) return value;
    }
    return ReviewModerationStatus.published;
  }

  String get displayLabel {
    switch (this) {
      case ReviewModerationStatus.published:
        return 'Published';
      case ReviewModerationStatus.flagged:
        return 'Under Review';
      case ReviewModerationStatus.hidden:
        return 'Hidden';
    }
  }
}

class ReviewBranchRefDto {
  final String id;
  final String name;
  final String? city;

  const ReviewBranchRefDto({
    required this.id,
    required this.name,
    this.city,
  });

  factory ReviewBranchRefDto.fromJson(Map<String, dynamic> json) {
    return ReviewBranchRefDto(
      id: json['id']?.toString() ?? '',
      name: json['name']?.toString() ?? '',
      city: _nonEmptyString(json['city']),
    );
  }
}

class ReviewServiceRefDto {
  final String id;
  final String name;

  const ReviewServiceRefDto({
    required this.id,
    required this.name,
  });

  factory ReviewServiceRefDto.fromJson(Map<String, dynamic> json) {
    return ReviewServiceRefDto(
      id: json['id']?.toString() ?? '',
      name: json['name']?.toString() ?? '',
    );
  }
}

class ReviewBusinessResponseDto {
  final String text;
  final DateTime? createdAt;
  final DateTime? updatedAt;

  const ReviewBusinessResponseDto({
    required this.text,
    this.createdAt,
    this.updatedAt,
  });

  factory ReviewBusinessResponseDto.fromJson(Map<String, dynamic> json) {
    return ReviewBusinessResponseDto(
      text: json['text']?.toString() ?? '',
      createdAt: _parseUtcDateTime(json['createdAt']),
      updatedAt: _parseUtcDateTime(json['updatedAt']),
    );
  }
}

class CustomerReviewDto {
  final String id;
  final ReviewSourceType sourceType;
  final String? appointmentId;
  final String? queueEntryId;
  final String? queueTokenId;
  final int rating;
  final String? comment;
  final List<String> tags;
  final ReviewModerationStatus moderationStatus;
  final BusinessSummaryDto business;
  final ReviewBranchRefDto branch;
  final ReviewServiceRefDto? service;
  final ReviewBusinessResponseDto? businessResponse;
  final DateTime createdAt;
  final DateTime updatedAt;

  const CustomerReviewDto({
    required this.id,
    required this.sourceType,
    this.appointmentId,
    this.queueEntryId,
    this.queueTokenId,
    required this.rating,
    this.comment,
    required this.tags,
    required this.moderationStatus,
    required this.business,
    required this.branch,
    this.service,
    this.businessResponse,
    required this.createdAt,
    required this.updatedAt,
  });

  factory CustomerReviewDto.fromJson(Map<String, dynamic> json) {
    final rawService = json['service'];
    final rawResponse = json['businessResponse'];
    final rawTags = json['tags'];

    return CustomerReviewDto(
      id: json['id']?.toString() ?? '',
      sourceType: ReviewSourceType.fromApi(json['sourceType']?.toString()),
      appointmentId: _nonEmptyString(json['appointmentId']),
      queueEntryId: _nonEmptyString(json['queueEntryId']),
      queueTokenId: _nonEmptyString(json['queueTokenId']),
      rating: asInt(json['rating'], fallback: 5),
      comment: _nonEmptyString(json['comment']),
      tags: rawTags is List
          ? rawTags
              .map((tag) => tag.toString().trim())
              .where((tag) => tag.isNotEmpty)
              .toList()
          : const [],
      moderationStatus:
          ReviewModerationStatus.fromApi(json['moderationStatus']?.toString()),
      business: BusinessSummaryDto.fromJson(asJsonMap(json['business'])),
      branch: ReviewBranchRefDto.fromJson(asJsonMap(json['branch'])),
      service: rawService is Map
          ? ReviewServiceRefDto.fromJson(asJsonMap(rawService))
          : null,
      businessResponse: rawResponse is Map
          ? ReviewBusinessResponseDto.fromJson(asJsonMap(rawResponse))
          : null,
      createdAt:
          _parseUtcDateTime(json['createdAt']) ?? DateTime.now().toUtc(),
      updatedAt:
          _parseUtcDateTime(json['updatedAt']) ?? DateTime.now().toUtc(),
    );
  }
}

class PaginatedCustomerReviewsDto {
  final List<CustomerReviewDto> items;
  final PaginationMeta pagination;

  const PaginatedCustomerReviewsDto({
    required this.items,
    required this.pagination,
  });

  factory PaginatedCustomerReviewsDto.fromJson(Map<String, dynamic> json) {
    return PaginatedCustomerReviewsDto(
      items: asJsonMapList(json['items'])
          .map(CustomerReviewDto.fromJson)
          .toList(),
      pagination: PaginationMeta.fromJson(asJsonMap(json['pagination'])),
    );
  }
}

class ReviewReportResultDto {
  final String reportId;
  final String reviewId;
  final ReviewModerationStatus moderationStatus;

  const ReviewReportResultDto({
    required this.reportId,
    required this.reviewId,
    required this.moderationStatus,
  });

  factory ReviewReportResultDto.fromJson(Map<String, dynamic> json) {
    return ReviewReportResultDto(
      reportId: json['reportId']?.toString() ?? '',
      reviewId: json['reviewId']?.toString() ?? '',
      moderationStatus:
          ReviewModerationStatus.fromApi(json['moderationStatus']?.toString()),
    );
  }
}

class DeleteReviewResultDto {
  final String id;
  final DateTime? deletedAt;

  const DeleteReviewResultDto({
    required this.id,
    this.deletedAt,
  });

  factory DeleteReviewResultDto.fromJson(Map<String, dynamic> json) {
    return DeleteReviewResultDto(
      id: json['id']?.toString() ?? '',
      deletedAt: _parseUtcDateTime(json['deletedAt']),
    );
  }
}
