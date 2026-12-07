import { randomUUID } from "node:crypto";
import type { Prisma } from "../../generated/prisma/client.js";
import { prisma } from "../lib/prisma.js";
import {
  acquireBranchAppointmentLock,
  mergeIntervals,
  type TimeRangeMs,
} from "./appointment_scheduling_service.js";
import {
  actorFields,
  resolveValidBranchTimezone,
  type QueueOperationActor,
} from "./queue_lifecycle_helpers.js";
import type { PaginationQuery } from "../validators/discovery_validator.js";

export type AppointmentConfigurationFailure =
  | "BRANCH_NOT_FOUND"
  | "INVALID_TIMEZONE"
  | "INVALID_CONFIGURATION"
  | "CONFIGURATION_CONFLICTS_WITH_APPOINTMENTS"
  | "OPERATING_HOURS_NOT_FOUND"
  | "OPERATING_HOURS_CONFLICT"
  | "OPERATING_HOURS_OVERLAP"
  | "OPERATING_HOURS_CONFLICT_WITH_APPOINTMENTS"
  | "CLOSURE_NOT_FOUND"
  | "CLOSURE_ALREADY_EXISTS"
  | "CLOSURE_CONFLICTS_WITH_APPOINTMENTS";

export type AppointmentConfigSnapshot = {
  id: string;
  branchId: string;
  acceptsAppointments: boolean;
  slotIntervalMinutes: number;
  bufferMinutes: number;
  bookingCutoffMinutes: number;
  cancellationCutoffMinutes: number;
  reschedulingCutoffMinutes: number;
  maxAdvanceBookingDays: number;
  timezone: string;
};

export type OperatingHoursItem = {
  id: string;
  branchId: string;
  dayOfWeek: number;
  startTime: string;
  endTime: string;
  isClosed: boolean;
};

export type ClosureItem = {
  id: string;
  branchId: string;
  closureDate: string | null;
  startsAt: Date | null;
  endsAt: Date | null;
  reason: string | null;
  createdAt: Date;
};

const DEFAULT_APPOINTMENT_CONFIG = {
  acceptsAppointments: false,
  slotIntervalMinutes: 15,
  bufferMinutes: 0,
  bookingCutoffMinutes: 15,
  cancellationCutoffMinutes: 60,
  reschedulingCutoffMinutes: 60,
  maxAdvanceBookingDays: 30,
  timezone: "Asia/Kolkata",
} as const;

export const formatSqlTime = (timeValue: Date): string =>
  timeValue.toISOString().slice(11, 19);

export const normalizeTimeString = (timeString: string): string =>
  timeString.length === 5 ? `${timeString}:00` : timeString;

export const parseTimeToDate = (timeString: string): Date =>
  new Date(`1970-01-01T${normalizeTimeString(timeString)}.000Z`);

export const timeStringToSeconds = (timeString: string): number => {
  const [h, m, s] = normalizeTimeString(timeString).split(":").map(Number);
  return h * 3600 + m * 60 + s;
};

export const ensureActiveBranch = async (
  client: Pick<Prisma.TransactionClient, "branch" | "$queryRaw">,
  branchId: string,
  options: { lockForShare?: boolean } = {},
): Promise<{ id: string; businessId: string } | null> => {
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
      isActive: true,
      business: { select: { status: true } },
    },
  });
  if (!branch || !branch.isActive || branch.business.status !== "active") {
    return null;
  }
  return { id: branch.id, businessId: branch.businessId };
};

export const resolveBranchAppointmentTimezone = async (
  client: Pick<Prisma.TransactionClient, "branchAppointmentConfiguration" | "$queryRaw">,
  branchId: string,
): Promise<string> => {
  const config = await client.branchAppointmentConfiguration.findUnique({
    where: { branchId },
    select: { timezone: true },
  });
  const raw = config?.timezone ?? DEFAULT_APPOINTMENT_CONFIG.timezone;
  const resolved = await resolveValidBranchTimezone(
    client as Prisma.TransactionClient,
    raw,
  );
  return resolved ?? DEFAULT_APPOINTMENT_CONFIG.timezone;
};

export const recordAppointmentConfigEvent = async (
  transaction: Prisma.TransactionClient,
  branchId: string,
  action: string,
  actor: QueueOperationActor,
  options: {
    reason?: string | null;
    previousConfig?: Prisma.InputJsonValue;
    newConfig?: Prisma.InputJsonValue;
  } = {},
) => {
  await transaction.appointmentConfigurationEvent.create({
    data: {
      branchId,
      action,
      ...actorFields(actor),
      ...(options.reason ? { reason: options.reason } : {}),
      ...(options.previousConfig !== undefined
        ? { previousConfig: options.previousConfig }
        : {}),
      ...(options.newConfig !== undefined
        ? { newConfig: options.newConfig }
        : {}),
    },
  });
};

const toConfigResponse = (row: {
  id: string;
  branchId: string;
  acceptsAppointments: boolean;
  slotIntervalMinutes: number;
  bufferMinutes: number;
  bookingCutoffMinutes: number;
  cancellationCutoffMinutes: number;
  reschedulingCutoffMinutes: number;
  maxAdvanceBookingDays: number;
  timezone: string;
}): AppointmentConfigSnapshot => ({
  id: row.id,
  branchId: row.branchId,
  acceptsAppointments: row.acceptsAppointments,
  slotIntervalMinutes: row.slotIntervalMinutes,
  bufferMinutes: row.bufferMinutes,
  bookingCutoffMinutes: row.bookingCutoffMinutes,
  cancellationCutoffMinutes: row.cancellationCutoffMinutes,
  reschedulingCutoffMinutes: row.reschedulingCutoffMinutes,
  maxAdvanceBookingDays: row.maxAdvanceBookingDays,
  timezone: row.timezone,
});

const toOperatingHoursItem = (row: {
  id: string;
  branchId: string;
  dayOfWeek: number;
  startTime: Date;
  endTime: Date;
  isClosed: boolean;
}): OperatingHoursItem => ({
  id: row.id,
  branchId: row.branchId,
  dayOfWeek: row.dayOfWeek,
  startTime: formatSqlTime(row.startTime),
  endTime: formatSqlTime(row.endTime),
  isClosed: row.isClosed,
});

const toClosureItem = (row: {
  id: string;
  branchId: string;
  closureDate: Date | null;
  startsAt: Date | null;
  endsAt: Date | null;
  reason: string | null;
  createdAt: Date;
}): ClosureItem => ({
  id: row.id,
  branchId: row.branchId,
  closureDate: row.closureDate
    ? row.closureDate.toISOString().slice(0, 10)
    : null,
  startsAt: row.startsAt,
  endsAt: row.endsAt,
  reason: row.reason,
  createdAt: row.createdAt,
});

const convertLocalRangesToUtc = async (
  client: Prisma.TransactionClient,
  localDate: string,
  timezone: string,
  ranges: Array<{ startTime: string; endTime: string }>,
): Promise<TimeRangeMs[]> => {
  if (ranges.length === 0) return [];
  const startTexts = ranges.map((r) => normalizeTimeString(r.startTime));
  const endTexts = ranges.map((r) => normalizeTimeString(r.endTime));
  const rows = await client.$queryRaw<Array<{ start_utc: Date; end_utc: Date }>>`
    SELECT
      ((${localDate}::date::timestamp + s_time) AT TIME ZONE ${timezone} AT TIME ZONE 'UTC') AS start_utc,
      ((${localDate}::date::timestamp + e_time) AT TIME ZONE ${timezone} AT TIME ZONE 'UTC') AS end_utc
    FROM unnest(${startTexts}::time(0)[], ${endTexts}::time(0)[]) AS t(s_time, e_time)
  `;
  return mergeIntervals(
    rows.map((r) => ({
      startMs: r.start_utc.getTime(),
      endMs: r.end_utc.getTime(),
    })),
  );
};

const fitsInsideMergedWindows = (
  windows: TimeRangeMs[],
  startMs: number,
  endMs: number,
): boolean =>
  windows.some((w) => startMs >= w.startMs && endMs <= w.endMs);

/**
 * Checks whether all future confirmed appointments on targetDayOfWeek (or all days if omitted)
 * still fit completely within the proposed operating-hour windows under timezone.
 */
const appointmentsConflictWithProposedOperatingHours = async (
  transaction: Prisma.TransactionClient,
  branchId: string,
  timezone: string,
  targetDayOfWeek: number | null,
  proposedRangesByDow: Map<
    number,
    { isClosed: boolean; ranges: Array<{ startTime: string; endTime: string }> }
  >,
): Promise<boolean> => {
  const apptRows = await transaction.$queryRaw<
    Array<{
      id: string;
      scheduled_start: Date;
      scheduled_end: Date;
      local_date: string;
      local_dow: number;
    }>
  >`
    SELECT
      "id",
      "scheduled_start",
      "scheduled_end",
      ((("scheduled_start" AT TIME ZONE 'UTC') AT TIME ZONE ${timezone})::date)::text AS local_date,
      EXTRACT(DOW FROM (("scheduled_start" AT TIME ZONE 'UTC') AT TIME ZONE ${timezone}))::int AS local_dow
    FROM "appointments"
    WHERE "branch_id" = ${branchId}::uuid
      AND "status" = 'confirmed'
      AND "scheduled_end" > (clock_timestamp() AT TIME ZONE 'UTC')
    FOR SHARE
  `;

  const relevant =
    targetDayOfWeek === null
      ? apptRows
      : apptRows.filter((row) => row.local_dow === targetDayOfWeek);
  if (relevant.length === 0) return false;

  const windowsByDateKey = new Map<string, TimeRangeMs[]>();
  for (const appt of relevant) {
    const cacheKey = `${appt.local_date}:${appt.local_dow}`;
    let windows = windowsByDateKey.get(cacheKey);
    if (!windows) {
      const daySpec = proposedRangesByDow.get(appt.local_dow);
      if (!daySpec || daySpec.isClosed || daySpec.ranges.length === 0) {
        return true;
      }
      windows = await convertLocalRangesToUtc(
        transaction,
        appt.local_date,
        timezone,
        daySpec.ranges,
      );
      windowsByDateKey.set(cacheKey, windows);
    }
    if (
      !fitsInsideMergedWindows(
        windows,
        appt.scheduled_start.getTime(),
        appt.scheduled_end.getTime(),
      )
    ) {
      return true;
    }
  }
  return false;
};

/**
 * Checks whether all future confirmed appointment services still fit inside their assigned
 * staff schedules under the given timezone.
 */
const appointmentsConflictWithStaffSchedulesInTimezone = async (
  transaction: Prisma.TransactionClient,
  branchId: string,
  timezone: string,
): Promise<boolean> => {
  const svcRows = await transaction.$queryRaw<
    Array<{
      assigned_staff_id: string;
      scheduled_start: Date;
      scheduled_end: Date;
      local_date: string;
      local_dow: number;
    }>
  >`
    SELECT
      appt_svc."assigned_staff_id",
      appt_svc."scheduled_start",
      appt_svc."scheduled_end",
      (((appt_svc."scheduled_start" AT TIME ZONE 'UTC') AT TIME ZONE ${timezone})::date)::text AS local_date,
      EXTRACT(DOW FROM ((appt_svc."scheduled_start" AT TIME ZONE 'UTC') AT TIME ZONE ${timezone}))::int AS local_dow
    FROM "appointment_services" AS appt_svc
    INNER JOIN "appointments" AS appt
      ON appt."id" = appt_svc."appointment_id"
    WHERE appt."branch_id" = ${branchId}::uuid
      AND appt."status" = 'confirmed'
      AND appt_svc."is_active_slot" = true
      AND appt_svc."assigned_staff_id" IS NOT NULL
      AND appt_svc."scheduled_end" > (clock_timestamp() AT TIME ZONE 'UTC')
    FOR SHARE OF appt_svc
  `;
  if (svcRows.length === 0) return false;

  const staffIds = [...new Set(svcRows.map((r) => r.assigned_staff_id))];
  const schedules = await transaction.staffSchedule.findMany({
    where: { branchStaffId: { in: staffIds }, isAvailable: true },
    select: {
      branchStaffId: true,
      dayOfWeek: true,
      startTime: true,
      endTime: true,
    },
  });

  const schedulesByStaffDow = new Map<
    string,
    Array<{ startTime: string; endTime: string }>
  >();
  for (const s of schedules) {
    const key = `${s.branchStaffId}:${s.dayOfWeek}`;
    const list = schedulesByStaffDow.get(key) ?? [];
    list.push({
      startTime: formatSqlTime(s.startTime),
      endTime: formatSqlTime(s.endTime),
    });
    schedulesByStaffDow.set(key, list);
  }

  const utcCache = new Map<string, TimeRangeMs[]>();
  for (const row of svcRows) {
    const cacheKey = `${row.assigned_staff_id}:${row.local_date}:${row.local_dow}`;
    let windows = utcCache.get(cacheKey);
    if (!windows) {
      const raw =
        schedulesByStaffDow.get(`${row.assigned_staff_id}:${row.local_dow}`) ??
        [];
      if (raw.length === 0) return true;
      windows = await convertLocalRangesToUtc(
        transaction,
        row.local_date,
        timezone,
        raw,
      );
      utcCache.set(cacheKey, windows);
    }
    if (
      !fitsInsideMergedWindows(
        windows,
        row.scheduled_start.getTime(),
        row.scheduled_end.getTime(),
      )
    ) {
      return true;
    }
  }
  return false;
};

const loadOperatingHoursMap = async (
  transaction: Prisma.TransactionClient,
  branchId: string,
) => {
  const rows = await transaction.branchOperatingHours.findMany({
    where: { branchId },
    orderBy: [{ dayOfWeek: "asc" }, { startTime: "asc" }, { id: "asc" }],
  });
  const byDow = new Map<
    number,
    { isClosed: boolean; ranges: Array<{ startTime: string; endTime: string }> }
  >();
  for (const row of rows) {
    const entry = byDow.get(row.dayOfWeek) ?? { isClosed: false, ranges: [] };
    if (row.isClosed) {
      entry.isClosed = true;
    } else {
      entry.ranges.push({
        startTime: formatSqlTime(row.startTime),
        endTime: formatSqlTime(row.endTime),
      });
    }
    byDow.set(row.dayOfWeek, entry);
  }
  return byDow;
};

/** Retrieves branch appointment configuration (or null if not yet created). */
export const getBranchAppointmentConfiguration = async (branchId: string) => {
  const branch = await ensureActiveBranch(prisma, branchId);
  if (!branch) return { status: "BRANCH_NOT_FOUND" as const };

  const config = await prisma.branchAppointmentConfiguration.findUnique({
    where: { branchId },
  });

  return {
    status: "OK" as const,
    data: {
      branchId,
      configuration: config ? toConfigResponse(config) : null,
    },
  };
};

export type UpsertBranchAppointmentConfigInput = {
  acceptsAppointments?: boolean;
  slotIntervalMinutes?: number;
  bufferMinutes?: number;
  bookingCutoffMinutes?: number;
  cancellationCutoffMinutes?: number;
  reschedulingCutoffMinutes?: number;
  maxAdvanceBookingDays?: number;
  timezone?: string;
  reason?: string;
};

/** Creates or updates BranchAppointmentConfiguration under branch lock with timezone and conflict checks. */
export const upsertBranchAppointmentConfiguration = async (
  branchId: string,
  actor: QueueOperationActor,
  input: UpsertBranchAppointmentConfigInput,
): Promise<
  | { status: "OK"; created: boolean; data: { branchId: string; configuration: AppointmentConfigSnapshot } }
  | { status: AppointmentConfigurationFailure }
> =>
  prisma.$transaction(async (transaction) => {
    await acquireBranchAppointmentLock(transaction, branchId);

    const branch = await ensureActiveBranch(transaction, branchId, {
      lockForShare: true,
    });
    if (!branch) return { status: "BRANCH_NOT_FOUND" };

    const existing = await transaction.branchAppointmentConfiguration.findUnique({
      where: { branchId },
    });

    let nextTimezone =
      existing?.timezone ?? DEFAULT_APPOINTMENT_CONFIG.timezone;
    if (input.timezone !== undefined) {
      const canonical = await resolveValidBranchTimezone(
        transaction,
        input.timezone,
      );
      if (!canonical) {
        return { status: "INVALID_TIMEZONE" };
      }
      nextTimezone = canonical;
    }

    const nextValues = {
      acceptsAppointments:
        input.acceptsAppointments ??
        existing?.acceptsAppointments ??
        DEFAULT_APPOINTMENT_CONFIG.acceptsAppointments,
      slotIntervalMinutes:
        input.slotIntervalMinutes ??
        existing?.slotIntervalMinutes ??
        DEFAULT_APPOINTMENT_CONFIG.slotIntervalMinutes,
      bufferMinutes:
        input.bufferMinutes ??
        existing?.bufferMinutes ??
        DEFAULT_APPOINTMENT_CONFIG.bufferMinutes,
      bookingCutoffMinutes:
        input.bookingCutoffMinutes ??
        existing?.bookingCutoffMinutes ??
        DEFAULT_APPOINTMENT_CONFIG.bookingCutoffMinutes,
      cancellationCutoffMinutes:
        input.cancellationCutoffMinutes ??
        existing?.cancellationCutoffMinutes ??
        DEFAULT_APPOINTMENT_CONFIG.cancellationCutoffMinutes,
      reschedulingCutoffMinutes:
        input.reschedulingCutoffMinutes ??
        existing?.reschedulingCutoffMinutes ??
        DEFAULT_APPOINTMENT_CONFIG.reschedulingCutoffMinutes,
      maxAdvanceBookingDays:
        input.maxAdvanceBookingDays ??
        existing?.maxAdvanceBookingDays ??
        DEFAULT_APPOINTMENT_CONFIG.maxAdvanceBookingDays,
      timezone: nextTimezone,
    };

    if (
      nextValues.slotIntervalMinutes <= 0 ||
      nextValues.bufferMinutes < 0 ||
      nextValues.bookingCutoffMinutes < 0 ||
      nextValues.cancellationCutoffMinutes < 0 ||
      nextValues.reschedulingCutoffMinutes < 0 ||
      nextValues.maxAdvanceBookingDays < 0
    ) {
      return { status: "INVALID_CONFIGURATION" };
    }

    if (existing && existing.timezone !== nextTimezone) {
      const opHoursMap = await loadOperatingHoursMap(transaction, branchId);
      const opConflict = await appointmentsConflictWithProposedOperatingHours(
        transaction,
        branchId,
        nextTimezone,
        null,
        opHoursMap,
      );
      if (opConflict) {
        return { status: "CONFIGURATION_CONFLICTS_WITH_APPOINTMENTS" };
      }
      const staffConflict = await appointmentsConflictWithStaffSchedulesInTimezone(
        transaction,
        branchId,
        nextTimezone,
      );
      if (staffConflict) {
        return { status: "CONFIGURATION_CONFLICTS_WITH_APPOINTMENTS" };
      }
      const fullDayClosureConflict = await transaction.$queryRaw<
        Array<{ id: string }>
      >`
        SELECT appt."id"
        FROM "appointments" AS appt
        INNER JOIN "branch_closures" AS c
          ON c."branch_id" = appt."branch_id"
         AND c."closure_date" = ((appt."scheduled_start" AT TIME ZONE 'UTC') AT TIME ZONE ${nextTimezone})::date
        WHERE appt."branch_id" = ${branchId}::uuid
          AND appt."status" = 'confirmed'
          AND appt."scheduled_end" > (clock_timestamp() AT TIME ZONE 'UTC')
        LIMIT 1
      `;
      if (fullDayClosureConflict.length > 0) {
        return { status: "CONFIGURATION_CONFLICTS_WITH_APPOINTMENTS" };
      }
    }

    const saved = existing
      ? await transaction.branchAppointmentConfiguration.update({
          where: { branchId },
          data: nextValues,
        })
      : await transaction.branchAppointmentConfiguration.create({
          data: {
            id: randomUUID(),
            branchId,
            ...nextValues,
          },
        });

    const newSnapshot = toConfigResponse(saved);
    await recordAppointmentConfigEvent(
      transaction,
      branchId,
      existing ? "CONFIGURATION_UPDATED" : "CONFIGURATION_CREATED",
      actor,
      {
        reason: input.reason ?? null,
        previousConfig: existing
          ? (toConfigResponse(existing) as Prisma.InputJsonValue)
          : undefined,
        newConfig: newSnapshot as Prisma.InputJsonValue,
      },
    );

    return {
      status: "OK",
      created: !existing,
      data: {
        branchId,
        configuration: newSnapshot,
      },
    };
  });

/** Lists branch operating hours ordered by dayOfWeek and startTime. */
export const listBranchOperatingHours = async (branchId: string) => {
  const branch = await ensureActiveBranch(prisma, branchId);
  if (!branch) return { status: "BRANCH_NOT_FOUND" as const };

  const rows = await prisma.branchOperatingHours.findMany({
    where: { branchId },
    orderBy: [{ dayOfWeek: "asc" }, { startTime: "asc" }, { id: "asc" }],
  });

  return {
    status: "OK" as const,
    data: {
      branchId,
      items: rows.map(toOperatingHoursItem),
    },
  };
};

const validateWeekdayCandidateSet = (
  ranges: Array<{
    id?: string;
    startTime: string;
    endTime: string;
    isClosed: boolean;
  }>,
): { ok: true } | { ok: false; status: "OPERATING_HOURS_CONFLICT" | "OPERATING_HOURS_OVERLAP" | "INVALID_CONFIGURATION" } => {
  const closedRows = ranges.filter((r) => r.isClosed);
  const openRows = ranges.filter((r) => !r.isClosed);
  if (closedRows.length > 1 || (closedRows.length > 0 && openRows.length > 0)) {
    return { ok: false, status: "OPERATING_HOURS_CONFLICT" };
  }
  const parsed = openRows.map((r) => ({
    start: timeStringToSeconds(r.startTime),
    end: timeStringToSeconds(r.endTime),
  }));
  if (parsed.some((p) => p.start >= p.end)) {
    return { ok: false, status: "INVALID_CONFIGURATION" };
  }
  parsed.sort((a, b) => a.start - b.start || a.end - b.end);
  for (let i = 1; i < parsed.length; i += 1) {
    if (parsed[i].start < parsed[i - 1].end) {
      return { ok: false, status: "OPERATING_HOURS_OVERLAP" };
    }
  }
  return { ok: true };
};

/** Creates a branch operating-hours range or closed-weekday entry. */
export const createBranchOperatingHours = async (
  branchId: string,
  actor: QueueOperationActor,
  input: {
    dayOfWeek: number;
    startTime?: string;
    endTime?: string;
    isClosed?: boolean;
    reason?: string;
  },
): Promise<
  | { status: "OK"; data: OperatingHoursItem }
  | { status: AppointmentConfigurationFailure }
> =>
  prisma.$transaction(async (transaction) => {
    await acquireBranchAppointmentLock(transaction, branchId);

    const branch = await ensureActiveBranch(transaction, branchId, {
      lockForShare: true,
    });
    if (!branch) return { status: "BRANCH_NOT_FOUND" };

    const isClosed = input.isClosed ?? false;
    const startTimeText = isClosed
      ? "00:00:00"
      : normalizeTimeString(input.startTime!);
    const endTimeText = isClosed
      ? "00:00:00"
      : normalizeTimeString(input.endTime!);

    const existingRows = await transaction.branchOperatingHours.findMany({
      where: { branchId, dayOfWeek: input.dayOfWeek },
      orderBy: [{ startTime: "asc" }, { id: "asc" }],
    });

    const candidateSet = [
      ...existingRows.map((r) => ({
        id: r.id,
        startTime: formatSqlTime(r.startTime),
        endTime: formatSqlTime(r.endTime),
        isClosed: r.isClosed,
      })),
      {
        startTime: startTimeText,
        endTime: endTimeText,
        isClosed,
      },
    ];
    const check = validateWeekdayCandidateSet(candidateSet);
    if (!check.ok) return { status: check.status };

    if (isClosed) {
      const timezone = await resolveBranchAppointmentTimezone(
        transaction,
        branchId,
      );
      const proposedMap = await loadOperatingHoursMap(transaction, branchId);
      proposedMap.set(input.dayOfWeek, { isClosed: true, ranges: [] });
      const conflict = await appointmentsConflictWithProposedOperatingHours(
        transaction,
        branchId,
        timezone,
        input.dayOfWeek,
        proposedMap,
      );
      if (conflict) {
        return { status: "OPERATING_HOURS_CONFLICT_WITH_APPOINTMENTS" };
      }
    }

    const created = await transaction.branchOperatingHours.create({
      data: {
        id: randomUUID(),
        branchId,
        dayOfWeek: input.dayOfWeek,
        startTime: parseTimeToDate(startTimeText),
        endTime: parseTimeToDate(endTimeText),
        isClosed,
      },
    });

    const item = toOperatingHoursItem(created);
    await recordAppointmentConfigEvent(
      transaction,
      branchId,
      "OPERATING_HOURS_CREATED",
      actor,
      {
        reason: input.reason ?? null,
        newConfig: item as Prisma.InputJsonValue,
      },
    );

    return { status: "OK", data: item };
  });

/** Updates an operating-hours entry while checking overlaps and existing confirmed appointments. */
export const updateBranchOperatingHours = async (
  branchId: string,
  operatingHoursId: string,
  actor: QueueOperationActor,
  input: {
    dayOfWeek?: number;
    startTime?: string;
    endTime?: string;
    isClosed?: boolean;
    reason?: string;
  },
): Promise<
  | { status: "OK"; data: OperatingHoursItem }
  | { status: AppointmentConfigurationFailure }
> =>
  prisma.$transaction(async (transaction) => {
    await acquireBranchAppointmentLock(transaction, branchId);

    const branch = await ensureActiveBranch(transaction, branchId, {
      lockForShare: true,
    });
    if (!branch) return { status: "BRANCH_NOT_FOUND" };

    const existing = await transaction.branchOperatingHours.findFirst({
      where: { id: operatingHoursId, branchId },
    });
    if (!existing) return { status: "OPERATING_HOURS_NOT_FOUND" };

    const nextDay = input.dayOfWeek ?? existing.dayOfWeek;
    const nextIsClosed = input.isClosed ?? existing.isClosed;
    const nextStartText = nextIsClosed
      ? "00:00:00"
      : normalizeTimeString(input.startTime ?? formatSqlTime(existing.startTime));
    const nextEndText = nextIsClosed
      ? "00:00:00"
      : normalizeTimeString(input.endTime ?? formatSqlTime(existing.endTime));

    const allRows = await transaction.branchOperatingHours.findMany({
      where: { branchId },
      orderBy: [{ dayOfWeek: "asc" }, { startTime: "asc" }, { id: "asc" }],
    });

    const targetDayCandidates = allRows
      .filter((r) => r.id !== operatingHoursId && r.dayOfWeek === nextDay)
      .map((r) => ({
        id: r.id,
        startTime: formatSqlTime(r.startTime),
        endTime: formatSqlTime(r.endTime),
        isClosed: r.isClosed,
      }));
    targetDayCandidates.push({
      id: operatingHoursId,
      startTime: nextStartText,
      endTime: nextEndText,
      isClosed: nextIsClosed,
    });

    const check = validateWeekdayCandidateSet(targetDayCandidates);
    if (!check.ok) return { status: check.status };

    const proposedMap = new Map<
      number,
      { isClosed: boolean; ranges: Array<{ startTime: string; endTime: string }> }
    >();
    for (const row of allRows) {
      if (row.id === operatingHoursId) continue;
      const entry = proposedMap.get(row.dayOfWeek) ?? {
        isClosed: false,
        ranges: [],
      };
      if (row.isClosed) entry.isClosed = true;
      else {
        entry.ranges.push({
          startTime: formatSqlTime(row.startTime),
          endTime: formatSqlTime(row.endTime),
        });
      }
      proposedMap.set(row.dayOfWeek, entry);
    }
    const targetEntry = proposedMap.get(nextDay) ?? {
      isClosed: false,
      ranges: [],
    };
    if (nextIsClosed) targetEntry.isClosed = true;
    else targetEntry.ranges.push({ startTime: nextStartText, endTime: nextEndText });
    proposedMap.set(nextDay, targetEntry);

    const timezone = await resolveBranchAppointmentTimezone(transaction, branchId);
    for (const dow of new Set([existing.dayOfWeek, nextDay])) {
      const conflict = await appointmentsConflictWithProposedOperatingHours(
        transaction,
        branchId,
        timezone,
        dow,
        proposedMap,
      );
      if (conflict) {
        return { status: "OPERATING_HOURS_CONFLICT_WITH_APPOINTMENTS" };
      }
    }

    const updated = await transaction.branchOperatingHours.update({
      where: { id: operatingHoursId },
      data: {
        dayOfWeek: nextDay,
        startTime: parseTimeToDate(nextStartText),
        endTime: parseTimeToDate(nextEndText),
        isClosed: nextIsClosed,
      },
    });

    const prevItem = toOperatingHoursItem(existing);
    const nextItem = toOperatingHoursItem(updated);
    await recordAppointmentConfigEvent(
      transaction,
      branchId,
      "OPERATING_HOURS_UPDATED",
      actor,
      {
        reason: input.reason ?? null,
        previousConfig: prevItem as Prisma.InputJsonValue,
        newConfig: nextItem as Prisma.InputJsonValue,
      },
    );

    return { status: "OK", data: nextItem };
  });

/** Deletes an operating-hours entry if no future confirmed appointments depend on it. */
export const deleteBranchOperatingHours = async (
  branchId: string,
  operatingHoursId: string,
  actor: QueueOperationActor,
  reason: string | null = null,
): Promise<
  | { status: "OK"; data: { deletedId: string } }
  | { status: AppointmentConfigurationFailure }
> =>
  prisma.$transaction(async (transaction) => {
    await acquireBranchAppointmentLock(transaction, branchId);

    const branch = await ensureActiveBranch(transaction, branchId, {
      lockForShare: true,
    });
    if (!branch) return { status: "BRANCH_NOT_FOUND" };

    const existing = await transaction.branchOperatingHours.findFirst({
      where: { id: operatingHoursId, branchId },
    });
    if (!existing) return { status: "OPERATING_HOURS_NOT_FOUND" };

    const remainingRows = await transaction.branchOperatingHours.findMany({
      where: {
        branchId,
        dayOfWeek: existing.dayOfWeek,
        id: { not: operatingHoursId },
      },
    });
    const proposedMap = await loadOperatingHoursMap(transaction, branchId);
    const dayEntry: {
      isClosed: boolean;
      ranges: Array<{ startTime: string; endTime: string }>;
    } = { isClosed: false, ranges: [] };
    for (const r of remainingRows) {
      if (r.isClosed) dayEntry.isClosed = true;
      else {
        dayEntry.ranges.push({
          startTime: formatSqlTime(r.startTime),
          endTime: formatSqlTime(r.endTime),
        });
      }
    }
    proposedMap.set(existing.dayOfWeek, dayEntry);

    const timezone = await resolveBranchAppointmentTimezone(transaction, branchId);
    const conflict = await appointmentsConflictWithProposedOperatingHours(
      transaction,
      branchId,
      timezone,
      existing.dayOfWeek,
      proposedMap,
    );
    if (conflict) {
      return { status: "OPERATING_HOURS_CONFLICT_WITH_APPOINTMENTS" };
    }

    await transaction.branchOperatingHours.delete({
      where: { id: operatingHoursId },
    });

    await recordAppointmentConfigEvent(
      transaction,
      branchId,
      "OPERATING_HOURS_DELETED",
      actor,
      {
        reason,
        previousConfig: toOperatingHoursItem(existing) as Prisma.InputJsonValue,
      },
    );

    return { status: "OK", data: { deletedId: operatingHoursId } };
  });

/** Atomically replaces all operating-hours entries for a weekday (closed or multiple open ranges). */
export const replaceWeekdayOperatingHours = async (
  branchId: string,
  dayOfWeek: number,
  actor: QueueOperationActor,
  input: {
    isClosed: boolean;
    ranges?: Array<{ startTime: string; endTime: string }>;
    reason?: string;
  },
): Promise<
  | { status: "OK"; data: { branchId: string; dayOfWeek: number; items: OperatingHoursItem[] } }
  | { status: AppointmentConfigurationFailure }
> =>
  prisma.$transaction(async (transaction) => {
    await acquireBranchAppointmentLock(transaction, branchId);

    const branch = await ensureActiveBranch(transaction, branchId, {
      lockForShare: true,
    });
    if (!branch) return { status: "BRANCH_NOT_FOUND" };

    const normalizedRanges = input.isClosed
      ? [
          {
            startTime: "00:00:00",
            endTime: "00:00:00",
            isClosed: true,
          },
        ]
      : (input.ranges ?? []).map((r) => ({
          startTime: normalizeTimeString(r.startTime),
          endTime: normalizeTimeString(r.endTime),
          isClosed: false,
        }));

    if (!input.isClosed && normalizedRanges.length === 0) {
      return { status: "INVALID_CONFIGURATION" };
    }

    const check = validateWeekdayCandidateSet(normalizedRanges);
    if (!check.ok) return { status: check.status };

    const proposedMap = await loadOperatingHoursMap(transaction, branchId);
    proposedMap.set(dayOfWeek, {
      isClosed: input.isClosed,
      ranges: input.isClosed
        ? []
        : normalizedRanges.map((r) => ({
            startTime: r.startTime,
            endTime: r.endTime,
          })),
    });

    const timezone = await resolveBranchAppointmentTimezone(transaction, branchId);
    const conflict = await appointmentsConflictWithProposedOperatingHours(
      transaction,
      branchId,
      timezone,
      dayOfWeek,
      proposedMap,
    );
    if (conflict) {
      return { status: "OPERATING_HOURS_CONFLICT_WITH_APPOINTMENTS" };
    }

    const previousRows = await transaction.branchOperatingHours.findMany({
      where: { branchId, dayOfWeek },
      orderBy: [{ startTime: "asc" }, { id: "asc" }],
    });

    await transaction.branchOperatingHours.deleteMany({
      where: { branchId, dayOfWeek },
    });

    const createdRows: OperatingHoursItem[] = [];
    for (const r of normalizedRanges) {
      const created = await transaction.branchOperatingHours.create({
        data: {
          id: randomUUID(),
          branchId,
          dayOfWeek,
          startTime: parseTimeToDate(r.startTime),
          endTime: parseTimeToDate(r.endTime),
          isClosed: r.isClosed,
        },
      });
      createdRows.push(toOperatingHoursItem(created));
    }

    await recordAppointmentConfigEvent(
      transaction,
      branchId,
      "WEEKDAY_OPERATING_HOURS_REPLACED",
      actor,
      {
        reason: input.reason ?? null,
        previousConfig: previousRows.map(toOperatingHoursItem) as Prisma.InputJsonValue,
        newConfig: createdRows as Prisma.InputJsonValue,
      },
    );

    return {
      status: "OK",
      data: {
        branchId,
        dayOfWeek,
        items: createdRows,
      },
    };
  });

type ClosurePageRow = {
  id: string | null;
  totalCount: bigint;
};

/** Lists paginated branch closures ordered chronologically. */
export const listBranchClosures = async (
  branchId: string,
  pagination: PaginationQuery,
) => {
  const branch = await ensureActiveBranch(prisma, branchId);
  if (!branch) return { status: "BRANCH_NOT_FOUND" as const };

  const offset = (pagination.page - 1) * pagination.limit;
  const pageRows = await prisma.$queryRaw<ClosurePageRow[]>`
    WITH filtered AS (
      SELECT
        "id",
        COALESCE("starts_at", "closure_date"::timestamp) AS sort_at
      FROM "branch_closures"
      WHERE "branch_id" = ${branchId}::uuid
    ),
    totals AS (
      SELECT COUNT(*) AS "totalCount" FROM filtered
    ),
    paged AS (
      SELECT "id", "sort_at"
      FROM filtered
      ORDER BY "sort_at" ASC, "id" ASC
      LIMIT ${pagination.limit}
      OFFSET ${offset}
    )
    SELECT totals."totalCount", paged."id"
    FROM totals
    LEFT JOIN paged ON TRUE
    ORDER BY paged."sort_at" ASC NULLS LAST, paged."id" ASC NULLS LAST
  `;

  const total = Number(pageRows[0]?.totalCount ?? 0n);
  const totalPages = Math.ceil(total / pagination.limit);
  const hasNext = pagination.page < totalPages;
  const orderedIds = pageRows
    .map((r) => r.id)
    .filter((id): id is string => id !== null);

  if (orderedIds.length === 0) {
    return {
      status: "OK" as const,
      data: {
        items: [] as ClosureItem[],
        pagination: {
          page: pagination.page,
          limit: pagination.limit,
          total,
          totalPages,
          hasNext,
        },
      },
    };
  }

  const records = await prisma.branchClosure.findMany({
    where: { id: { in: orderedIds }, branchId },
  });
  const byId = new Map(records.map((r) => [r.id, toClosureItem(r)]));
  const items = orderedIds
    .map((id) => byId.get(id))
    .filter((item): item is ClosureItem => item !== undefined);

  return {
    status: "OK" as const,
    data: {
      items,
      pagination: {
        page: pagination.page,
        limit: pagination.limit,
        total,
        totalPages,
        hasNext,
      },
    },
  };
};

const closureConflictsWithConfirmedAppointments = async (
  transaction: Prisma.TransactionClient,
  branchId: string,
  timezone: string,
  spec: { closureDate?: string; startsAt?: Date; endsAt?: Date },
): Promise<boolean> => {
  if (spec.closureDate) {
    const rows = await transaction.$queryRaw<Array<{ id: string }>>`
      SELECT "id"
      FROM "appointments"
      WHERE "branch_id" = ${branchId}::uuid
        AND "status" = 'confirmed'
        AND "scheduled_end" > (clock_timestamp() AT TIME ZONE 'UTC')
        AND "scheduled_start" < ((((${spec.closureDate}::date + 1))::timestamp) AT TIME ZONE ${timezone} AT TIME ZONE 'UTC')
        AND "scheduled_end" > (((${spec.closureDate}::date)::timestamp) AT TIME ZONE ${timezone} AT TIME ZONE 'UTC')
      LIMIT 1
    `;
    return rows.length > 0;
  }

  const rows = await transaction.$queryRaw<Array<{ id: string }>>`
    SELECT "id"
    FROM "appointments"
    WHERE "branch_id" = ${branchId}::uuid
      AND "status" = 'confirmed'
      AND "scheduled_end" > (clock_timestamp() AT TIME ZONE 'UTC')
      AND "scheduled_start" < ${spec.endsAt!}
      AND "scheduled_end" > ${spec.startsAt!}
    LIMIT 1
  `;
  return rows.length > 0;
};

/** Creates a full-day or date/time-range closure if it does not conflict with confirmed appointments. */
export const createBranchClosure = async (
  branchId: string,
  actor: QueueOperationActor,
  input: {
    closureDate?: string;
    startsAt?: Date;
    endsAt?: Date;
    reason?: string;
  },
): Promise<
  | { status: "OK"; data: ClosureItem }
  | { status: AppointmentConfigurationFailure }
> =>
  prisma.$transaction(async (transaction) => {
    await acquireBranchAppointmentLock(transaction, branchId);

    const branch = await ensureActiveBranch(transaction, branchId, {
      lockForShare: true,
    });
    if (!branch) return { status: "BRANCH_NOT_FOUND" };

    if (input.closureDate) {
      const existingFull = await transaction.branchClosure.findFirst({
        where: {
          branchId,
          closureDate: new Date(`${input.closureDate}T00:00:00.000Z`),
        },
        select: { id: true },
      });
      if (existingFull) {
        return { status: "CLOSURE_ALREADY_EXISTS" };
      }
    }

    const timezone = await resolveBranchAppointmentTimezone(transaction, branchId);
    const conflict = await closureConflictsWithConfirmedAppointments(
      transaction,
      branchId,
      timezone,
      input,
    );
    if (conflict) {
      return { status: "CLOSURE_CONFLICTS_WITH_APPOINTMENTS" };
    }

    const created = await transaction.branchClosure.create({
      data: {
        id: randomUUID(),
        branchId,
        closureDate: input.closureDate
          ? new Date(`${input.closureDate}T00:00:00.000Z`)
          : null,
        startsAt: input.startsAt ?? null,
        endsAt: input.endsAt ?? null,
        reason: input.reason ?? null,
      },
    });

    const item = toClosureItem(created);
    await recordAppointmentConfigEvent(
      transaction,
      branchId,
      "CLOSURE_CREATED",
      actor,
      {
        reason: input.reason ?? null,
        newConfig: item as Prisma.InputJsonValue,
      },
    );

    return { status: "OK", data: item };
  });

/** Updates an existing branch closure while guarding against confirmed appointment conflicts. */
export const updateBranchClosure = async (
  branchId: string,
  closureId: string,
  actor: QueueOperationActor,
  input: {
    closureDate?: string;
    startsAt?: Date;
    endsAt?: Date;
    reason?: string;
  },
): Promise<
  | { status: "OK"; data: ClosureItem }
  | { status: AppointmentConfigurationFailure }
> =>
  prisma.$transaction(async (transaction) => {
    await acquireBranchAppointmentLock(transaction, branchId);

    const branch = await ensureActiveBranch(transaction, branchId, {
      lockForShare: true,
    });
    if (!branch) return { status: "BRANCH_NOT_FOUND" };

    const existing = await transaction.branchClosure.findFirst({
      where: { id: closureId, branchId },
    });
    if (!existing) return { status: "CLOSURE_NOT_FOUND" };

    const hasDateInput = input.closureDate !== undefined;
    const hasRangeInput =
      input.startsAt !== undefined || input.endsAt !== undefined;

    let nextClosureDate: Date | null;
    let nextStartsAt: Date | null;
    let nextEndsAt: Date | null;

    if (hasDateInput) {
      nextClosureDate = new Date(`${input.closureDate!}T00:00:00.000Z`);
      nextStartsAt = null;
      nextEndsAt = null;
    } else if (hasRangeInput) {
      nextClosureDate = null;
      nextStartsAt = input.startsAt ?? existing.startsAt;
      nextEndsAt = input.endsAt ?? existing.endsAt;
      if (!nextStartsAt || !nextEndsAt || nextStartsAt >= nextEndsAt) {
        return { status: "INVALID_CONFIGURATION" };
      }
    } else {
      nextClosureDate = existing.closureDate;
      nextStartsAt = existing.startsAt;
      nextEndsAt = existing.endsAt;
    }

    if (nextClosureDate) {
      const duplicate = await transaction.branchClosure.findFirst({
        where: {
          branchId,
          closureDate: nextClosureDate,
          id: { not: closureId },
        },
        select: { id: true },
      });
      if (duplicate) {
        return { status: "CLOSURE_ALREADY_EXISTS" };
      }
    }

    const timezone = await resolveBranchAppointmentTimezone(transaction, branchId);
    const conflict = await closureConflictsWithConfirmedAppointments(
      transaction,
      branchId,
      timezone,
      nextClosureDate
        ? { closureDate: nextClosureDate.toISOString().slice(0, 10) }
        : { startsAt: nextStartsAt!, endsAt: nextEndsAt! },
    );
    if (conflict) {
      return { status: "CLOSURE_CONFLICTS_WITH_APPOINTMENTS" };
    }

    const updated = await transaction.branchClosure.update({
      where: { id: closureId },
      data: {
        closureDate: nextClosureDate,
        startsAt: nextStartsAt,
        endsAt: nextEndsAt,
        ...(input.reason !== undefined ? { reason: input.reason } : {}),
      },
    });

    const nextItem = toClosureItem(updated);
    await recordAppointmentConfigEvent(
      transaction,
      branchId,
      "CLOSURE_UPDATED",
      actor,
      {
        reason: input.reason ?? null,
        previousConfig: toClosureItem(existing) as Prisma.InputJsonValue,
        newConfig: nextItem as Prisma.InputJsonValue,
      },
    );

    return { status: "OK", data: nextItem };
  });

/** Deletes a branch closure and audits the change. */
export const deleteBranchClosure = async (
  branchId: string,
  closureId: string,
  actor: QueueOperationActor,
  reason: string | null = null,
): Promise<
  | { status: "OK"; data: { deletedId: string } }
  | { status: AppointmentConfigurationFailure }
> =>
  prisma.$transaction(async (transaction) => {
    await acquireBranchAppointmentLock(transaction, branchId);

    const branch = await ensureActiveBranch(transaction, branchId, {
      lockForShare: true,
    });
    if (!branch) return { status: "BRANCH_NOT_FOUND" };

    const existing = await transaction.branchClosure.findFirst({
      where: { id: closureId, branchId },
    });
    if (!existing) return { status: "CLOSURE_NOT_FOUND" };

    await transaction.branchClosure.delete({
      where: { id: closureId },
    });

    await recordAppointmentConfigEvent(
      transaction,
      branchId,
      "CLOSURE_DELETED",
      actor,
      {
        reason,
        previousConfig: toClosureItem(existing) as Prisma.InputJsonValue,
      },
    );

    return { status: "OK", data: { deletedId: closureId } };
  });
