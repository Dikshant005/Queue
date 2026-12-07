import 'package:timezone/data/latest.dart' as tz_data;
import 'package:timezone/timezone.dart' as tz;

class BranchCalendarParts {
  final String yyyyMmDd;
  final String dayName;
  final String dateNumber;
  final String monthName;
  final String fullDateLabel;

  const BranchCalendarParts({
    required this.yyyyMmDd,
    required this.dayName,
    required this.dateNumber,
    required this.monthName,
    required this.fullDateLabel,
  });
}

/// Converts between UTC instants and branch IANA timezones without relying
/// on the device local timezone or hardcoding any single zone.
class BranchTimeHelper {
  static bool _initialized = false;

  static void ensureInitialized() {
    if (_initialized) return;
    tz_data.initializeTimeZones();
    _initialized = true;
  }

  static tz.Location? tryResolveLocation(String? timezoneName) {
    final trimmed = timezoneName?.trim();
    if (trimmed == null || trimmed.isEmpty) return null;
    ensureInitialized();
    try {
      return tz.getLocation(trimmed);
    } catch (_) {
      return null;
    }
  }

  /// Converts [instant] into a [DateTime]-like calendar/wall representation using
  /// [branchTimezone], paired with its exact UTC offset at that instant (including DST).
  static ({
    int year,
    int month,
    int day,
    int hour,
    int minute,
    int second,
    Duration offset,
  }) inBranchZone(DateTime instant, String? branchTimezone) {
    final utc = instant.isUtc ? instant : instant.toUtc();
    final location = tryResolveLocation(branchTimezone);
    if (location != null) {
      final zoned = tz.TZDateTime.from(utc, location);
      return (
        year: zoned.year,
        month: zoned.month,
        day: zoned.day,
        hour: zoned.hour,
        minute: zoned.minute,
        second: zoned.second,
        offset: zoned.timeZoneOffset,
      );
    }
    final local = utc.toLocal();
    return (
      year: local.year,
      month: local.month,
      day: local.day,
      hour: local.hour,
      minute: local.minute,
      second: local.second,
      offset: local.timeZoneOffset,
    );
  }

  /// Formats [instant] as an ISO-8601 string with the branch timezone offset
  /// (e.g. `2026-12-08T10:00:00+05:30` or `Z` when UTC offset is 0).
  /// Never strips offset or appends `Z` to unconverted wall-clock components.
  static String formatIsoWithOffset(
    DateTime instant,
    String? branchTimezone,
  ) {
    final zoned = inBranchZone(instant, branchTimezone);
    final yyyy = zoned.year.toString().padLeft(4, '0');
    final mm = zoned.month.toString().padLeft(2, '0');
    final dd = zoned.day.toString().padLeft(2, '0');
    final hh = zoned.hour.toString().padLeft(2, '0');
    final min = zoned.minute.toString().padLeft(2, '0');
    final ss = zoned.second.toString().padLeft(2, '0');

    final totalMinutes = zoned.offset.inMinutes;
    if (totalMinutes == 0) {
      return '$yyyy-$mm-${dd}T$hh:$min:${ss}Z';
    }
    final sign = totalMinutes >= 0 ? '+' : '-';
    final absMinutes = totalMinutes.abs();
    final offsetHours = (absMinutes ~/ 60).toString().padLeft(2, '0');
    final offsetMins = (absMinutes % 60).toString().padLeft(2, '0');
    return '$yyyy-$mm-${dd}T$hh:$min:$ss$sign$offsetHours:$offsetMins';
  }

  /// Returns `YYYY-MM-DD` calendar date in [branchTimezone].
  static String toCalendarDate(DateTime instant, String? branchTimezone) {
    final zoned = inBranchZone(instant, branchTimezone);
    final yyyy = zoned.year.toString().padLeft(4, '0');
    final mm = zoned.month.toString().padLeft(2, '0');
    final dd = zoned.day.toString().padLeft(2, '0');
    return '$yyyy-$mm-$dd';
  }

  /// Builds calendar date strings (`YYYY-MM-DD`) in [branchTimezone] up to
  /// `maxAdvanceBookingDays` (capped for mobile display if very large).
  static List<String> buildAdvanceCalendarDates({
    required String? branchTimezone,
    required int maxAdvanceBookingDays,
    DateTime? nowUtc,
    int uiCapDays = 30,
  }) {
    final now = (nowUtc ?? DateTime.now().toUtc()).toUtc();
    final startZoned = inBranchZone(now, branchTimezone);
    final safeDays = maxAdvanceBookingDays < 0
        ? 0
        : (maxAdvanceBookingDays > uiCapDays ? uiCapDays : maxAdvanceBookingDays);

    final results = <String>[];
    for (var offset = 0; offset <= safeDays; offset++) {
      final cal = DateTime.utc(
        startZoned.year,
        startZoned.month,
        startZoned.day + offset,
      );
      final yyyy = cal.year.toString().padLeft(4, '0');
      final mm = cal.month.toString().padLeft(2, '0');
      final dd = cal.day.toString().padLeft(2, '0');
      results.add('$yyyy-$mm-$dd');
    }
    return results;
  }

  static BranchCalendarParts parseCalendarParts(String yyyyMmDd) {
    const weekdays = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
    const months = [
      'Jan',
      'Feb',
      'Mar',
      'Apr',
      'May',
      'Jun',
      'Jul',
      'Aug',
      'Sep',
      'Oct',
      'Nov',
      'Dec',
    ];
    final parts = yyyyMmDd.split('-');
    if (parts.length == 3) {
      final year = int.tryParse(parts[0]);
      final month = int.tryParse(parts[1]);
      final day = int.tryParse(parts[2]);
      if (year != null && month != null && day != null) {
        final utcCal = DateTime.utc(year, month, day);
        final dayName = weekdays[utcCal.weekday - 1];
        final monthName = months[utcCal.month - 1];
        return BranchCalendarParts(
          yyyyMmDd: yyyyMmDd,
          dayName: dayName,
          dateNumber: utcCal.day.toString().padLeft(2, '0'),
          monthName: monthName,
          fullDateLabel: '$dayName, ${utcCal.day} $monthName ${utcCal.year}',
        );
      }
    }
    return BranchCalendarParts(
      yyyyMmDd: yyyyMmDd,
      dayName: '',
      dateNumber: yyyyMmDd,
      monthName: '',
      fullDateLabel: yyyyMmDd,
    );
  }

  static String formatTime12h(DateTime instant, String? branchTimezone) {
    final zoned = inBranchZone(instant, branchTimezone);
    final hour12 = zoned.hour % 12 == 0 ? 12 : zoned.hour % 12;
    final min = zoned.minute.toString().padLeft(2, '0');
    final period = zoned.hour >= 12 ? 'PM' : 'AM';
    return '$hour12:$min $period';
  }

  static String formatTimeRange(
    DateTime start,
    DateTime end,
    String? branchTimezone,
  ) {
    return '${formatTime12h(start, branchTimezone)} – ${formatTime12h(end, branchTimezone)}';
  }

  static String formatDateInZone(DateTime instant, String? branchTimezone) {
    return parseCalendarParts(toCalendarDate(instant, branchTimezone))
        .fullDateLabel;
  }

  static String formatShortDateTime(DateTime instant, String? branchTimezone) {
    final date = toCalendarDate(instant, branchTimezone);
    final cal = parseCalendarParts(date);
    final time = formatTime12h(instant, branchTimezone);
    return '${int.tryParse(cal.dateNumber) ?? cal.dateNumber} ${cal.monthName} • $time';
  }
}
