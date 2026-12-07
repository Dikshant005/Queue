import 'home_models.dart';

enum FavoriteType {
  business,
  service;

  String get apiValue => name;

  static FavoriteType fromApi(String? value) {
    return value == 'service' ? FavoriteType.service : FavoriteType.business;
  }
}

class FavoriteBranchRefDto {
  final String id;
  final String name;
  final String address;
  final String? city;

  const FavoriteBranchRefDto({
    required this.id,
    required this.name,
    required this.address,
    this.city,
  });

  factory FavoriteBranchRefDto.fromJson(Map<String, dynamic> json) {
    return FavoriteBranchRefDto(
      id: json['id']?.toString() ?? '',
      name: json['name']?.toString() ?? '',
      address: json['address']?.toString() ?? '',
      city: json['city']?.toString(),
    );
  }
}

class FavoriteBusinessDto {
  final String id;
  final String name;
  final String? description;
  final String? logo;
  final List<FavoriteBranchRefDto> branches;

  const FavoriteBusinessDto({
    required this.id,
    required this.name,
    this.description,
    this.logo,
    required this.branches,
  });

  factory FavoriteBusinessDto.fromJson(Map<String, dynamic> json) {
    return FavoriteBusinessDto(
      id: json['id']?.toString() ?? '',
      name: json['name']?.toString() ?? '',
      description: json['description']?.toString(),
      logo: json['logo']?.toString(),
      branches: asJsonMapList(json['branches'])
          .map(FavoriteBranchRefDto.fromJson)
          .toList(),
    );
  }
}

class FavoriteServiceBranchDto {
  final String id;
  final String name;
  final String address;
  final String? city;
  final double price;
  final int durationMinutes;
  final bool queueEnabled;
  final bool appointmentEnabled;

  const FavoriteServiceBranchDto({
    required this.id,
    required this.name,
    required this.address,
    this.city,
    required this.price,
    required this.durationMinutes,
    required this.queueEnabled,
    required this.appointmentEnabled,
  });

  factory FavoriteServiceBranchDto.fromJson(Map<String, dynamic> json) {
    return FavoriteServiceBranchDto(
      id: json['id']?.toString() ?? '',
      name: json['name']?.toString() ?? '',
      address: json['address']?.toString() ?? '',
      city: json['city']?.toString(),
      price: asNullableDouble(json['price']) ?? 0,
      durationMinutes: asInt(json['durationMinutes']),
      queueEnabled: json['queueEnabled'] == true,
      appointmentEnabled: json['appointmentEnabled'] == true,
    );
  }
}

class FavoriteServiceDto {
  final String id;
  final String name;
  final String? description;
  final BusinessSummaryDto business;
  final List<FavoriteServiceBranchDto> branches;

  const FavoriteServiceDto({
    required this.id,
    required this.name,
    this.description,
    required this.business,
    required this.branches,
  });

  factory FavoriteServiceDto.fromJson(Map<String, dynamic> json) {
    return FavoriteServiceDto(
      id: json['id']?.toString() ?? '',
      name: json['name']?.toString() ?? '',
      description: json['description']?.toString(),
      business: BusinessSummaryDto.fromJson(asJsonMap(json['business'])),
      branches: asJsonMapList(json['branches'])
          .map(FavoriteServiceBranchDto.fromJson)
          .toList(),
    );
  }
}

class FavoriteItemDto {
  final String id;
  final FavoriteType type;
  final String targetId;
  final DateTime? createdAt;
  final FavoriteBusinessDto? business;
  final FavoriteServiceDto? service;

  const FavoriteItemDto({
    required this.id,
    required this.type,
    required this.targetId,
    this.createdAt,
    this.business,
    this.service,
  });

  factory FavoriteItemDto.fromJson(Map<String, dynamic> json) {
    final businessRaw = json['business'];
    final serviceRaw = json['service'];
    return FavoriteItemDto(
      id: json['id']?.toString() ?? '',
      type: FavoriteType.fromApi(json['type']?.toString()),
      targetId: json['targetId']?.toString() ?? '',
      createdAt: DateTime.tryParse(json['createdAt']?.toString() ?? ''),
      business: businessRaw is Map
          ? FavoriteBusinessDto.fromJson(asJsonMap(businessRaw))
          : null,
      service: serviceRaw is Map
          ? FavoriteServiceDto.fromJson(asJsonMap(serviceRaw))
          : null,
    );
  }
}

class PaginatedFavoritesDto {
  final List<FavoriteItemDto> items;
  final PaginationMeta pagination;

  const PaginatedFavoritesDto({
    required this.items,
    required this.pagination,
  });

  factory PaginatedFavoritesDto.fromJson(Map<String, dynamic> json) {
    return PaginatedFavoritesDto(
      items: asJsonMapList(json['items'])
          .map(FavoriteItemDto.fromJson)
          .toList(),
      pagination: PaginationMeta.fromJson(asJsonMap(json['pagination'])),
    );
  }
}
