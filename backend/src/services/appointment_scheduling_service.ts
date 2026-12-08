import type { Prisma } from "../../generated/prisma/client.js";
import { prisma } from "../lib/prisma.js";
import { isBusinessPubliclyVisible } from "./business_visibility.js";
import { resolveValidBranchTimezone } from "./queue_lifecycle_helpers.js";

export type AppointmentDbClient = Prisma.TransactionClient | typeof prisma;

export type TimeRangeMs = {
  startMs: number;
  endMs: number;
};

export type ValidatedBranchAppointmentContext = {
  branchId: string;
  businessId: string;
  branchName: string;
  config: {
    acceptsAppointments: boolean;
    slotIntervalMinutes: number;
    bufferMinutes: number;
    bookingCutoffMinutes: number;
    cancellationCutoffMinutes: number;
    reschedulingCutoffMinutes: number;
    maxAdvanceBookingDays: number;
    timezone: string;
  };
};

export type OrderedBranchServiceItem = {
  branchServiceId: string;
  serviceId: string;
  name: string;
  priceCents: number;
  priceDecimalString: string;
  durationMinutes: number;
};

export type ScheduledServiceAssignment = {
  branchServiceId: string;
  serviceNameSnapshot: string;
  priceDecimalString: string;
  durationMinutes: number;
  serviceOrder: number;
  scheduledStart: Date;
  scheduledEnd: Date;
  assignedStaffId: string;
};

export type AvailabilitySlot = {
  scheduledStart: string;
  scheduledEnd: string;
  totalDurationMinutes: number;
  totalPrice: number;
  services: Array<{
    branchServiceId: string;
    name: string;
    price: number;
    durationMinutes: number;
    serviceOrder: number;
    scheduledStart: string;
    scheduledEnd: string;
  }>;
};

export type AvailabilityResult =
  | {
      status: "OK";
      data: {
        branch: {
          id: string;
          name: string;
          timezone: string;
          slotIntervalMinutes: number;
          bufferMinutes: number;
          bookingCutoffMinutes: number;
          maxAdvanceBookingDays: number;
        };
        date: string;
        totalDurationMinutes: number;
        totalPrice: number;
        slots: AvailabilitySlot[];
      };
    }
  | {
      status:
        | "BRANCH_NOT_FOUND"
        | "APPOINTMENTS_NOT_ENABLED"
        | "BRANCH_SERVICE_NOT_FOUND"
        | "APPOINTMENT_SERVICE_UNAVAILABLE";
    };

export type SchedulingValidationFailure =
  | "BRANCH_NOT_FOUND"
  | "APPOINTMENTS_NOT_ENABLED"
  | "BRANCH_SERVICE_NOT_FOUND"
  | "APPOINTMENT_SERVICE_UNAVAILABLE"
  | "OUTSIDE_BOOKING_WINDOW"
  | "BOOKING_CUTOFF_PASSED"
  | "OUTSIDE_OPERATING_HOURS"
  | "INVALID_SLOT_ALIGNMENT"
  | "SLOT_UNAVAILABLE";

/** Acquires a branch-scoped transaction advisory lock isolated from queue locks. */
export const acquireBranchAppointmentLock = async (
  transaction: Prisma.TransactionClient,
  branchId: string,
): Promise<void> => {
  const lockKey = `appointment:${branchId.toLowerCase()}`;
  await transaction.$executeRaw`
    SELECT pg_advisory_xact_lock(hashtextextended(${lockKey}::text, 0))
  `;
};

/** Merges overlapping or adjacent half-open [startMs, endMs) intervals. */
export const mergeIntervals = (intervals: TimeRangeMs[]): TimeRangeMs[] => {
  const valid = intervals
    .filter((item) => item.endMs > item.startMs)
    .sort((a, b) => a.startMs - b.startMs || a.endMs - b.endMs);
  if (valid.length === 0) return [];

  const merged: TimeRangeMs[] = [{ ...valid[0] }];
  for (let index = 1; index < valid.length; index += 1) {
    const current = valid[index];
    const last = merged[merged.length - 1];
    if (current.startMs <= last.endMs) {
      last.endMs = Math.max(last.endMs, current.endMs);
    } else {
      merged.push({ ...current });
    }
  }
  return merged;
};

/** Subtracts blocker intervals from open intervals using half-open [startMs, endMs) math. */
export const subtractIntervals = (
  openIntervals: TimeRangeMs[],
  blockers: TimeRangeMs[],
): TimeRangeMs[] => {
  if (openIntervals.length === 0) return [];
  const sortedBlockers = mergeIntervals(blockers);
  if (sortedBlockers.length === 0) return openIntervals.map((item) => ({ ...item }));

  const result: TimeRangeMs[] = [];
  for (const open of openIntervals) {
    let cursor = open.startMs;
    for (const blocker of sortedBlockers) {
      if (blocker.endMs <= cursor) continue;
      if (blocker.startMs >= open.endMs) break;
      if (blocker.startMs > cursor) {
        result.push({ startMs: cursor, endMs: blocker.startMs });
      }
      cursor = Math.max(cursor, blocker.endMs);
      if (cursor >= open.endMs) break;
    }
    if (cursor < open.endMs) {
      result.push({ startMs: cursor, endMs: open.endMs });
    }
  }
  return result;
};

const decimalStringToCents = (value: string): number => {
  const normalized = value.trim();
  const [whole, frac = ""] = normalized.split(".");
  const paddedFrac = (frac + "00").slice(0, 2);
  return Number(whole) * 100 + Number(paddedFrac);
};

export const centsToNumber = (cents: number): number =>
  Math.round(cents) / 100;

export const centsToDecimalString = (cents: number): string =>
  (cents / 100).toFixed(2);

/** Loads and validates an active branch with appointment configuration and valid IANA timezone. */
export const loadBranchAppointmentContext = async (
  client: AppointmentDbClient,
  branchId: string,
  options: { lockForShare?: boolean } = {},
): Promise<
  | { status: "OK"; context: ValidatedBranchAppointmentContext }
  | { status: "BRANCH_NOT_FOUND" | "APPOINTMENTS_NOT_ENABLED" }
> => {
  if (options.lockForShare) {
    await client.$queryRaw<Array<{ id: string }>>`
      SELECT "id"
      FROM "branches"
      WHERE "id" = ${branchId}::uuid
      FOR SHARE
    `;
  }

  const branch = await client.branch.findUnique({
    where: { id: branchId },
    select: {
      id: true,
      businessId: true,
      name: true,
      isActive: true,
      business: { select: { status: true, verificationStatus: true } },
      appointmentConfiguration: {
        select: {
          acceptsAppointments: true,
          slotIntervalMinutes: true,
          bufferMinutes: true,
          bookingCutoffMinutes: true,
          cancellationCutoffMinutes: true,
          reschedulingCutoffMinutes: true,
          maxAdvanceBookingDays: true,
          timezone: true,
        },
      },
    },
  });

  if (!branch || !branch.isActive || !isBusinessPubliclyVisible(branch.business)) {
    return { status: "BRANCH_NOT_FOUND" };
  }

  const config = branch.appointmentConfiguration;
  if (!config || !config.acceptsAppointments) {
    return { status: "APPOINTMENTS_NOT_ENABLED" };
  }

  if (
    config.slotIntervalMinutes <= 0 ||
    config.bufferMinutes < 0 ||
    config.bookingCutoffMinutes < 0 ||
    config.cancellationCutoffMinutes < 0 ||
    config.reschedulingCutoffMinutes < 0 ||
    config.maxAdvanceBookingDays < 0
  ) {
    return { status: "APPOINTMENTS_NOT_ENABLED" };
  }

  const validTimezone = await resolveValidBranchTimezone(
    client as Prisma.TransactionClient,
    config.timezone,
  );
  if (!validTimezone) {
    return { status: "APPOINTMENTS_NOT_ENABLED" };
  }

  return {
    status: "OK",
    context: {
      branchId: branch.id,
      businessId: branch.businessId,
      branchName: branch.name,
      config: {
        acceptsAppointments: config.acceptsAppointments,
        slotIntervalMinutes: config.slotIntervalMinutes,
        bufferMinutes: config.bufferMinutes,
        bookingCutoffMinutes: config.bookingCutoffMinutes,
        cancellationCutoffMinutes: config.cancellationCutoffMinutes,
        reschedulingCutoffMinutes: config.reschedulingCutoffMinutes,
        maxAdvanceBookingDays: config.maxAdvanceBookingDays,
        timezone: validTimezone,
      },
    },
  };
};

/** Validates branch services belong to the branch/business, are active and appointment-enabled, preserving request order. */
export const resolveAppointmentBranchServices = async (
  client: AppointmentDbClient,
  branchId: string,
  businessId: string,
  branchServiceIds: string[],
  options: { lockForShare?: boolean } = {},
): Promise<
  | {
      status: "OK";
      services: OrderedBranchServiceItem[];
      totalPriceCents: number;
      totalDurationMinutes: number;
    }
  | { status: "BRANCH_SERVICE_NOT_FOUND" | "APPOINTMENT_SERVICE_UNAVAILABLE" }
> => {
  if (options.lockForShare) {
    const sortedIds = [...new Set(branchServiceIds.map((id) => id.toLowerCase()))].sort();
    await client.$queryRaw<Array<{ id: string }>>`
      SELECT bs."id"
      FROM "branch_services" AS bs
      WHERE bs."branch_id" = ${branchId}::uuid
        AND bs."id" = ANY(${sortedIds}::uuid[])
      ORDER BY bs."id" ASC
      FOR SHARE OF bs
    `;
  }

  const rows = await client.branchService.findMany({
    where: {
      branchId,
      id: { in: branchServiceIds },
      service: { is: { businessId } },
    },
    select: {
      id: true,
      serviceId: true,
      price: true,
      durationMinutes: true,
      isActive: true,
      appointmentEnabled: true,
      service: { select: { name: true } },
    },
  });

  if (rows.length !== branchServiceIds.length) {
    return { status: "BRANCH_SERVICE_NOT_FOUND" };
  }
  if (
    rows.some(
      (row) => !row.isActive || !row.appointmentEnabled || row.durationMinutes <= 0,
    )
  ) {
    return { status: "APPOINTMENT_SERVICE_UNAVAILABLE" };
  }

  const byId = new Map(rows.map((row) => [row.id.toLowerCase(), row]));
  const ordered: OrderedBranchServiceItem[] = [];
  let totalPriceCents = 0;
  let totalDurationMinutes = 0;

  for (const requestedId of branchServiceIds) {
    const match = byId.get(requestedId.toLowerCase());
    if (!match) {
      return { status: "BRANCH_SERVICE_NOT_FOUND" };
    }
    const priceDecimalString = match.price.toFixed(2);
    const priceCents = decimalStringToCents(priceDecimalString);
    totalPriceCents += priceCents;
    totalDurationMinutes += match.durationMinutes;
    ordered.push({
      branchServiceId: match.id,
      serviceId: match.serviceId,
      name: match.service.name,
      priceCents,
      priceDecimalString,
      durationMinutes: match.durationMinutes,
    });
  }

  return {
    status: "OK",
    services: ordered,
    totalPriceCents,
    totalDurationMinutes,
  };
};

type DayClockBounds = {
  utcNow: Date;
  localToday: string;
  dayOffset: number;
  dayOfWeek: number;
  localDayStartUtc: Date;
  localDayEndUtc: Date;
};

const loadDayClockBounds = async (
  client: AppointmentDbClient,
  localDate: string,
  timezone: string,
): Promise<DayClockBounds> => {
  const rows = await client.$queryRaw<
    Array<{
      utc_now: Date;
      local_today: string;
      day_offset: number;
      day_of_week: number;
      local_day_start_utc: Date;
      local_day_end_utc: Date;
    }>
  >`
    SELECT
      (clock_timestamp() AT TIME ZONE 'UTC') AS utc_now,
      ((clock_timestamp() AT TIME ZONE ${timezone})::date)::text AS local_today,
      (${localDate}::date - (clock_timestamp() AT TIME ZONE ${timezone})::date)::int AS day_offset,
      EXTRACT(DOW FROM ${localDate}::date)::int AS day_of_week,
      (((${localDate}::date)::timestamp) AT TIME ZONE ${timezone} AT TIME ZONE 'UTC') AS local_day_start_utc,
      ((((${localDate}::date + 1))::timestamp) AT TIME ZONE ${timezone} AT TIME ZONE 'UTC') AS local_day_end_utc
  `;
  const row = rows[0];
  return {
    utcNow: row.utc_now,
    localToday: row.local_today,
    dayOffset: row.day_offset,
    dayOfWeek: row.day_of_week,
    localDayStartUtc: row.local_day_start_utc,
    localDayEndUtc: row.local_day_end_utc,
  };
};

export const resolveLocalDateInTimezone = async (
  client: AppointmentDbClient,
  instantUtc: Date,
  timezone: string,
): Promise<string> => {
  const rows = await client.$queryRaw<Array<{ local_date: string }>>`
    SELECT (((${instantUtc}::timestamp AT TIME ZONE 'UTC') AT TIME ZONE ${timezone})::date)::text AS local_date
  `;
  return rows[0].local_date;
};

type DaySchedulingContext = {
  bounds: DayClockBounds;
  rawOperatingWindows: TimeRangeMs[];
  effectiveOpenWindows: TimeRangeMs[];
  staffByService: Map<string, string[]>;
  staffShiftWindows: Map<string, TimeRangeMs[]>;
  staffAppointments: Map<string, TimeRangeMs[]>;
  staffDailyLoad: Map<string, { count: number; minutes: number }>;
};

const loadDaySchedulingContext = async (
  client: AppointmentDbClient,
  context: ValidatedBranchAppointmentContext,
  localDate: string,
  branchServiceIds: string[],
  options: { excludeAppointmentId?: string } = {},
): Promise<DaySchedulingContext> => {
  const bounds = await loadDayClockBounds(
    client,
    localDate,
    context.config.timezone,
  );
  const { timezone, bufferMinutes } = context.config;

  const opRows = await client.$queryRaw<
    Array<{ is_closed: boolean; start_utc: Date; end_utc: Date }>
  >`
    SELECT
      "is_closed",
      ((${localDate}::date::timestamp + "start_time") AT TIME ZONE ${timezone} AT TIME ZONE 'UTC') AS start_utc,
      ((${localDate}::date::timestamp + "end_time") AT TIME ZONE ${timezone} AT TIME ZONE 'UTC') AS end_utc
    FROM "branch_operating_hours"
    WHERE "branch_id" = ${context.branchId}::uuid
      AND "day_of_week" = ${bounds.dayOfWeek}
    ORDER BY "start_time" ASC, "id" ASC
  `;

  if (opRows.length === 0 || opRows.some((row) => row.is_closed)) {
    return {
      bounds,
      rawOperatingWindows: [],
      effectiveOpenWindows: [],
      staffByService: new Map(),
      staffShiftWindows: new Map(),
      staffAppointments: new Map(),
      staffDailyLoad: new Map(),
    };
  }

  const rawOperatingWindows = mergeIntervals(
    opRows.map((row) => ({
      startMs: row.start_utc.getTime(),
      endMs: row.end_utc.getTime(),
    })),
  );
  if (rawOperatingWindows.length === 0) {
    return {
      bounds,
      rawOperatingWindows: [],
      effectiveOpenWindows: [],
      staffByService: new Map(),
      staffShiftWindows: new Map(),
      staffAppointments: new Map(),
      staffDailyLoad: new Map(),
    };
  }

  const fullDayClosureRows = await client.$queryRaw<Array<{ id: string }>>`
    SELECT "id"
    FROM "branch_closures"
    WHERE "branch_id" = ${context.branchId}::uuid
      AND "closure_date" = ${localDate}::date
    LIMIT 1
  `;
  if (fullDayClosureRows.length > 0) {
    return {
      bounds,
      rawOperatingWindows,
      effectiveOpenWindows: [],
      staffByService: new Map(),
      staffShiftWindows: new Map(),
      staffAppointments: new Map(),
      staffDailyLoad: new Map(),
    };
  }

  const minOpenUtc = new Date(rawOperatingWindows[0].startMs);
  const maxOpenUtc = new Date(
    rawOperatingWindows[rawOperatingWindows.length - 1].endMs,
  );

  const rangeClosures = await client.$queryRaw<
    Array<{ starts_at: Date; ends_at: Date }>
  >`
    SELECT "starts_at", "ends_at"
    FROM "branch_closures"
    WHERE "branch_id" = ${context.branchId}::uuid
      AND "closure_date" IS NULL
      AND "starts_at" < ${maxOpenUtc}
      AND "ends_at" > ${minOpenUtc}
    ORDER BY "starts_at" ASC
  `;

  const effectiveOpenWindows = subtractIntervals(
    rawOperatingWindows,
    rangeClosures.map((closure) => ({
      startMs: closure.starts_at.getTime(),
      endMs: closure.ends_at.getTime(),
    })),
  );

  if (effectiveOpenWindows.length === 0) {
    return {
      bounds,
      rawOperatingWindows,
      effectiveOpenWindows: [],
      staffByService: new Map(),
      staffShiftWindows: new Map(),
      staffAppointments: new Map(),
      staffDailyLoad: new Map(),
    };
  }

  const uniqueServiceIds = [
    ...new Set(branchServiceIds.map((id) => id.toLowerCase())),
  ];

  // Eligible staff: active branch staff + active user + matching business member + qualified in StaffService
  const qualifiedRows = await client.$queryRaw<
    Array<{ branch_service_id: string; branch_staff_id: string }>
  >`
    SELECT
      ss."branch_service_id",
      staff."id" AS branch_staff_id
    FROM "staff_services" AS ss
    INNER JOIN "branch_staff" AS staff
      ON staff."id" = ss."branch_staff_id"
    INNER JOIN "business_members" AS member
      ON member."id" = staff."member_id"
     AND member."business_id" = ${context.businessId}::uuid
    INNER JOIN "users" AS usr
      ON usr."id" = member."user_id"
    WHERE staff."branch_id" = ${context.branchId}::uuid
      AND staff."status" = 'active'
      AND usr."status" = 'active'
      AND ss."branch_service_id" = ANY(${uniqueServiceIds}::uuid[])
    ORDER BY staff."id" ASC
  `;

  const staffByService = new Map<string, string[]>();
  const allCandidateStaffIds = new Set<string>();
  for (const row of qualifiedRows) {
    const key = row.branch_service_id.toLowerCase();
    const list = staffByService.get(key) ?? [];
    list.push(row.branch_staff_id);
    staffByService.set(key, list);
    allCandidateStaffIds.add(row.branch_staff_id);
  }

  if (allCandidateStaffIds.size === 0) {
    return {
      bounds,
      rawOperatingWindows,
      effectiveOpenWindows,
      staffByService,
      staffShiftWindows: new Map(),
      staffAppointments: new Map(),
      staffDailyLoad: new Map(),
    };
  }

  const candidateIdsArray = [...allCandidateStaffIds].sort();
  const scheduleRows = await client.$queryRaw<
    Array<{ branch_staff_id: string; start_utc: Date; end_utc: Date }>
  >`
    SELECT
      "branch_staff_id",
      ((${localDate}::date::timestamp + "start_time") AT TIME ZONE ${timezone} AT TIME ZONE 'UTC') AS start_utc,
      ((${localDate}::date::timestamp + "end_time") AT TIME ZONE ${timezone} AT TIME ZONE 'UTC') AS end_utc
    FROM "staff_schedules"
    WHERE "branch_staff_id" = ANY(${candidateIdsArray}::uuid[])
      AND "day_of_week" = ${bounds.dayOfWeek}
      AND "is_available" = true
      AND "start_time" < "end_time"
    ORDER BY "branch_staff_id" ASC, "start_time" ASC
  `;

  const rawShiftsByStaff = new Map<string, TimeRangeMs[]>();
  for (const row of scheduleRows) {
    const list = rawShiftsByStaff.get(row.branch_staff_id) ?? [];
    list.push({
      startMs: row.start_utc.getTime(),
      endMs: row.end_utc.getTime(),
    });
    rawShiftsByStaff.set(row.branch_staff_id, list);
  }

  const staffShiftWindows = new Map<string, TimeRangeMs[]>();
  for (const [staffId, ranges] of rawShiftsByStaff.entries()) {
    const merged = mergeIntervals(ranges);
    if (merged.length > 0) {
      staffShiftWindows.set(staffId, merged);
    }
  }

  const bufferMs = bufferMinutes * 60_000;
  const searchStartUtc = new Date(
    Math.min(bounds.localDayStartUtc.getTime(), minOpenUtc.getTime()) - bufferMs,
  );
  const searchEndUtc = new Date(
    Math.max(bounds.localDayEndUtc.getTime(), maxOpenUtc.getTime()) + bufferMs,
  );

  const existingRows = options.excludeAppointmentId
    ? await client.$queryRaw<
        Array<{
          assigned_staff_id: string;
          scheduled_start: Date;
          scheduled_end: Date;
          duration_minutes: number;
        }>
      >`
        SELECT
          appt_svc."assigned_staff_id",
          appt_svc."scheduled_start",
          appt_svc."scheduled_end",
          appt_svc."duration_minutes"
        FROM "appointment_services" AS appt_svc
        INNER JOIN "appointments" AS appt
          ON appt."id" = appt_svc."appointment_id"
        WHERE appt_svc."assigned_staff_id" = ANY(${candidateIdsArray}::uuid[])
          AND appt_svc."is_active_slot" = true
          AND appt."status" = 'confirmed'
          AND appt."id" <> ${options.excludeAppointmentId}::uuid
          AND appt_svc."scheduled_start" < ${searchEndUtc}
          AND appt_svc."scheduled_end" > ${searchStartUtc}
      `
    : await client.$queryRaw<
        Array<{
          assigned_staff_id: string;
          scheduled_start: Date;
          scheduled_end: Date;
          duration_minutes: number;
        }>
      >`
        SELECT
          appt_svc."assigned_staff_id",
          appt_svc."scheduled_start",
          appt_svc."scheduled_end",
          appt_svc."duration_minutes"
        FROM "appointment_services" AS appt_svc
        INNER JOIN "appointments" AS appt
          ON appt."id" = appt_svc."appointment_id"
        WHERE appt_svc."assigned_staff_id" = ANY(${candidateIdsArray}::uuid[])
          AND appt_svc."is_active_slot" = true
          AND appt."status" = 'confirmed'
          AND appt_svc."scheduled_start" < ${searchEndUtc}
          AND appt_svc."scheduled_end" > ${searchStartUtc}
      `;

  const staffAppointments = new Map<string, TimeRangeMs[]>();
  const staffDailyLoad = new Map<string, { count: number; minutes: number }>();
  const dayStartMs = bounds.localDayStartUtc.getTime();
  const dayEndMs = bounds.localDayEndUtc.getTime();

  for (const row of existingRows) {
    const startMs = row.scheduled_start.getTime();
    const endMs = row.scheduled_end.getTime();
    const ranges = staffAppointments.get(row.assigned_staff_id) ?? [];
    ranges.push({ startMs, endMs });
    staffAppointments.set(row.assigned_staff_id, ranges);

    if (startMs < dayEndMs && endMs > dayStartMs) {
      const current = staffDailyLoad.get(row.assigned_staff_id) ?? {
        count: 0,
        minutes: 0,
      };
      current.count += 1;
      current.minutes += row.duration_minutes;
      staffDailyLoad.set(row.assigned_staff_id, current);
    }
  }

  return {
    bounds,
    rawOperatingWindows,
    effectiveOpenWindows,
    staffByService,
    staffShiftWindows,
    staffAppointments,
    staffDailyLoad,
  };
};

const rangeFitsInsideAny = (
  containers: TimeRangeMs[] | undefined,
  startMs: number,
  endMs: number,
): boolean => {
  if (!containers) return false;
  return containers.some(
    (window) => startMs >= window.startMs && endMs <= window.endMs,
  );
};

const hasBufferedOverlap = (
  existing: TimeRangeMs[] | undefined,
  startMs: number,
  endMs: number,
  bufferMs: number,
): boolean => {
  if (!existing || existing.length === 0) return false;
  return existing.some(
    (item) =>
      startMs < item.endMs + bufferMs && endMs + bufferMs > item.startMs,
  );
};

const hasDirectOverlap = (
  existing: TimeRangeMs[] | undefined,
  startMs: number,
  endMs: number,
): boolean => {
  if (!existing || existing.length === 0) return false;
  return existing.some(
    (item) => startMs < item.endMs && endMs > item.startMs,
  );
};

/**
 * Assigns each ordered service contiguously starting at slotStartMs to the least-loaded
 * eligible staff member (count ASC, booked minutes ASC, staffId ASC), or returns null if unavailable.
 */
export const assignStaffForSlot = (
  dayContext: DaySchedulingContext,
  services: ReadonlyArray<{
    branchServiceId: string;
    name: string;
    priceDecimalString: string;
    durationMinutes: number;
  }>,
  slotStartMs: number,
  bufferMinutes: number,
): ScheduledServiceAssignment[] | null => {
  const bufferMs = bufferMinutes * 60_000;
  const totalDurationMs = services.reduce(
    (sum, svc) => sum + svc.durationMinutes * 60_000,
    0,
  );
  const slotEndMs = slotStartMs + totalDurationMs;

  if (!rangeFitsInsideAny(dayContext.effectiveOpenWindows, slotStartMs, slotEndMs)) {
    return null;
  }

  // Track in-appointment assignments separately so contiguous services within the same
  // appointment do not block each other under bufferMinutes, while still preventing overlap.
  const inApptLoad = new Map<string, { count: number; minutes: number }>();
  const inApptRanges = new Map<string, TimeRangeMs[]>();
  const assignments: ScheduledServiceAssignment[] = [];

  let cursorMs = slotStartMs;
  for (let order = 0; order < services.length; order += 1) {
    const svc = services[order];
    const svcDurationMs = svc.durationMinutes * 60_000;
    const svcStartMs = cursorMs;
    const svcEndMs = cursorMs + svcDurationMs;
    cursorMs = svcEndMs;

    const qualifiedStaff =
      dayContext.staffByService.get(svc.branchServiceId.toLowerCase()) ?? [];

    let bestStaffId: string | null = null;
    let bestCount = Infinity;
    let bestMinutes = Infinity;

    for (const staffId of qualifiedStaff) {
      if (
        !rangeFitsInsideAny(
          dayContext.staffShiftWindows.get(staffId),
          svcStartMs,
          svcEndMs,
        )
      ) {
        continue;
      }

      if (
        hasBufferedOverlap(
          dayContext.staffAppointments.get(staffId),
          svcStartMs,
          svcEndMs,
          bufferMs,
        )
      ) {
        continue;
      }

      if (
        hasDirectOverlap(inApptRanges.get(staffId), svcStartMs, svcEndMs)
      ) {
        continue;
      }

      const baseLoad = dayContext.staffDailyLoad.get(staffId) ?? {
        count: 0,
        minutes: 0,
      };
      const addedLoad = inApptLoad.get(staffId) ?? { count: 0, minutes: 0 };
      const totalCount = baseLoad.count + addedLoad.count;
      const totalMinutes = baseLoad.minutes + addedLoad.minutes;

      if (
        totalCount < bestCount ||
        (totalCount === bestCount && totalMinutes < bestMinutes) ||
        (totalCount === bestCount &&
          totalMinutes === bestMinutes &&
          bestStaffId !== null &&
          staffId.localeCompare(bestStaffId) < 0)
      ) {
        bestStaffId = staffId;
        bestCount = totalCount;
        bestMinutes = totalMinutes;
      }
    }

    if (!bestStaffId) {
      return null;
    }

    const prevAdded = inApptLoad.get(bestStaffId) ?? { count: 0, minutes: 0 };
    inApptLoad.set(bestStaffId, {
      count: prevAdded.count + 1,
      minutes: prevAdded.minutes + svc.durationMinutes,
    });
    const prevRanges = inApptRanges.get(bestStaffId) ?? [];
    prevRanges.push({ startMs: svcStartMs, endMs: svcEndMs });
    inApptRanges.set(bestStaffId, prevRanges);

    assignments.push({
      branchServiceId: svc.branchServiceId,
      serviceNameSnapshot: svc.name,
      priceDecimalString: svc.priceDecimalString,
      durationMinutes: svc.durationMinutes,
      serviceOrder: order,
      scheduledStart: new Date(svcStartMs),
      scheduledEnd: new Date(svcEndMs),
      assignedStaffId: bestStaffId,
    });
  }

  return assignments;
};

const isAlignedToOperatingGrid = (
  rawOperatingWindows: TimeRangeMs[],
  slotStartMs: number,
  slotIntervalMs: number,
): boolean => {
  return rawOperatingWindows.some(
    (window) =>
      slotStartMs >= window.startMs &&
      slotStartMs < window.endMs &&
      (slotStartMs - window.startMs) % slotIntervalMs === 0,
  );
};

/** Computes available appointment start slots for a branch, local date, and ordered service list. */
export const getAvailableAppointmentSlots = async (
  branchId: string,
  date: string,
  branchServiceIds: string[],
): Promise<AvailabilityResult> => {
  const branchResult = await loadBranchAppointmentContext(prisma, branchId);
  if (branchResult.status !== "OK") {
    return { status: branchResult.status };
  }
  const { context } = branchResult;

  const servicesResult = await resolveAppointmentBranchServices(
    prisma,
    branchId,
    context.businessId,
    branchServiceIds,
  );
  if (servicesResult.status !== "OK") {
    return { status: servicesResult.status };
  }

  const dayContext = await loadDaySchedulingContext(
    prisma,
    context,
    date,
    branchServiceIds,
  );

  const baseData = {
    branch: {
      id: context.branchId,
      name: context.branchName,
      timezone: context.config.timezone,
      slotIntervalMinutes: context.config.slotIntervalMinutes,
      bufferMinutes: context.config.bufferMinutes,
      bookingCutoffMinutes: context.config.bookingCutoffMinutes,
      maxAdvanceBookingDays: context.config.maxAdvanceBookingDays,
    },
    date,
    totalDurationMinutes: servicesResult.totalDurationMinutes,
    totalPrice: centsToNumber(servicesResult.totalPriceCents),
  };

  if (
    dayContext.bounds.dayOffset < 0 ||
    dayContext.bounds.dayOffset > context.config.maxAdvanceBookingDays ||
    dayContext.effectiveOpenWindows.length === 0
  ) {
    return { status: "OK", data: { ...baseData, slots: [] } };
  }

  const slotIntervalMs = context.config.slotIntervalMinutes * 60_000;
  const totalDurationMs = servicesResult.totalDurationMinutes * 60_000;
  const utcNowMs = dayContext.bounds.utcNow.getTime();
  const minAllowedStartMs =
    context.config.bookingCutoffMinutes > 0
      ? utcNowMs + context.config.bookingCutoffMinutes * 60_000
      : utcNowMs + 1;

  const candidateStarts = new Set<number>();
  for (const opWindow of dayContext.rawOperatingWindows) {
    for (
      let cursor = opWindow.startMs;
      cursor + totalDurationMs <= opWindow.endMs;
      cursor += slotIntervalMs
    ) {
      if (cursor >= minAllowedStartMs) {
        candidateStarts.add(cursor);
      }
    }
  }

  const sortedStarts = [...candidateStarts].sort((a, b) => a - b);
  const slots: AvailabilitySlot[] = [];

  for (const startMs of sortedStarts) {
    const assignments = assignStaffForSlot(
      dayContext,
      servicesResult.services,
      startMs,
      context.config.bufferMinutes,
    );
    if (!assignments) continue;

    const priceByServiceId = new Map(
      servicesResult.services.map((svc) => [svc.branchServiceId, svc.priceCents]),
    );
    slots.push({
      scheduledStart: new Date(startMs).toISOString(),
      scheduledEnd: new Date(startMs + totalDurationMs).toISOString(),
      totalDurationMinutes: servicesResult.totalDurationMinutes,
      totalPrice: centsToNumber(servicesResult.totalPriceCents),
      services: assignments.map((item) => ({
        branchServiceId: item.branchServiceId,
        name: item.serviceNameSnapshot,
        price: centsToNumber(priceByServiceId.get(item.branchServiceId) ?? 0),
        durationMinutes: item.durationMinutes,
        serviceOrder: item.serviceOrder,
        scheduledStart: item.scheduledStart.toISOString(),
        scheduledEnd: item.scheduledEnd.toISOString(),
      })),
    });
  }

  return {
    status: "OK",
    data: {
      ...baseData,
      slots,
    },
  };
};

/** Validates and assigns staff inside a booking/rescheduling transaction for an exact requested start time. */
export const validateAndAssignSlotInTransaction = async (
  transaction: Prisma.TransactionClient,
  context: ValidatedBranchAppointmentContext,
  services: ReadonlyArray<{
    branchServiceId: string;
    name: string;
    priceDecimalString: string;
    durationMinutes: number;
  }>,
  requestedStart: Date,
  options: { excludeAppointmentId?: string } = {},
): Promise<
  | {
      status: "OK";
      scheduledStart: Date;
      scheduledEnd: Date;
      assignments: ScheduledServiceAssignment[];
    }
  | { status: SchedulingValidationFailure }
> => {
  if (
    requestedStart.getUTCSeconds() !== 0 ||
    requestedStart.getUTCMilliseconds() !== 0
  ) {
    return { status: "INVALID_SLOT_ALIGNMENT" };
  }

  const localDate = await resolveLocalDateInTimezone(
    transaction,
    requestedStart,
    context.config.timezone,
  );
  const dayContext = await loadDaySchedulingContext(
    transaction,
    context,
    localDate,
    services.map((svc) => svc.branchServiceId),
    options,
  );

  if (
    dayContext.bounds.dayOffset < 0 ||
    dayContext.bounds.dayOffset > context.config.maxAdvanceBookingDays
  ) {
    return { status: "OUTSIDE_BOOKING_WINDOW" };
  }

  const slotStartMs = requestedStart.getTime();
  const utcNowMs = dayContext.bounds.utcNow.getTime();
  const cutoffMs = context.config.bookingCutoffMinutes * 60_000;
  if (
    slotStartMs <= utcNowMs ||
    (context.config.bookingCutoffMinutes > 0 && slotStartMs < utcNowMs + cutoffMs)
  ) {
    return { status: "BOOKING_CUTOFF_PASSED" };
  }

  const totalDurationMs = services.reduce(
    (sum, svc) => sum + svc.durationMinutes * 60_000,
    0,
  );
  const slotEndMs = slotStartMs + totalDurationMs;

  if (!rangeFitsInsideAny(dayContext.effectiveOpenWindows, slotStartMs, slotEndMs)) {
    return { status: "OUTSIDE_OPERATING_HOURS" };
  }

  const slotIntervalMs = context.config.slotIntervalMinutes * 60_000;
  if (
    !isAlignedToOperatingGrid(
      dayContext.rawOperatingWindows,
      slotStartMs,
      slotIntervalMs,
    )
  ) {
    return { status: "INVALID_SLOT_ALIGNMENT" };
  }

  const assignments = assignStaffForSlot(
    dayContext,
    services,
    slotStartMs,
    context.config.bufferMinutes,
  );
  if (!assignments) {
    return { status: "SLOT_UNAVAILABLE" };
  }

  return {
    status: "OK",
    scheduledStart: new Date(slotStartMs),
    scheduledEnd: new Date(slotEndMs),
    assignments,
  };
};
