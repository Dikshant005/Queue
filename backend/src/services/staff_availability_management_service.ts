import { randomUUID } from "node:crypto";
import type { Prisma } from "../../generated/prisma/client.js";
import { prisma } from "../lib/prisma.js";
import {
  acquireBranchAppointmentLock,
  mergeIntervals,
  type TimeRangeMs,
} from "./appointment_scheduling_service.js";
import {
  ensureActiveBranch,
  formatSqlTime,
  normalizeTimeString,
  parseTimeToDate,
  recordAppointmentConfigEvent,
  resolveBranchAppointmentTimezone,
  timeStringToSeconds,
} from "./appointment_configuration_service.js";
import type { QueueOperationActor } from "./queue_lifecycle_helpers.js";
import type { PaginationQuery } from "../validators/discovery_validator.js";

export type StaffAvailabilityFailure =
  | "BRANCH_NOT_FOUND"
  | "STAFF_NOT_FOUND"
  | "STAFF_INACTIVE"
  | "INVALID_CONFIGURATION"
  | "STAFF_SCHEDULE_NOT_FOUND"
  | "STAFF_SCHEDULE_OVERLAP"
  | "STAFF_SCHEDULE_CONFLICTS_WITH_APPOINTMENTS"
  | "BRANCH_SERVICE_NOT_FOUND"
  | "STAFF_SERVICE_ALREADY_ASSIGNED"
  | "STAFF_SERVICE_NOT_FOUND"
  | "STAFF_QUALIFICATION_CONFLICTS_WITH_APPOINTMENTS"
  | "STAFF_DEACTIVATION_CONFLICTS_WITH_APPOINTMENTS"
  | "STAFF_HAS_ACTIVE_QUEUE_ENTRIES";

export type StaffScheduleItem = {
  id: string;
  branchStaffId: string;
  dayOfWeek: number;
  startTime: string;
  endTime: string;
  isAvailable: boolean;
};

export type StaffServiceItem = {
  branchServiceId: string;
  serviceId: string;
  name: string;
  price: number;
  durationMinutes: number;
  appointmentEnabled: boolean;
  isActive: boolean;
};

export type BranchStaffSummary = {
  id: string;
  branchId: string;
  status: string;
  businessRole: string;
  user: {
    id: string;
    fullName: string;
    status: string;
  };
  queueRoles: string[];
  services: StaffServiceItem[];
  schedules: StaffScheduleItem[];
};

const toStaffScheduleItem = (row: {
  id: string;
  branchStaffId: string;
  dayOfWeek: number;
  startTime: Date;
  endTime: Date;
  isAvailable: boolean;
}): StaffScheduleItem => ({
  id: row.id,
  branchStaffId: row.branchStaffId,
  dayOfWeek: row.dayOfWeek,
  startTime: formatSqlTime(row.startTime),
  endTime: formatSqlTime(row.endTime),
  isAvailable: row.isAvailable,
});

const staffDetailSelect = {
  id: true,
  branchId: true,
  status: true,
  member: {
    select: {
      businessId: true,
      role: true,
      user: {
        select: {
          id: true,
          fullName: true,
          status: true,
        },
      },
    },
  },
  queueRoles: {
    where: { revokedAt: null },
    orderBy: { role: "asc" as const },
    select: { role: true },
  },
  staffServices: {
    orderBy: { branchService: { service: { name: "asc" as const } } },
    select: {
      branchService: {
        select: {
          id: true,
          serviceId: true,
          price: true,
          durationMinutes: true,
          appointmentEnabled: true,
          isActive: true,
          service: { select: { name: true } },
        },
      },
    },
  },
  staffSchedules: {
    orderBy: [{ dayOfWeek: "asc" as const }, { startTime: "asc" as const }, { id: "asc" as const }],
    select: {
      id: true,
      branchStaffId: true,
      dayOfWeek: true,
      startTime: true,
      endTime: true,
      isAvailable: true,
    },
  },
} satisfies Prisma.BranchStaffSelect;

type StaffDetailRecord = Prisma.BranchStaffGetPayload<{
  select: typeof staffDetailSelect;
}>;

const serializeBranchStaff = (record: StaffDetailRecord): BranchStaffSummary => ({
  id: record.id,
  branchId: record.branchId,
  status: record.status,
  businessRole: record.member.role,
  user: {
    id: record.member.user.id,
    fullName: record.member.user.fullName,
    status: record.member.user.status,
  },
  queueRoles: record.queueRoles.map((r) => r.role),
  services: record.staffServices.map(({ branchService }) => ({
    branchServiceId: branchService.id,
    serviceId: branchService.serviceId,
    name: branchService.service.name,
    price: branchService.price.toNumber(),
    durationMinutes: branchService.durationMinutes,
    appointmentEnabled: branchService.appointmentEnabled,
    isActive: branchService.isActive,
  })),
  schedules: record.staffSchedules.map(toStaffScheduleItem),
});

const loadScopedStaff = async (
  transaction: Prisma.TransactionClient,
  branchId: string,
  businessId: string,
  staffId: string,
  options: { lockForUpdate?: boolean } = {},
) => {
  if (options.lockForUpdate) {
    await transaction.$queryRaw<Array<{ id: string }>>`
      SELECT staff."id"
      FROM "branch_staff" AS staff
      INNER JOIN "business_members" AS member
        ON member."id" = staff."member_id"
      WHERE staff."id" = ${staffId}::uuid
        AND staff."branch_id" = ${branchId}::uuid
        AND member."business_id" = ${businessId}::uuid
      FOR UPDATE OF staff
    `;
  }

  const staff = await transaction.branchStaff.findFirst({
    where: {
      id: staffId,
      branchId,
      member: { is: { businessId } },
    },
    select: {
      id: true,
      branchId: true,
      status: true,
      member: {
        select: {
          businessId: true,
          user: { select: { id: true, status: true } },
        },
      },
    },
  });
  return staff;
};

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

const staffScheduleConflictsWithAppointments = async (
  transaction: Prisma.TransactionClient,
  branchId: string,
  staffId: string,
  timezone: string,
  targetDow: number,
  proposedAvailableRanges: Array<{ startTime: string; endTime: string }>,
): Promise<boolean> => {
  const apptSvcRows = await transaction.$queryRaw<
    Array<{
      id: string;
      scheduled_start: Date;
      scheduled_end: Date;
      local_date: string;
      local_dow: number;
    }>
  >`
    SELECT
      appt_svc."id",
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
      AND appt_svc."assigned_staff_id" = ${staffId}::uuid
      AND appt_svc."scheduled_end" > (clock_timestamp() AT TIME ZONE 'UTC')
    FOR SHARE OF appt_svc
  `;

  const relevant = apptSvcRows.filter((r) => r.local_dow === targetDow);
  if (relevant.length === 0) return false;
  if (proposedAvailableRanges.length === 0) return true;

  const utcCache = new Map<string, TimeRangeMs[]>();
  for (const svc of relevant) {
    let windows = utcCache.get(svc.local_date);
    if (!windows) {
      windows = await convertLocalRangesToUtc(
        transaction,
        svc.local_date,
        timezone,
        proposedAvailableRanges,
      );
      utcCache.set(svc.local_date, windows);
    }
    const startMs = svc.scheduled_start.getTime();
    const endMs = svc.scheduled_end.getTime();
    if (!windows.some((w) => startMs >= w.startMs && endMs <= w.endMs)) {
      return true;
    }
  }
  return false;
};

const validateNonOverlappingSchedules = (
  ranges: Array<{ startTime: string; endTime: string }>,
): "OK" | "INVALID_CONFIGURATION" | "STAFF_SCHEDULE_OVERLAP" => {
  const parsed = ranges.map((r) => ({
    start: timeStringToSeconds(r.startTime),
    end: timeStringToSeconds(r.endTime),
  }));
  if (parsed.some((p) => p.start >= p.end)) {
    return "INVALID_CONFIGURATION";
  }
  parsed.sort((a, b) => a.start - b.start || a.end - b.end);
  for (let i = 1; i < parsed.length; i += 1) {
    if (parsed[i].start < parsed[i - 1].end) {
      return "STAFF_SCHEDULE_OVERLAP";
    }
  }
  return "OK";
};

type StaffPageRow = {
  id: string | null;
  totalCount: bigint;
};

/** Lists paginated staff members belonging to a branch and its owning business. */
export const listBranchStaff = async (
  branchId: string,
  pagination: PaginationQuery,
) => {
  const branch = await ensureActiveBranch(prisma, branchId);
  if (!branch) return { status: "BRANCH_NOT_FOUND" as const };

  const offset = (pagination.page - 1) * pagination.limit;
  const pageRows = await prisma.$queryRaw<StaffPageRow[]>`
    WITH filtered AS (
      SELECT staff."id", usr."full_name"
      FROM "branch_staff" AS staff
      INNER JOIN "business_members" AS member
        ON member."id" = staff."member_id"
       AND member."business_id" = ${branch.businessId}::uuid
      INNER JOIN "users" AS usr
        ON usr."id" = member."user_id"
      WHERE staff."branch_id" = ${branchId}::uuid
    ),
    totals AS (
      SELECT COUNT(*) AS "totalCount" FROM filtered
    ),
    paged AS (
      SELECT "id", "full_name"
      FROM filtered
      ORDER BY "full_name" ASC, "id" ASC
      LIMIT ${pagination.limit}
      OFFSET ${offset}
    )
    SELECT totals."totalCount", paged."id"
    FROM totals
    LEFT JOIN paged ON TRUE
    ORDER BY paged."full_name" ASC NULLS LAST, paged."id" ASC NULLS LAST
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
        items: [] as BranchStaffSummary[],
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

  const records = await prisma.branchStaff.findMany({
    where: {
      id: { in: orderedIds },
      branchId,
      member: { is: { businessId: branch.businessId } },
    },
    select: staffDetailSelect,
  });
  const byId = new Map(
    records.map((r) => [r.id, serializeBranchStaff(r)]),
  );
  const items = orderedIds
    .map((id) => byId.get(id))
    .filter((item): item is BranchStaffSummary => item !== undefined);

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

/** Retrieves one branch staff member's availability schedules and qualified services. */
export const getBranchStaffAvailability = async (
  branchId: string,
  staffId: string,
) => {
  const branch = await ensureActiveBranch(prisma, branchId);
  if (!branch) return { status: "BRANCH_NOT_FOUND" as const };

  const record = await prisma.branchStaff.findFirst({
    where: {
      id: staffId,
      branchId,
      member: { is: { businessId: branch.businessId } },
    },
    select: staffDetailSelect,
  });
  if (!record) return { status: "STAFF_NOT_FOUND" as const };

  return {
    status: "OK" as const,
    data: serializeBranchStaff(record),
  };
};

/** Creates a weekly StaffSchedule entry for an active staff member. */
export const createStaffSchedule = async (
  branchId: string,
  staffId: string,
  actor: QueueOperationActor,
  input: {
    dayOfWeek: number;
    startTime: string;
    endTime: string;
    isAvailable?: boolean;
    reason?: string;
  },
): Promise<
  | { status: "OK"; data: StaffScheduleItem }
  | { status: StaffAvailabilityFailure }
> =>
  prisma.$transaction(async (transaction) => {
    await acquireBranchAppointmentLock(transaction, branchId);

    const branch = await ensureActiveBranch(transaction, branchId, {
      lockForShare: true,
    });
    if (!branch) return { status: "BRANCH_NOT_FOUND" };

    const staff = await loadScopedStaff(
      transaction,
      branchId,
      branch.businessId,
      staffId,
      { lockForUpdate: true },
    );
    if (!staff) return { status: "STAFF_NOT_FOUND" };
    if (staff.status !== "active" || staff.member.user.status !== "active") {
      return { status: "STAFF_INACTIVE" };
    }

    const startTimeText = normalizeTimeString(input.startTime);
    const endTimeText = normalizeTimeString(input.endTime);

    const existing = await transaction.staffSchedule.findMany({
      where: { branchStaffId: staffId, dayOfWeek: input.dayOfWeek },
      orderBy: [{ startTime: "asc" }, { id: "asc" }],
    });

    const validation = validateNonOverlappingSchedules([
      ...existing.map((s) => ({
        startTime: formatSqlTime(s.startTime),
        endTime: formatSqlTime(s.endTime),
      })),
      { startTime: startTimeText, endTime: endTimeText },
    ]);
    if (validation !== "OK") return { status: validation };

    const created = await transaction.staffSchedule.create({
      data: {
        id: randomUUID(),
        branchStaffId: staffId,
        dayOfWeek: input.dayOfWeek,
        startTime: parseTimeToDate(startTimeText),
        endTime: parseTimeToDate(endTimeText),
        isAvailable: input.isAvailable ?? true,
      },
    });

    const item = toStaffScheduleItem(created);
    await recordAppointmentConfigEvent(
      transaction,
      branchId,
      "STAFF_SCHEDULE_CREATED",
      actor,
      {
        reason: input.reason ?? null,
        newConfig: item as Prisma.InputJsonValue,
      },
    );

    return { status: "OK", data: item };
  });

/** Updates a StaffSchedule entry after verifying overlaps and confirmed appointment safety. */
export const updateStaffSchedule = async (
  branchId: string,
  staffId: string,
  scheduleId: string,
  actor: QueueOperationActor,
  input: {
    dayOfWeek?: number;
    startTime?: string;
    endTime?: string;
    isAvailable?: boolean;
    reason?: string;
  },
): Promise<
  | { status: "OK"; data: StaffScheduleItem }
  | { status: StaffAvailabilityFailure }
> =>
  prisma.$transaction(async (transaction) => {
    await acquireBranchAppointmentLock(transaction, branchId);

    const branch = await ensureActiveBranch(transaction, branchId, {
      lockForShare: true,
    });
    if (!branch) return { status: "BRANCH_NOT_FOUND" };

    const staff = await loadScopedStaff(
      transaction,
      branchId,
      branch.businessId,
      staffId,
      { lockForUpdate: true },
    );
    if (!staff) return { status: "STAFF_NOT_FOUND" };
    if (staff.status !== "active" || staff.member.user.status !== "active") {
      return { status: "STAFF_INACTIVE" };
    }

    const existing = await transaction.staffSchedule.findFirst({
      where: { id: scheduleId, branchStaffId: staffId },
    });
    if (!existing) return { status: "STAFF_SCHEDULE_NOT_FOUND" };

    const nextDay = input.dayOfWeek ?? existing.dayOfWeek;
    const nextStart = normalizeTimeString(
      input.startTime ?? formatSqlTime(existing.startTime),
    );
    const nextEnd = normalizeTimeString(
      input.endTime ?? formatSqlTime(existing.endTime),
    );
    const nextAvailable = input.isAvailable ?? existing.isAvailable;

    const allSchedules = await transaction.staffSchedule.findMany({
      where: { branchStaffId: staffId },
      orderBy: [{ dayOfWeek: "asc" }, { startTime: "asc" }, { id: "asc" }],
    });

    const targetDayAll = allSchedules
      .filter((s) => s.id !== scheduleId && s.dayOfWeek === nextDay)
      .map((s) => ({
        startTime: formatSqlTime(s.startTime),
        endTime: formatSqlTime(s.endTime),
        isAvailable: s.isAvailable,
      }));
    targetDayAll.push({
      startTime: nextStart,
      endTime: nextEnd,
      isAvailable: nextAvailable,
    });

    const validation = validateNonOverlappingSchedules(targetDayAll);
    if (validation !== "OK") return { status: validation };

    const timezone = await resolveBranchAppointmentTimezone(transaction, branchId);
    for (const dow of new Set([existing.dayOfWeek, nextDay])) {
      const availableRanges = allSchedules
        .filter((s) => s.id !== scheduleId && s.dayOfWeek === dow && s.isAvailable)
        .map((s) => ({
          startTime: formatSqlTime(s.startTime),
          endTime: formatSqlTime(s.endTime),
        }));
      if (dow === nextDay && nextAvailable) {
        availableRanges.push({ startTime: nextStart, endTime: nextEnd });
      }
      const conflict = await staffScheduleConflictsWithAppointments(
        transaction,
        branchId,
        staffId,
        timezone,
        dow,
        availableRanges,
      );
      if (conflict) {
        return { status: "STAFF_SCHEDULE_CONFLICTS_WITH_APPOINTMENTS" };
      }
    }

    const updated = await transaction.staffSchedule.update({
      where: { id: scheduleId },
      data: {
        dayOfWeek: nextDay,
        startTime: parseTimeToDate(nextStart),
        endTime: parseTimeToDate(nextEnd),
        isAvailable: nextAvailable,
      },
    });

    const nextItem = toStaffScheduleItem(updated);
    await recordAppointmentConfigEvent(
      transaction,
      branchId,
      "STAFF_SCHEDULE_UPDATED",
      actor,
      {
        reason: input.reason ?? null,
        previousConfig: toStaffScheduleItem(existing) as Prisma.InputJsonValue,
        newConfig: nextItem as Prisma.InputJsonValue,
      },
    );

    return { status: "OK", data: nextItem };
  });

/** Deletes a StaffSchedule entry if no future confirmed appointments depend on it. */
export const deleteStaffSchedule = async (
  branchId: string,
  staffId: string,
  scheduleId: string,
  actor: QueueOperationActor,
  reason: string | null = null,
): Promise<
  | { status: "OK"; data: { deletedId: string } }
  | { status: StaffAvailabilityFailure }
> =>
  prisma.$transaction(async (transaction) => {
    await acquireBranchAppointmentLock(transaction, branchId);

    const branch = await ensureActiveBranch(transaction, branchId, {
      lockForShare: true,
    });
    if (!branch) return { status: "BRANCH_NOT_FOUND" };

    const staff = await loadScopedStaff(
      transaction,
      branchId,
      branch.businessId,
      staffId,
      { lockForUpdate: true },
    );
    if (!staff) return { status: "STAFF_NOT_FOUND" };

    const existing = await transaction.staffSchedule.findFirst({
      where: { id: scheduleId, branchStaffId: staffId },
    });
    if (!existing) return { status: "STAFF_SCHEDULE_NOT_FOUND" };

    const remainingAvailable = await transaction.staffSchedule.findMany({
      where: {
        branchStaffId: staffId,
        dayOfWeek: existing.dayOfWeek,
        isAvailable: true,
        id: { not: scheduleId },
      },
    });

    const timezone = await resolveBranchAppointmentTimezone(transaction, branchId);
    const conflict = await staffScheduleConflictsWithAppointments(
      transaction,
      branchId,
      staffId,
      timezone,
      existing.dayOfWeek,
      remainingAvailable.map((s) => ({
        startTime: formatSqlTime(s.startTime),
        endTime: formatSqlTime(s.endTime),
      })),
    );
    if (conflict) {
      return { status: "STAFF_SCHEDULE_CONFLICTS_WITH_APPOINTMENTS" };
    }

    await transaction.staffSchedule.delete({
      where: { id: scheduleId },
    });

    await recordAppointmentConfigEvent(
      transaction,
      branchId,
      "STAFF_SCHEDULE_DELETED",
      actor,
      {
        reason,
        previousConfig: toStaffScheduleItem(existing) as Prisma.InputJsonValue,
      },
    );

    return { status: "OK", data: { deletedId: scheduleId } };
  });

/** Atomically replaces all StaffSchedule entries for a weekday after verifying appointment safety. */
export const replaceStaffWeekdaySchedules = async (
  branchId: string,
  staffId: string,
  dayOfWeek: number,
  actor: QueueOperationActor,
  input: {
    ranges: Array<{ startTime: string; endTime: string; isAvailable?: boolean }>;
    reason?: string;
  },
): Promise<
  | { status: "OK"; data: { branchStaffId: string; dayOfWeek: number; items: StaffScheduleItem[] } }
  | { status: StaffAvailabilityFailure }
> =>
  prisma.$transaction(async (transaction) => {
    await acquireBranchAppointmentLock(transaction, branchId);

    const branch = await ensureActiveBranch(transaction, branchId, {
      lockForShare: true,
    });
    if (!branch) return { status: "BRANCH_NOT_FOUND" };

    const staff = await loadScopedStaff(
      transaction,
      branchId,
      branch.businessId,
      staffId,
      { lockForUpdate: true },
    );
    if (!staff) return { status: "STAFF_NOT_FOUND" };
    if (staff.status !== "active" || staff.member.user.status !== "active") {
      return { status: "STAFF_INACTIVE" };
    }

    const normalized = input.ranges.map((r) => ({
      startTime: normalizeTimeString(r.startTime),
      endTime: normalizeTimeString(r.endTime),
      isAvailable: r.isAvailable ?? true,
    }));

    const validation = validateNonOverlappingSchedules(normalized);
    if (validation !== "OK") return { status: validation };

    const timezone = await resolveBranchAppointmentTimezone(transaction, branchId);
    const conflict = await staffScheduleConflictsWithAppointments(
      transaction,
      branchId,
      staffId,
      timezone,
      dayOfWeek,
      normalized
        .filter((r) => r.isAvailable)
        .map((r) => ({ startTime: r.startTime, endTime: r.endTime })),
    );
    if (conflict) {
      return { status: "STAFF_SCHEDULE_CONFLICTS_WITH_APPOINTMENTS" };
    }

    const previousRows = await transaction.staffSchedule.findMany({
      where: { branchStaffId: staffId, dayOfWeek },
      orderBy: [{ startTime: "asc" }, { id: "asc" }],
    });

    await transaction.staffSchedule.deleteMany({
      where: { branchStaffId: staffId, dayOfWeek },
    });

    const createdItems: StaffScheduleItem[] = [];
    for (const r of normalized) {
      const created = await transaction.staffSchedule.create({
        data: {
          id: randomUUID(),
          branchStaffId: staffId,
          dayOfWeek,
          startTime: parseTimeToDate(r.startTime),
          endTime: parseTimeToDate(r.endTime),
          isAvailable: r.isAvailable,
        },
      });
      createdItems.push(toStaffScheduleItem(created));
    }

    await recordAppointmentConfigEvent(
      transaction,
      branchId,
      "STAFF_WEEKDAY_SCHEDULES_REPLACED",
      actor,
      {
        reason: input.reason ?? null,
        previousConfig: previousRows.map(toStaffScheduleItem) as Prisma.InputJsonValue,
        newConfig: createdItems as Prisma.InputJsonValue,
      },
    );

    return {
      status: "OK",
      data: {
        branchStaffId: staffId,
        dayOfWeek,
        items: createdItems,
      },
    };
  });

/** Assigns a branch service qualification to an active branch staff member. */
export const assignStaffServiceQualification = async (
  branchId: string,
  staffId: string,
  actor: QueueOperationActor,
  input: { branchServiceId: string; reason?: string },
): Promise<
  | { status: "OK"; data: { branchStaffId: string; service: StaffServiceItem } }
  | { status: StaffAvailabilityFailure }
> =>
  prisma.$transaction(async (transaction) => {
    await acquireBranchAppointmentLock(transaction, branchId);

    const branch = await ensureActiveBranch(transaction, branchId, {
      lockForShare: true,
    });
    if (!branch) return { status: "BRANCH_NOT_FOUND" };

    const staff = await loadScopedStaff(
      transaction,
      branchId,
      branch.businessId,
      staffId,
      { lockForUpdate: true },
    );
    if (!staff) return { status: "STAFF_NOT_FOUND" };
    if (staff.status !== "active" || staff.member.user.status !== "active") {
      return { status: "STAFF_INACTIVE" };
    }

    const branchService = await transaction.branchService.findFirst({
      where: {
        id: input.branchServiceId,
        branchId,
        service: { is: { businessId: branch.businessId } },
      },
      select: {
        id: true,
        serviceId: true,
        price: true,
        durationMinutes: true,
        appointmentEnabled: true,
        isActive: true,
        service: { select: { name: true } },
      },
    });
    if (!branchService) {
      return { status: "BRANCH_SERVICE_NOT_FOUND" };
    }

    const existing = await transaction.staffService.findUnique({
      where: {
        branchServiceId_branchStaffId: {
          branchServiceId: branchService.id,
          branchStaffId: staff.id,
        },
      },
    });
    if (existing) {
      return { status: "STAFF_SERVICE_ALREADY_ASSIGNED" };
    }

    await transaction.staffService.create({
      data: {
        branchServiceId: branchService.id,
        branchStaffId: staff.id,
      },
    });

    const serviceItem: StaffServiceItem = {
      branchServiceId: branchService.id,
      serviceId: branchService.serviceId,
      name: branchService.service.name,
      price: branchService.price.toNumber(),
      durationMinutes: branchService.durationMinutes,
      appointmentEnabled: branchService.appointmentEnabled,
      isActive: branchService.isActive,
    };

    await recordAppointmentConfigEvent(
      transaction,
      branchId,
      "STAFF_SERVICE_ASSIGNED",
      actor,
      {
        reason: input.reason ?? null,
        newConfig: {
          branchStaffId: staff.id,
          branchServiceId: branchService.id,
        },
      },
    );

    return {
      status: "OK",
      data: {
        branchStaffId: staff.id,
        service: serviceItem,
      },
    };
  });

/** Removes a service qualification if the staff member has no future confirmed appointments for it. */
export const removeStaffServiceQualification = async (
  branchId: string,
  staffId: string,
  branchServiceId: string,
  actor: QueueOperationActor,
  reason: string | null = null,
): Promise<
  | { status: "OK"; data: { branchStaffId: string; removedBranchServiceId: string } }
  | { status: StaffAvailabilityFailure }
> =>
  prisma.$transaction(async (transaction) => {
    await acquireBranchAppointmentLock(transaction, branchId);

    const branch = await ensureActiveBranch(transaction, branchId, {
      lockForShare: true,
    });
    if (!branch) return { status: "BRANCH_NOT_FOUND" };

    const staff = await loadScopedStaff(
      transaction,
      branchId,
      branch.businessId,
      staffId,
      { lockForUpdate: true },
    );
    if (!staff) return { status: "STAFF_NOT_FOUND" };

    const existing = await transaction.staffService.findUnique({
      where: {
        branchServiceId_branchStaffId: {
          branchServiceId,
          branchStaffId: staffId,
        },
      },
    });
    if (!existing) {
      return { status: "STAFF_SERVICE_NOT_FOUND" };
    }

    const conflictingRows = await transaction.$queryRaw<Array<{ id: string }>>`
      SELECT appt_svc."id"
      FROM "appointment_services" AS appt_svc
      INNER JOIN "appointments" AS appt
        ON appt."id" = appt_svc."appointment_id"
      WHERE appt."branch_id" = ${branchId}::uuid
        AND appt."status" = 'confirmed'
        AND appt_svc."is_active_slot" = true
        AND appt_svc."assigned_staff_id" = ${staffId}::uuid
        AND appt_svc."branch_service_id" = ${branchServiceId}::uuid
        AND appt_svc."scheduled_end" > (clock_timestamp() AT TIME ZONE 'UTC')
      LIMIT 1
    `;
    if (conflictingRows.length > 0) {
      return { status: "STAFF_QUALIFICATION_CONFLICTS_WITH_APPOINTMENTS" };
    }

    await transaction.staffService.delete({
      where: {
        branchServiceId_branchStaffId: {
          branchServiceId,
          branchStaffId: staffId,
        },
      },
    });

    await recordAppointmentConfigEvent(
      transaction,
      branchId,
      "STAFF_SERVICE_REMOVED",
      actor,
      {
        reason,
        previousConfig: {
          branchStaffId: staffId,
          branchServiceId,
        },
      },
    );

    return {
      status: "OK",
      data: {
        branchStaffId: staffId,
        removedBranchServiceId: branchServiceId,
      },
    };
  });

/** Activates or deactivates a branch staff member, rejecting deactivation on active appointment/queue conflicts. */
export const updateBranchStaffStatus = async (
  branchId: string,
  staffId: string,
  actor: QueueOperationActor,
  input: { status: "active" | "inactive"; reason?: string },
): Promise<
  | { status: "OK"; data: { id: string; branchId: string; status: string } }
  | { status: StaffAvailabilityFailure }
> =>
  prisma.$transaction(async (transaction) => {
    await acquireBranchAppointmentLock(transaction, branchId);

    const branch = await ensureActiveBranch(transaction, branchId, {
      lockForShare: true,
    });
    if (!branch) return { status: "BRANCH_NOT_FOUND" };

    const staff = await loadScopedStaff(
      transaction,
      branchId,
      branch.businessId,
      staffId,
      { lockForUpdate: true },
    );
    if (!staff) return { status: "STAFF_NOT_FOUND" };

    if (input.status === "active") {
      if (staff.member.user.status !== "active") {
        return { status: "STAFF_INACTIVE" };
      }
    } else {
      const apptConflicts = await transaction.$queryRaw<Array<{ id: string }>>`
        SELECT appt_svc."id"
        FROM "appointment_services" AS appt_svc
        INNER JOIN "appointments" AS appt
          ON appt."id" = appt_svc."appointment_id"
        WHERE appt."branch_id" = ${branchId}::uuid
          AND appt."status" = 'confirmed'
          AND appt_svc."is_active_slot" = true
          AND appt_svc."assigned_staff_id" = ${staffId}::uuid
          AND appt_svc."scheduled_end" > (clock_timestamp() AT TIME ZONE 'UTC')
        LIMIT 1
      `;
      if (apptConflicts.length > 0) {
        return { status: "STAFF_DEACTIVATION_CONFLICTS_WITH_APPOINTMENTS" };
      }

      const activeQueueEntries = await transaction.queueEntry.count({
        where: {
          branchId,
          assignedStaffId: staffId,
          status: {
            in: [
              "PENDING_APPROVAL",
              "WAITING",
              "CALLED",
              "READY_FOR_SERVICE",
              "IN_SERVICE",
            ],
          },
        },
      });
      if (activeQueueEntries > 0) {
        return { status: "STAFF_HAS_ACTIVE_QUEUE_ENTRIES" };
      }
    }

    const updated = await transaction.branchStaff.update({
      where: { id: staffId },
      data: { status: input.status },
      select: { id: true, branchId: true, status: true },
    });

    await recordAppointmentConfigEvent(
      transaction,
      branchId,
      "STAFF_STATUS_UPDATED",
      actor,
      {
        reason: input.reason ?? null,
        previousConfig: { branchStaffId: staffId, status: staff.status },
        newConfig: { branchStaffId: staffId, status: updated.status },
      },
    );

    return { status: "OK", data: updated };
  });
