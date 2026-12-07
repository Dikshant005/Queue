import 'dart:async';
import 'package:flowguard/constant/text_constants.dart';
import 'package:flowguard/core/location/location_service.dart';
import 'package:flowguard/core/network/api_exception.dart';
import 'package:flowguard/core/providers/core_providers.dart';
import 'package:flowguard/core/storage/token_storage.dart';
import 'package:flowguard/data/models/appointment_models.dart';
import 'package:flowguard/data/models/auth_models.dart';
import 'package:flowguard/data/models/discovery_models.dart';
import 'package:flowguard/data/models/home_models.dart';
import 'package:flowguard/data/repositories/appointment_repository.dart';
import 'package:flowguard/data/repositories/auth_repository.dart';
import 'package:flowguard/data/repositories/discovery_repository.dart';
import 'package:flowguard/data/repositories/home_repository.dart';
import 'package:flowguard/presentation/appointment_details_screen/appointment_details_screen.dart';
import 'package:flowguard/presentation/my_appointments_screen/my_appointments_screen.dart';
import 'package:flowguard/presentation/auth_screens/providers/auth_provider.dart';
import 'package:flowguard/presentation/book_appointment_screen/book_appointment_screen.dart';
import 'package:flowguard/presentation/book_appointment_screen/providers/appointment_provider.dart';
import 'package:flowguard/presentation/cancel_appointment_screen/cancel_appointment_screen.dart';
import 'package:flowguard/presentation/home_screen/home_screen.dart';
import 'package:flowguard/presentation/reschedule_appointment_screen/reschedule_appointment_screen.dart';
import 'package:flowguard/presentation/select_services_screen/select_services_screen.dart';
import 'package:flutter/material.dart';
import 'package:flutter_riverpod/flutter_riverpod.dart';
import 'package:flutter_test/flutter_test.dart';

class _ApptTestAuthRepo implements AuthRepository {
  final AuthUser user = const AuthUser(
    id: 'user-1',
    fullName: 'Aarav Sharma',
    phone: '9876543210',
  );

  @override
  Future<AuthUser> getMe() async => user;
  @override
  Future<void> logout() async {}
  @override
  Future<AuthTokens> refreshSession(String refreshToken) async =>
      const AuthTokens(accessToken: 'acc', refreshToken: 'ref');
  @override
  Future<AuthUser?> restoreSession() async => user;
  @override
  Future<OtpSendResponse> sendLoginOtp({required String phone}) async =>
      OtpSendResponse(requestId: 'r1', expiresAt: DateTime.now());
  @override
  Future<OtpSendResponse> sendSignupOtp({
    required String fullName,
    required String phone,
  }) async =>
      OtpSendResponse(requestId: 'r1', expiresAt: DateTime.now());
  @override
  Future<VerifyOtpResponse> verifyOtp({
    required String phone,
    required String otp,
  }) async =>
      VerifyOtpResponse(
        status: 'authenticated',
        accessToken: 'acc',
        refreshToken: 'ref',
        user: user,
      );
}

class _ApptTestDiscoveryRepo implements DiscoveryRepository {
  final List<BranchServiceDto> services;

  _ApptTestDiscoveryRepo({required this.services});

  @override
  Future<PaginatedBranchServices> getBranchServices({
    required String branchId,
    int page = 1,
    int limit = 20,
  }) async =>
      PaginatedBranchServices(
        items: services,
        pagination: PaginationMeta(
          page: 1,
          limit: 20,
          total: services.length,
          totalPages: 1,
          hasNext: false,
        ),
      );

  @override
  Future<dynamic> noSuchMethod(Invocation invocation) =>
      super.noSuchMethod(invocation);
}

class _ApptTestHomeRepo implements HomeRepository {
  int getHomeCalls = 0;
  UpcomingAppointmentSummaryDto? upcoming;

  @override
  Future<HomeDashboardDto> getHome({
    double? latitude,
    double? longitude,
    double radiusKm = 10,
    int page = 1,
    int limit = 20,
  }) async {
    getHomeCalls++;
    return HomeDashboardDto(
      customer: const HomeCustomerDto(
        id: 'user-1',
        fullName: 'Aarav Sharma',
        firstName: 'Aarav',
      ),
      categories: const [],
      nearbyBusinesses: const PaginatedNearbyBusinesses(
        items: [],
        pagination: PaginationMeta(
          page: 1,
          limit: 20,
          total: 0,
          totalPages: 0,
          hasNext: false,
        ),
      ),
      upcomingAppointment: upcoming,
      unreadNotificationCount: 0,
    );
  }

  @override
  Future<dynamic> noSuchMethod(Invocation invocation) =>
      super.noSuchMethod(invocation);
}

class _ApptTestLocationService implements LocationService {
  @override
  Future<LocationFetchResult> getCurrentLocationIfPermitted() async =>
      const LocationFetchResult(permission: AppLocationPermission.denied);
  @override
  Future<LocationFetchResult> requestAndGetLocation() async =>
      const LocationFetchResult(permission: AppLocationPermission.denied);
  @override
  Future<bool> openAppSettings() async => true;
  @override
  Future<bool> openLocationSettings() async => true;
}

CustomerAppointmentDto _buildAppointment({
  required String id,
  required AppointmentStatus status,
  String bookingNumber = 'APT-20261208-1001',
  String timezone = 'America/New_York',
  DateTime? scheduledStart,
  bool checkedIn = false,
  String? cancellationReason,
}) {
  final start = scheduledStart ?? DateTime.utc(2026, 12, 10, 15, 0);
  return CustomerAppointmentDto(
    id: id,
    bookingNumber: bookingNumber,
    status: status,
    scheduledStart: start,
    scheduledEnd: start.add(const Duration(minutes: 45)),
    totalPrice: 800,
    totalDurationMinutes: 45,
    cancellationReason: cancellationReason,
    createdAt: DateTime.utc(2026, 12, 8, 12, 0),
    branch: AppointmentBranchDto(
      id: 'br-1',
      name: 'Midtown Branch',
      address: '5th Ave',
      city: 'New York',
      timezone: timezone,
      business: const BusinessSummaryDto(id: 'biz-1', name: 'City Clinic'),
    ),
    services: [
      AppointmentServiceDetailDto(
        id: 'as-1',
        branchServiceId: 'bs-2',
        serviceId: 'svc-2',
        name: 'Dental Checkup',
        price: 500,
        durationMinutes: 30,
        serviceOrder: 0,
        checkedIn: checkedIn,
        checkIn: checkedIn
            ? AppointmentServiceCheckInDto(
                queueEntryId: 'qe-1',
                status: 'WAITING',
                checkedInAt: DateTime.utc(2026, 12, 10, 14, 50),
                token: const AppointmentCheckInTokenDto(
                  tokenDisplay: 'B-011',
                  status: 'waiting',
                ),
              )
            : null,
      ),
      const AppointmentServiceDetailDto(
        id: 'as-2',
        branchServiceId: 'bs-1',
        serviceId: 'svc-1',
        name: 'General Consultation',
        price: 300,
        durationMinutes: 15,
        serviceOrder: 1,
      ),
    ],
  );
}

class _FakeAppointmentRepository implements AppointmentRepository {
  Map<String, CustomerAppointmentDto> details = {};
  List<CustomerAppointmentDto> upcomingItems = [];
  List<CustomerAppointmentDto> historyPage1 = [];
  List<CustomerAppointmentDto> historyPage2 = [];
  UpcomingAppointmentSummaryDto? upcomingSummary;

  int slotCalls = 0;
  List<String>? lastSlotServiceIds;
  String? lastSlotDate;
  bool returnEmptySlots = false;
  String timezone = 'America/New_York';

  int bookCalls = 0;
  List<String> bookedIdempotencyKeys = [];
  List<String>? lastBookedServiceIds;
  String? lastBookedStartIso;
  ApiException? bookError;
  Completer<void>? bookGate;

  int cancelCalls = 0;
  ApiException? cancelError;
  int rescheduleCalls = 0;
  ApiException? rescheduleError;
  String? lastRescheduleIso;

  @override
  Future<AppointmentAvailabilityDto> getAvailableSlots({
    required String branchId,
    required String date,
    required List<String> branchServiceIds,
  }) async {
    slotCalls++;
    lastSlotDate = date;
    lastSlotServiceIds = branchServiceIds;

    final start = DateTime.utc(2026, 12, 10, 15, 0); // 10:00 AM EST (-05:00)
    return AppointmentAvailabilityDto(
      branch: AppointmentSlotBranchDto(
        id: branchId,
        name: 'Midtown Branch',
        timezone: timezone,
        slotIntervalMinutes: 15,
        bufferMinutes: 5,
        bookingCutoffMinutes: 60,
        maxAdvanceBookingDays: 14,
      ),
      date: date,
      totalDurationMinutes: 45,
      totalPrice: 800,
      slots: returnEmptySlots
          ? const []
          : [
              AppointmentSlotDto(
                rawScheduledStart: start.toIso8601String(),
                scheduledStart: start,
                scheduledEnd: start.add(const Duration(minutes: 45)),
                totalDurationMinutes: 45,
                totalPrice: 800,
                services: const [],
              ),
              AppointmentSlotDto(
                rawScheduledStart:
                    start.add(const Duration(hours: 1)).toIso8601String(),
                scheduledStart: start.add(const Duration(hours: 1)),
                scheduledEnd: start.add(const Duration(minutes: 105)),
                totalDurationMinutes: 45,
                totalPrice: 800,
                services: const [],
              ),
            ],
    );
  }

  @override
  Future<BookAppointmentResponseDto> bookAppointment({
    required String branchId,
    required List<String> branchServiceIds,
    required String scheduledStartIso,
    String? idempotencyKey,
  }) async {
    bookCalls++;
    lastBookedServiceIds = branchServiceIds;
    lastBookedStartIso = scheduledStartIso;
    if (idempotencyKey != null) bookedIdempotencyKeys.add(idempotencyKey);

    if (bookGate != null) await bookGate!.future;
    if (bookError != null) throw bookError!;

    final created = _buildAppointment(
      id: 'apt-created',
      status: AppointmentStatus.confirmed,
      bookingNumber: 'APT-NEW-777',
      timezone: timezone,
    );
    details[created.id] = created;
    upcomingItems = [created];
    return BookAppointmentResponseDto(appointment: created);
  }

  @override
  Future<UpcomingAppointmentSummaryDto?> getUpcomingAppointment() async =>
      upcomingSummary;

  @override
  Future<PaginatedAppointmentsDto> getMyAppointments({
    int page = 1,
    int limit = 20,
  }) async =>
      PaginatedAppointmentsDto(
        items: upcomingItems,
        pagination: PaginationMeta(
          page: 1,
          limit: limit,
          total: upcomingItems.length,
          totalPages: 1,
          hasNext: false,
        ),
      );

  @override
  Future<PaginatedAppointmentsDto> getMyAppointmentHistory({
    int page = 1,
    int limit = 20,
  }) async {
    if (page == 1) {
      return PaginatedAppointmentsDto(
        items: historyPage1,
        pagination: PaginationMeta(
          page: 1,
          limit: limit,
          total: historyPage1.length + historyPage2.length,
          totalPages: historyPage2.isNotEmpty ? 2 : 1,
          hasNext: historyPage2.isNotEmpty,
        ),
      );
    }
    return PaginatedAppointmentsDto(
      items: historyPage2,
      pagination: PaginationMeta(
        page: 2,
        limit: limit,
        total: historyPage1.length + historyPage2.length,
        totalPages: 2,
        hasNext: false,
      ),
    );
  }

  @override
  Future<CustomerAppointmentDto> getAppointmentDetail(
    String appointmentId,
  ) async =>
      details[appointmentId] ??
      _buildAppointment(id: appointmentId, status: AppointmentStatus.confirmed);

  @override
  Future<CustomerAppointmentDto> cancelAppointment({
    required String appointmentId,
    String? reason,
    String? notes,
  }) async {
    cancelCalls++;
    if (cancelError != null) throw cancelError!;
    final updated = _buildAppointment(
      id: appointmentId,
      status: AppointmentStatus.cancelled,
      cancellationReason: reason,
    );
    details[appointmentId] = updated;
    upcomingItems = upcomingItems.where((a) => a.id != appointmentId).toList();
    return updated;
  }

  @override
  Future<CustomerAppointmentDto> rescheduleAppointment({
    required String appointmentId,
    required String scheduledStartIso,
  }) async {
    rescheduleCalls++;
    lastRescheduleIso = scheduledStartIso;
    if (rescheduleError != null) throw rescheduleError!;
    final newStart = DateTime.parse(scheduledStartIso).toUtc();
    final updated = _buildAppointment(
      id: appointmentId,
      status: AppointmentStatus.confirmed,
      scheduledStart: newStart,
    );
    details[appointmentId] = updated;
    return updated;
  }
}

void main() {
  group('Phase 5 Appointment Providers', () {
    test('slot & detail family providers isolate state and keep service order distinct',
        () async {
      final repo = _FakeAppointmentRepository();
      repo.details['apt-1'] = _buildAppointment(
        id: 'apt-1',
        status: AppointmentStatus.confirmed,
        bookingNumber: 'APT-ONE',
      );
      repo.details['apt-2'] = _buildAppointment(
        id: 'apt-2',
        status: AppointmentStatus.completed,
        bookingNumber: 'APT-TWO',
      );

      final container = ProviderContainer(
        overrides: [
          authRepositoryProvider.overrideWithValue(_ApptTestAuthRepo()),
          appointmentRepositoryProvider.overrideWithValue(repo),
        ],
      );
      addTearDown(container.dispose);

      await container.read(authControllerProvider.notifier).restoreSession();

      // Order-preserving SlotQueryKey triggers distinct slot queries
      await container.read(
        appointmentSlotsProvider(
          SlotQueryKey(
            branchId: 'br-1',
            date: '2026-12-10',
            branchServiceIds: const ['bs-1', 'bs-2'],
          ),
        ).future,
      );
      await container.read(
        appointmentSlotsProvider(
          SlotQueryKey(
            branchId: 'br-1',
            date: '2026-12-10',
            branchServiceIds: const ['bs-2', 'bs-1'],
          ),
        ).future,
      );
      expect(repo.slotCalls, 2);

      // Entity-isolated detail providers
      await container.read(appointmentDetailProvider('apt-1').notifier).loadDetail();
      await container.read(appointmentDetailProvider('apt-2').notifier).loadDetail();
      expect(
        container.read(appointmentDetailProvider('apt-1')).appointment?.bookingNumber,
        'APT-ONE',
      );
      expect(
        container.read(appointmentDetailProvider('apt-2')).appointment?.bookingNumber,
        'APT-TWO',
      );
    });

    test('booking reuses idempotencyKey on timeout retry, blocks duplicate taps, & clears on logout',
        () async {
      final repo = _FakeAppointmentRepository();
      var seq = 0;

      final container = ProviderContainer(
        overrides: [
          authRepositoryProvider.overrideWithValue(_ApptTestAuthRepo()),
          appointmentRepositoryProvider.overrideWithValue(repo),
          appointmentUuidGeneratorProvider
              .overrideWithValue(() => 'appt-uuid-${++seq}'),
        ],
      );
      addTearDown(container.dispose);

      await container.read(authControllerProvider.notifier).restoreSession();
      final booking = container.read(
        appointmentBookingControllerProvider('br-1').notifier,
      );

      // Simulate network timeout -> keeps idempotency key for retry
      repo.bookError = const ApiException(code: 'TIMEOUT', message: 'Timed out');
      final failed = await booking.book(
        orderedBranchServiceIds: const ['bs-2', 'bs-1'],
        scheduledStartUtc: DateTime.utc(2026, 12, 10, 15, 0),
        branchTimezone: 'America/New_York',
      );
      expect(failed, isNull);
      expect(repo.bookedIdempotencyKeys, ['appt-uuid-1']);
      expect(repo.lastBookedStartIso, '2026-12-10T10:00:00-05:00');

      // Duplicate tap guard while in-flight + idempotent retry reuses 'appt-uuid-1'
      repo.bookError = null;
      repo.bookGate = Completer<void>();
      final first = booking.book(
        orderedBranchServiceIds: const ['bs-2', 'bs-1'],
        scheduledStartUtc: DateTime.utc(2026, 12, 10, 15, 0),
        branchTimezone: 'America/New_York',
      );
      final duplicate = await booking.book(
        orderedBranchServiceIds: const ['bs-2', 'bs-1'],
        scheduledStartUtc: DateTime.utc(2026, 12, 10, 15, 0),
        branchTimezone: 'America/New_York',
      );
      expect(duplicate, isNull);
      repo.bookGate!.complete();
      final succeeded = await first;
      expect(succeeded?.appointment.bookingNumber, 'APT-NEW-777');
      expect(repo.bookedIdempotencyKeys, ['appt-uuid-1', 'appt-uuid-1']);

      // Load list & history then verify logout clears all customer appointment state
      await container.read(myAppointmentsControllerProvider.notifier).load();
      repo.historyPage1 = [
        _buildAppointment(id: 'h-1', status: AppointmentStatus.completed),
      ];
      repo.historyPage2 = [
        _buildAppointment(id: 'h-2', status: AppointmentStatus.cancelled),
      ];
      await container.read(appointmentHistoryControllerProvider.notifier).load();
      await container
          .read(appointmentHistoryControllerProvider.notifier)
          .loadMore();
      expect(container.read(myAppointmentsControllerProvider).items, hasLength(1));
      expect(
        container.read(appointmentHistoryControllerProvider).items,
        hasLength(2),
      );

      await container.read(authControllerProvider.notifier).logout();
      expect(container.read(myAppointmentsControllerProvider).items, isEmpty);
      expect(
        container.read(appointmentHistoryControllerProvider).items,
        isEmpty,
      );
      expect(
        container.read(upcomingAppointmentControllerProvider).valueOrNull,
        isNull,
      );
    });
  });

  group('Phase 5 Appointment Widget & Flow Tests', () {
    testWidgets('Multi-service ordered selection -> BookAppointment in branch timezone -> AppointmentBooked',
        (tester) async {
      final repo = _FakeAppointmentRepository();
      final discoveryRepo = _ApptTestDiscoveryRepo(
        services: const [
          BranchServiceDto(
            id: 'svc-1',
            branchServiceId: 'bs-1',
            name: 'General Consultation',
            price: 300,
            durationMinutes: 15,
            queueEnabled: true,
            appointmentEnabled: true,
          ),
          BranchServiceDto(
            id: 'svc-2',
            branchServiceId: 'bs-2',
            name: 'Dental Checkup',
            price: 500,
            durationMinutes: 30,
            queueEnabled: true,
            appointmentEnabled: true,
          ),
          BranchServiceDto(
            id: 'svc-3',
            branchServiceId: 'bs-3',
            name: 'Walk-in Only',
            price: 200,
            durationMinutes: 10,
            queueEnabled: true,
            appointmentEnabled: false,
          ),
        ],
      );

      late ProviderContainer container;
      await tester.pumpWidget(
        ProviderScope(
          overrides: [
            authRepositoryProvider.overrideWithValue(_ApptTestAuthRepo()),
            discoveryRepositoryProvider.overrideWithValue(discoveryRepo),
            appointmentRepositoryProvider.overrideWithValue(repo),
          ],
          child: Consumer(
            builder: (context, ref, _) {
              container = ProviderScope.containerOf(context);
              return const MaterialApp(
                home: SelectServicesScreen(
                  branchId: 'br-1',
                  branchName: 'Midtown Branch',
                  businessName: 'City Clinic',
                ),
              );
            },
          ),
        ),
      );
      await container.read(authControllerProvider.notifier).restoreSession();
      await tester.pumpAndSettle();

      expect(find.text('Not available for appointments'), findsOneWidget);

      // Select Dental Checkup BEFORE General Consultation -> order must be preserved!
      await tester.tap(find.text('Dental Checkup'));
      await tester.tap(find.text('General Consultation'));
      await tester.pump();

      await tester.tap(find.text('${TextConstants.continueButton} (2 Selected)'));
      await tester.pumpAndSettle();

      expect(repo.lastSlotServiceIds, ['bs-2', 'bs-1']);
      expect(find.text('America/New_York'), findsOneWidget);
      // 15:00 UTC in Dec (EST -05:00) == 10:00 AM!
      expect(find.text('10:00 AM'), findsOneWidget);

      await tester.tap(find.text('10:00 AM'));
      await tester.pump();
      await tester.tap(find.text(TextConstants.continueButton));
      await tester.pumpAndSettle();

      expect(repo.lastBookedServiceIds, ['bs-2', 'bs-1']);
      expect(find.text(TextConstants.appointmentBookedTitle), findsOneWidget);
      expect(find.text('Booking #APT-NEW-777'), findsOneWidget);
    });

    testWidgets('BookAppointmentScreen displays empty slots state and disables Continue',
        (tester) async {
      final repo = _FakeAppointmentRepository()..returnEmptySlots = true;
      await tester.pumpWidget(
        ProviderScope(
          overrides: [
            authRepositoryProvider.overrideWithValue(_ApptTestAuthRepo()),
            appointmentRepositoryProvider.overrideWithValue(repo),
          ],
          child: const MaterialApp(
            home: BookAppointmentScreen(
              branchId: 'br-1',
              branchName: 'Midtown Branch',
              businessName: 'City Clinic',
              selectedServices: [
                BranchServiceDto(
                  id: 'svc-1',
                  branchServiceId: 'bs-1',
                  name: 'General Consultation',
                  price: 300,
                  durationMinutes: 15,
                  queueEnabled: false,
                  appointmentEnabled: true,
                ),
              ],
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      expect(find.text('No available slots for this date.'), findsOneWidget);
      final continueBtn = tester.widget<ElevatedButton>(
        find.byType(ElevatedButton),
      );
      expect(continueBtn.onPressed, isNull);
    });

    testWidgets('Home UpcomingAppointmentCard opens AppointmentDetailsScreen with appointmentId',
        (tester) async {
      final homeRepo = _ApptTestHomeRepo()
        ..upcoming = UpcomingAppointmentSummaryDto(
          id: 'apt-home-1',
          bookingNumber: 'APT-HOME-1',
          status: 'confirmed',
          scheduledStart: DateTime.utc(2026, 12, 10, 15, 0),
          scheduledEnd: DateTime.utc(2026, 12, 10, 15, 45),
          totalPrice: 800,
          totalDurationMinutes: 45,
          branchId: 'br-1',
          branchName: 'Midtown Branch',
          businessId: 'biz-1',
          businessName: 'City Clinic',
          services: const [
            AppointmentServiceSummaryDto(
              id: 'svc-1',
              appointmentServiceId: 'as-1',
              branchServiceId: 'bs-1',
              name: 'Consult',
              price: 800,
              durationMinutes: 45,
            ),
          ],
        );
      final apptRepo = _FakeAppointmentRepository();
      apptRepo.details['apt-home-1'] = _buildAppointment(
        id: 'apt-home-1',
        status: AppointmentStatus.confirmed,
        bookingNumber: 'APT-HOME-1',
      );

      late ProviderContainer container;
      await tester.pumpWidget(
        ProviderScope(
          overrides: [
            authRepositoryProvider.overrideWithValue(_ApptTestAuthRepo()),
            homeRepositoryProvider.overrideWithValue(homeRepo),
            appointmentRepositoryProvider.overrideWithValue(apptRepo),
            locationServiceProvider
                .overrideWithValue(_ApptTestLocationService()),
          ],
          child: Consumer(
            builder: (context, ref, _) {
              container = ProviderScope.containerOf(context);
              return const MaterialApp(home: HomeScreen());
            },
          ),
        ),
      );
      await container.read(authControllerProvider.notifier).restoreSession();
      await tester.pumpAndSettle();

      expect(find.text('#APT-HOME-1'), findsOneWidget);
      await tester.tap(find.text('#APT-HOME-1'));
      await tester.pumpAndSettle();

      expect(find.text(TextConstants.appointmentDetailsTitle), findsOneWidget);
      expect(find.text('APT-HOME-1'), findsOneWidget);
    });

    testWidgets('AppointmentDetailsScreen shows check-in token read-only & hides mutation buttons when checked in',
        (tester) async {
      final repo = _FakeAppointmentRepository();
      repo.details['apt-checked'] = _buildAppointment(
        id: 'apt-checked',
        status: AppointmentStatus.confirmed,
        checkedIn: true,
      );

      late ProviderContainer container;
      await tester.pumpWidget(
        ProviderScope(
          overrides: [
            authRepositoryProvider.overrideWithValue(_ApptTestAuthRepo()),
            appointmentRepositoryProvider.overrideWithValue(repo),
          ],
          child: Consumer(
            builder: (context, ref, _) {
              container = ProviderScope.containerOf(context);
              return const MaterialApp(
                home: AppointmentDetailsScreen(appointmentId: 'apt-checked'),
              );
            },
          ),
        ),
      );
      await container.read(authControllerProvider.notifier).restoreSession();
      await tester.pumpAndSettle();

      expect(
        find.text('Queue Check-In • Token B-011 (WAITING)'),
        findsOneWidget,
      );
      expect(find.text(TextConstants.rescheduleButton), findsNothing);
      expect(find.text(TextConstants.cancelAppointmentButton), findsNothing);
    });

    testWidgets('CancelAppointmentScreen confirms cancellation & surfaces server rejection cleanly',
        (tester) async {
      final repo = _FakeAppointmentRepository();
      final appt = _buildAppointment(
        id: 'apt-cancel',
        status: AppointmentStatus.confirmed,
      );
      repo.details['apt-cancel'] = appt;
      repo.cancelError = const ApiException(
        code: 'CANCELLATION_CUTOFF_PASSED',
        message: 'The cancellation cutoff time for this appointment has passed.',
      );

      late ProviderContainer container;
      await tester.pumpWidget(
        ProviderScope(
          overrides: [
            authRepositoryProvider.overrideWithValue(_ApptTestAuthRepo()),
            appointmentRepositoryProvider.overrideWithValue(repo),
          ],
          child: Consumer(
            builder: (context, ref, _) {
              container = ProviderScope.containerOf(context);
              return MaterialApp(
                home: CancelAppointmentScreen(appointment: appt),
              );
            },
          ),
        ),
      );
      await container.read(authControllerProvider.notifier).restoreSession();
      await tester.pumpAndSettle();

      final cancelBtn = find.widgetWithText(
        ElevatedButton,
        TextConstants.cancelAppointmentButton,
      );
      await tester.ensureVisible(cancelBtn);
      await tester.tap(cancelBtn);
      await tester.pumpAndSettle();
      await tester.tap(find.text('Confirm Cancel'));
      await tester.pumpAndSettle();

      // Stays on cancel screen & shows exact error banner
      expect(
        find.text(
          'The cancellation cutoff time for this appointment has passed.',
        ),
        findsOneWidget,
      );
      expect(find.text(TextConstants.appointmentCancelledTitle), findsNothing);

      // Retry after clearing server error succeeds
      repo.cancelError = null;
      await tester.ensureVisible(cancelBtn);
      await tester.tap(cancelBtn);
      await tester.pumpAndSettle();
      await tester.tap(find.text('Confirm Cancel'));
      await tester.pumpAndSettle();
      expect(find.text(TextConstants.appointmentCancelledTitle), findsOneWidget);
    });

    testWidgets('RescheduleAppointmentScreen loads real slots, preserves order, and handles success & conflict',
        (tester) async {
      final repo = _FakeAppointmentRepository();
      final appt = _buildAppointment(
        id: 'apt-resch',
        status: AppointmentStatus.confirmed,
      );
      repo.details['apt-resch'] = appt;
      repo.rescheduleError = const ApiException(
        code: 'SLOT_UNAVAILABLE',
        message: 'This time slot is no longer available. Please pick another.',
      );

      late ProviderContainer container;
      await tester.pumpWidget(
        ProviderScope(
          overrides: [
            authRepositoryProvider.overrideWithValue(_ApptTestAuthRepo()),
            appointmentRepositoryProvider.overrideWithValue(repo),
          ],
          child: Consumer(
            builder: (context, ref, _) {
              container = ProviderScope.containerOf(context);
              return MaterialApp(
                home: RescheduleAppointmentScreen(appointment: appt),
              );
            },
          ),
        ),
      );
      await container.read(authControllerProvider.notifier).restoreSession();
      await tester.pumpAndSettle();

      expect(repo.lastSlotServiceIds, ['bs-2', 'bs-1']);
      expect(find.text('11:00 AM – 11:45 AM'), findsOneWidget);

      await tester.tap(find.text('11:00 AM – 11:45 AM'));
      await tester.pump();
      await tester.tap(find.text(TextConstants.confirmRescheduleButton));
      await tester.pumpAndSettle();

      expect(
        find.text(
          'This time slot is no longer available. Please pick another.',
        ),
        findsOneWidget,
      );

      repo.rescheduleError = null;
      await tester.tap(find.text('11:00 AM – 11:45 AM'));
      await tester.pump();
      await tester.tap(find.text(TextConstants.confirmRescheduleButton));
      await tester.pumpAndSettle();
      expect(repo.lastRescheduleIso, '2026-12-10T11:00:00-05:00');
    });

    testWidgets('MyAppointmentsScreen loads Past history pagination and opens terminal AppointmentDetailsScreen',
        (tester) async {
      final repo = _FakeAppointmentRepository();
      repo.historyPage1 = [
        _buildAppointment(
          id: 'apt-hist-1',
          status: AppointmentStatus.noShow,
          bookingNumber: 'APT-HIST-1',
        ),
      ];
      repo.details['apt-hist-1'] = repo.historyPage1.first;

      late ProviderContainer container;
      await tester.pumpWidget(
        ProviderScope(
          overrides: [
            authRepositoryProvider.overrideWithValue(_ApptTestAuthRepo()),
            appointmentRepositoryProvider.overrideWithValue(repo),
          ],
          child: Consumer(
            builder: (context, ref, _) {
              container = ProviderScope.containerOf(context);
              return const MaterialApp(home: MyAppointmentsScreen());
            },
          ),
        ),
      );
      await container.read(authControllerProvider.notifier).restoreSession();
      await tester.pumpAndSettle();

      await tester.tap(find.text(TextConstants.tabPast));
      await tester.pumpAndSettle();

      expect(find.text('#APT-HIST-1'), findsOneWidget);
      expect(find.text('No Show'), findsOneWidget);

      await tester.tap(find.text(TextConstants.viewDetailsWithArrow));
      await tester.pumpAndSettle();

      expect(find.text('APT-HIST-1'), findsOneWidget);
      expect(find.text(TextConstants.cancelAppointmentButton), findsNothing);
    });
  });
}
