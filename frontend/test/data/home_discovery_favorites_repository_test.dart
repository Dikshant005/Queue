import 'dart:convert';
import 'dart:typed_data';
import 'package:dio/dio.dart';
import 'package:flowguard/core/network/dio_client.dart';
import 'package:flowguard/core/storage/token_storage.dart';
import 'package:flowguard/data/models/favorite_models.dart';
import 'package:flowguard/data/repositories/discovery_repository.dart';
import 'package:flowguard/data/repositories/favorites_repository.dart';
import 'package:flowguard/data/repositories/home_repository.dart';
import 'package:flutter_test/flutter_test.dart';

class _InMemoryTokenStorage implements TokenStorage {
  AuthTokens? _tokens;
  _InMemoryTokenStorage(this._tokens);

  @override
  Future<void> clearTokens() async => _tokens = null;
  @override
  Future<String?> readAccessToken() async => _tokens?.accessToken;
  @override
  Future<String?> readRefreshToken() async => _tokens?.refreshToken;
  @override
  Future<AuthTokens?> readTokens() async => _tokens;
  @override
  Future<void> saveTokens(AuthTokens tokens) async => _tokens = tokens;
}

class _MockAdapter implements HttpClientAdapter {
  final Future<ResponseBody> Function(
    RequestOptions options,
    Map<String, dynamic>? body,
  ) handler;

  _MockAdapter(this.handler);

  @override
  void close({bool force = false}) {}

  @override
  Future<ResponseBody> fetch(
    RequestOptions options,
    Stream<Uint8List>? requestStream,
    Future<void>? cancelFuture,
  ) async {
    Map<String, dynamic>? body;
    if (requestStream != null) {
      final bytes = await requestStream.expand((chunk) => chunk).toList();
      if (bytes.isNotEmpty) {
        final decoded = jsonDecode(utf8.decode(bytes));
        if (decoded is Map<String, dynamic>) body = decoded;
      }
    }
    return handler(options, body);
  }
}

ResponseBody _json(int statusCode, Map<String, dynamic> body) {
  return ResponseBody.fromString(
    jsonEncode(body),
    statusCode,
    headers: {Headers.contentTypeHeader: ['application/json']},
  );
}

void main() {
  group('Home, Discovery & Favorites Repositories', () {
    test('HomeRepository parses /home, /categories, and /businesses/nearby',
        () async {
      final capturedPaths = <String>[];
      late Map<String, dynamic> capturedNearbyQuery;

      final adapter = _MockAdapter((options, body) async {
        capturedPaths.add(options.path);
        if (options.path == '/home') {
          expect(options.queryParameters['latitude'], 29.968);
          expect(options.queryParameters['longitude'], 77.5552);
          return _json(200, {
            'data': {
              'customer': {
                'id': 'user-1',
                'fullName': 'Aarav Sharma',
                'firstName': 'Aarav',
              },
              'categories': [
                {'id': 'cat-1', 'name': 'Clinics', 'icon': 'medical'},
              ],
              'nearbyBusinesses': {
                'items': [
                  {
                    'business': {
                      'id': 'biz-1',
                      'name': 'City Care Clinic',
                      'description': 'Primary care',
                      'logo': null,
                    },
                    'branch': {
                      'id': 'br-1',
                      'name': 'Main Branch',
                      'address': '12 Park Rd',
                      'city': 'Dehradun',
                      'latitude': 30.3165,
                      'longitude': 78.0322,
                      'distanceKm': 1.45,
                    },
                    'rating': {'average': 4.7, 'reviewCount': 32},
                    'services': [
                      {
                        'id': 'svc-1',
                        'name': 'General Consultation',
                        'description': 'Doctor visit',
                        'price': 350,
                        'durationMinutes': 15,
                        'queueEnabled': true,
                        'appointmentEnabled': true,
                      },
                    ],
                    'activeQueueSessions': [
                      {
                        'id': 'qs-1',
                        'serviceId': 'svc-1',
                        'serviceName': 'General Consultation',
                        'status': 'open',
                        'startsAt': '2026-12-07T08:00:00.000Z',
                        'endsAt': '2026-12-07T18:00:00.000Z',
                        'currentTokenNumber': 4,
                        'lastTokenNumber': 9,
                      },
                    ],
                  },
                ],
                'pagination': {
                  'page': 1,
                  'limit': 20,
                  'radiusKm': 10,
                  'total': 1,
                  'totalPages': 1,
                  'hasNext': false,
                },
              },
              'activeQueue': {
                'id': 'qe-1',
                'entryType': 'WALK_IN',
                'status': 'WAITING',
                'tokenDisplay': 'A-009',
                'branch': {
                  'id': 'br-1',
                  'name': 'Main Branch',
                  'address': '12 Park Rd',
                  'city': 'Dehradun',
                  'business': {
                    'id': 'biz-1',
                    'name': 'City Care Clinic',
                    'logo': null,
                  },
                },
                'lane': {'id': 'lane-1', 'kind': 'VISIT', 'name': 'Front Desk'},
                'services': [],
                'token': {
                  'id': 'tok-1',
                  'tokenNumber': 9,
                  'tokenLetter': 'A',
                  'tokenDisplay': 'A-009',
                  'status': 'WAITING',
                },
              },
              'upcomingAppointment': {
                'id': 'apt-1',
                'bookingNumber': 'AP-100',
                'status': 'confirmed',
                'scheduledStart': '2026-12-08T10:30:00.000Z',
                'scheduledEnd': '2026-12-08T11:00:00.000Z',
                'totalPrice': 500,
                'totalDurationMinutes': 30,
                'branch': {
                  'id': 'br-1',
                  'name': 'Main Branch',
                  'address': '12 Park Rd',
                  'city': 'Dehradun',
                  'business': {
                    'id': 'biz-1',
                    'name': 'City Care Clinic',
                    'logo': null,
                  },
                },
                'services': [
                  {
                    'id': 'svc-2',
                    'appointmentServiceId': 'as-1',
                    'branchServiceId': 'bs-2',
                    'name': 'Dental Checkup',
                    'price': 500,
                    'durationMinutes': 30,
                  },
                ],
              },
              'unreadNotificationCount': 3,
            },
          });
        }
        if (options.path == '/categories') {
          return _json(200, {
            'data': [
              {'id': 'cat-1', 'name': 'Clinics', 'icon': 'medical'},
              {'id': 'cat-2', 'name': 'Salons', 'icon': 'cut'},
            ],
          });
        }
        if (options.path == '/businesses/nearby') {
          capturedNearbyQuery = options.queryParameters;
          return _json(200, {
            'data': {
              'items': [],
              'pagination': {
                'page': 2,
                'limit': 10,
                'radiusKm': 5,
                'total': 11,
                'totalPages': 2,
                'hasNext': false,
              },
            },
          });
        }
        return _json(404, {'status': 'NOT_FOUND'});
      });

      final client = DioClient(
        tokenStorage: _InMemoryTokenStorage(
          const AuthTokens(accessToken: 'acc', refreshToken: 'ref'),
        ),
        baseUrl: 'http://localhost:3000/api/v1',
        httpClientAdapter: adapter,
      );
      final repo = ApiHomeRepository(dio: client.dio);

      final home = await repo.getHome(latitude: 29.968, longitude: 77.5552);
      expect(home.customer.firstName, 'Aarav');
      expect(home.categories.single.name, 'Clinics');
      expect(home.nearbyBusinesses.items.single.business.name, 'City Care Clinic');
      expect(home.nearbyBusinesses.items.single.hasOpenQueueSession, isTrue);
      expect(home.activeQueue?.tokenDisplay, 'A-009');
      expect(home.upcomingAppointment?.bookingNumber, 'AP-100');
      expect(home.unreadNotificationCount, 3);

      final categories = await repo.getCategories();
      expect(categories.length, 2);

      final nearby = await repo.getNearbyBusinesses(
        latitude: 29.968,
        longitude: 77.5552,
        radiusKm: 5,
        page: 2,
        limit: 10,
      );
      expect(capturedNearbyQuery['latitude'], 29.968);
      expect(capturedNearbyQuery['longitude'], 77.5552);
      expect(capturedNearbyQuery['page'], 2);
      expect(nearby.pagination.total, 11);
      expect(capturedPaths, ['/home', '/categories', '/businesses/nearby']);
    });

    test('DiscoveryRepository handles search, category, details, branches, services, reviews',
        () async {
      late Map<String, dynamic> searchParams;

      final adapter = _MockAdapter((options, body) async {
        if (options.path == '/search') {
          searchParams = options.queryParameters;
          return _json(200, {
            'data': {
              'businesses': {
                'items': [
                  {
                    'id': 'biz-1',
                    'name': 'Apex Dental',
                    'description': 'Dental care',
                    'logo': null,
                    'categories': [
                      {'id': 'cat-1', 'name': 'Clinics', 'icon': null},
                    ],
                    'nearestBranch': {
                      'id': 'br-1',
                      'name': 'Main',
                      'city': 'Dehradun',
                      'distanceKm': 2.1,
                    },
                  },
                ],
                'pagination': {
                  'page': 1,
                  'limit': 20,
                  'total': 1,
                  'totalPages': 1,
                  'hasNext': false,
                },
              },
              'services': {
                'items': [
                  {
                    'service': {
                      'id': 'svc-1',
                      'name': 'Cleaning',
                      'description': 'Teeth cleaning',
                    },
                    'business': {
                      'id': 'biz-1',
                      'name': 'Apex Dental',
                      'description': null,
                      'logo': null,
                    },
                    'branch': {
                      'id': 'br-1',
                      'name': 'Main',
                      'address': '10 Rajpur Rd',
                      'city': 'Dehradun',
                      'distanceKm': 2.1,
                    },
                    'price': 600,
                    'durationMinutes': 30,
                    'queueEnabled': true,
                    'appointmentEnabled': true,
                  },
                ],
                'pagination': {
                  'page': 1,
                  'limit': 20,
                  'total': 1,
                  'totalPages': 1,
                  'hasNext': false,
                },
              },
            },
          });
        }
        if (options.path == '/categories/cat-1/businesses') {
          return _json(200, {
            'data': {
              'items': [
                {
                  'id': 'biz-1',
                  'name': 'Apex Dental',
                  'description': 'Dental',
                  'logo': null,
                  'categories': [],
                  'rating': {'average': 4.5, 'reviewCount': 8},
                  'branches': [
                    {
                      'id': 'br-1',
                      'name': 'Main',
                      'address': '10 Rajpur Rd',
                      'city': 'Dehradun',
                      'latitude': 30.32,
                      'longitude': 78.04,
                      'phone': '9876543210',
                    },
                  ],
                },
              ],
              'pagination': {
                'page': 1,
                'limit': 20,
                'total': 1,
                'totalPages': 1,
                'hasNext': false,
              },
            },
          });
        }
        if (options.path == '/businesses/biz-1') {
          return _json(200, {
            'data': {
              'id': 'biz-1',
              'name': 'Apex Dental',
              'description': 'Trusted clinic',
              'logo': null,
              'categories': [],
              'rating': {'average': 4.5, 'reviewCount': 8},
              'branches': [
                {
                  'id': 'br-1',
                  'name': 'Main',
                  'address': '10 Rajpur Rd',
                  'city': 'Dehradun',
                  'latitude': 30.32,
                  'longitude': 78.04,
                  'phone': '9876543210',
                },
              ],
            },
          });
        }
        if (options.path == '/businesses/biz-1/branches') {
          return _json(200, {
            'data': {
              'business': {'id': 'biz-1', 'name': 'Apex Dental'},
              'items': [
                {
                  'id': 'br-1',
                  'name': 'Main',
                  'address': '10 Rajpur Rd',
                  'city': 'Dehradun',
                  'latitude': 30.32,
                  'longitude': 78.04,
                  'phone': '9876543210',
                },
              ],
              'pagination': {
                'page': 1,
                'limit': 20,
                'total': 1,
                'totalPages': 1,
                'hasNext': false,
              },
            },
          });
        }
        if (options.path == '/branches/br-1/services') {
          return _json(200, {
            'data': {
              'items': [
                {
                  'id': 'svc-1',
                  'name': 'Cleaning',
                  'description': 'Teeth cleaning',
                  'price': 600,
                  'durationMinutes': 30,
                  'queueEnabled': true,
                  'appointmentEnabled': false,
                },
              ],
              'pagination': {
                'page': 1,
                'limit': 20,
                'total': 1,
                'totalPages': 1,
                'hasNext': false,
              },
            },
          });
        }
        if (options.path == '/businesses/biz-1/reviews') {
          return _json(200, {
            'data': {
              'summary': {
                'average': 5.0,
                'reviewCount': 1,
                'distribution': {'1': 0, '2': 0, '3': 0, '4': 0, '5': 1},
              },
              'items': [
                {
                  'id': 'rev-1',
                  'rating': 5,
                  'comment': 'Great care',
                  'tags': ['Cleanliness'],
                  'createdAt': '2026-12-01T10:00:00.000Z',
                  'customer': {'fullName': 'Riya', 'avatarUrl': null},
                  'branch': {'id': 'br-1', 'name': 'Main'},
                  'service': {'id': 'svc-1', 'name': 'Cleaning'},
                  'businessResponse': null,
                },
              ],
              'pagination': {
                'page': 1,
                'limit': 20,
                'total': 1,
                'totalPages': 1,
                'hasNext': false,
              },
            },
          });
        }
        return _json(404, {'status': 'NOT_FOUND'});
      });

      final client = DioClient(
        tokenStorage: _InMemoryTokenStorage(null),
        baseUrl: 'http://localhost:3000/api/v1',
        httpClientAdapter: adapter,
      );
      final repo = ApiDiscoveryRepository(dio: client.dio);

      final search = await repo.search(query: 'Apex', categoryId: 'cat-1');
      expect(searchParams['q'], 'Apex');
      expect(searchParams['categoryId'], 'cat-1');
      expect(searchParams.containsKey('sort'), isFalse);
      expect(searchParams.containsKey('minRating'), isFalse);
      expect(search.businesses.single.name, 'Apex Dental');
      expect(search.services.single.price, 600);

      final catBusinesses =
          await repo.getCategoryBusinesses(categoryId: 'cat-1');
      expect(catBusinesses.items.single.rating.average, 4.5);

      final biz = await repo.getBusinessDetails('biz-1');
      expect(biz.branches.single.id, 'br-1');

      final branches = await repo.getBusinessBranches(businessId: 'biz-1');
      expect(branches.items.single.name, 'Main');

      final services = await repo.getBranchServices(branchId: 'br-1');
      expect(services.items.single.queueEnabled, isTrue);
      expect(services.items.single.appointmentEnabled, isFalse);

      final reviews = await repo.getBusinessReviews(businessId: 'biz-1');
      expect(reviews.items.single.customerName, 'Riya');
      expect(reviews.summary.distribution[5], 1);
    });

    test('FavoritesRepository handles list, add, check, and delete by favoriteId',
        () async {
      String? deletedPath;

      final adapter = _MockAdapter((options, body) async {
        if (options.method == 'GET' && options.path == '/favorites') {
          return _json(200, {
            'data': {
              'items': [
                {
                  'id': 'fav-rec-1',
                  'type': 'business',
                  'targetId': 'biz-1',
                  'createdAt': '2026-12-01T10:00:00.000Z',
                  'business': {
                    'id': 'biz-1',
                    'name': 'Apex Dental',
                    'description': null,
                    'logo': null,
                    'branches': [
                      {
                        'id': 'br-1',
                        'name': 'Main',
                        'address': '10 Rajpur Rd',
                        'city': 'Dehradun',
                      },
                    ],
                  },
                  'service': null,
                },
              ],
              'pagination': {
                'page': 1,
                'limit': 20,
                'total': 1,
                'totalPages': 1,
                'hasNext': false,
              },
            },
          });
        }
        if (options.method == 'POST' && options.path == '/favorites') {
          expect(body, {'type': 'service', 'targetId': 'svc-1'});
          return _json(201, {
            'data': {
              'id': 'fav-rec-2',
              'type': 'service',
              'targetId': 'svc-1',
              'createdAt': '2026-12-01T10:05:00.000Z',
              'business': null,
              'service': {
                'id': 'svc-1',
                'name': 'Cleaning',
                'description': null,
                'business': {'id': 'biz-1', 'name': 'Apex Dental', 'logo': null},
                'branches': [
                  {
                    'id': 'br-1',
                    'name': 'Main',
                    'address': '10 Rajpur Rd',
                    'city': 'Dehradun',
                    'price': 600,
                    'durationMinutes': 30,
                    'queueEnabled': true,
                    'appointmentEnabled': true,
                  },
                ],
              },
            },
          });
        }
        if (options.method == 'GET' && options.path == '/favorites/check') {
          return _json(200, {
            'data': {'isFavorited': true},
          });
        }
        if (options.method == 'DELETE') {
          deletedPath = options.path;
          return ResponseBody.fromString('', 204);
        }
        return _json(404, {'status': 'NOT_FOUND'});
      });

      final client = DioClient(
        tokenStorage: _InMemoryTokenStorage(
          const AuthTokens(accessToken: 'acc', refreshToken: 'ref'),
        ),
        baseUrl: 'http://localhost:3000/api/v1',
        httpClientAdapter: adapter,
      );
      final repo = ApiFavoritesRepository(dio: client.dio);

      final list = await repo.listFavorites(type: FavoriteType.business);
      expect(list.items.single.id, 'fav-rec-1');
      expect(list.items.single.targetId, 'biz-1');

      final added = await repo.addFavorite(
        type: FavoriteType.service,
        targetId: 'svc-1',
      );
      expect(added.id, 'fav-rec-2');
      expect(added.service?.name, 'Cleaning');

      expect(
        await repo.checkFavorite(type: FavoriteType.business, targetId: 'biz-1'),
        isTrue,
      );

      await repo.deleteFavorite('fav-rec-1');
      expect(deletedPath, '/favorites/fav-rec-1');
    });
  });
}
