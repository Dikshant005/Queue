import { randomUUID } from "node:crypto";
import type { QueueSessionEventType } from "../../generated/prisma/enums.js";
import { prisma } from "../lib/prisma.js";
import {
  acquireBranchQueueLock,
  activeSessionStatuses,
  actorFields,
  resolveValidBranchTimezone,
  type QueueOperationActor,
} from "./queue_lifecycle_helpers.js";

export type SessionManagementFailure =
  | "BRANCH_NOT_FOUND"
  | "ACTIVE_SESSION_ALREADY_EXISTS"
  | "NO_ACTIVE_SESSION"
  | "QUEUE_CONFIGURATION_INCOMPLETE"
  | "QUEUE_LANE_UNAVAILABLE"
  | "SESSION_HAS_UNRESOLVED_ENTRIES"
  | "INVALID_STATE_TRANSITION";

export type SessionSummary = {
  id: string;
  branchId: string;
  status: string;
  sessionDate: Date;
  startsAt: Date;
  endsAt: Date;
  openedAt: Date | null;
  stoppedIncomingAt: Date | null;
  closedAt: Date | null;
  branchCloseAt: Date | null;
  lanes: Array<{
    id: string;
    laneId: string;
    kind: string;
    branchServiceId: string | null;
    name: string | null;
    capacity: number;
    reservedCount: number;
    tokenPrefix: string;
    isPaused: boolean;
  }>;
};

type SessionResult =
  | { status: "OK"; data: { session: SessionSummary } }
  | { status: SessionManagementFailure };

const formatSqlTime = (timeValue: Date): string =>
  timeValue.toISOString().slice(11, 19);

const parsePgDateOnly = (dateText: string): Date => {
  const [y, m, d] = dateText.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
};

const loadSessionSummary = async (
  transaction: Parameters<Parameters<typeof prisma.$transaction>[0]>[0],
  sessionId: string,
  branchId: string,
): Promise<SessionSummary> => {
  const session = await transaction.queueSession.findFirstOrThrow({
    where: { id: sessionId, branchId },
    select: {
      id: true,
      branchId: true,
      status: true,
      sessionDate: true,
      startsAt: true,
      endsAt: true,
      openedAt: true,
      stoppedIncomingAt: true,
      closedAt: true,
      branchCloseAt: true,
      sessionLanes: {
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        select: {
          id: true,
          laneId: true,
          capacity: true,
          reservedCount: true,
          tokenPrefix: true,
          isPaused: true,
          lane: {
            select: {
              kind: true,
              branchServiceId: true,
              name: true,
            },
          },
        },
      },
    },
  });

  return {
    id: session.id,
    branchId: session.branchId ?? branchId,
    status: session.status,
    sessionDate: session.sessionDate,
    startsAt: session.startsAt,
    endsAt: session.endsAt,
    openedAt: session.openedAt,
    stoppedIncomingAt: session.stoppedIncomingAt,
    closedAt: session.closedAt,
    branchCloseAt: session.branchCloseAt,
    lanes: session.sessionLanes.map((item) => ({
      id: item.id,
      laneId: item.laneId,
      kind: item.lane.kind,
      branchServiceId: item.lane.branchServiceId,
      name: item.lane.name,
      capacity: item.capacity,
      reservedCount: item.reservedCount,
      tokenPrefix: item.tokenPrefix,
      isPaused: item.isPaused,
    })),
  };
};

const recordSessionEvent = async (
  transaction: Parameters<Parameters<typeof prisma.$transaction>[0]>[0],
  queueSessionId: string,
  eventType: (typeof QueueSessionEventType)[keyof typeof QueueSessionEventType],
  actor: QueueOperationActor,
  reason: string | null,
) => {
  await transaction.queueSessionEvent.create({
    data: {
      queueSessionId,
      eventType,
      ...actorFields(actor),
      ...(reason ? { reason } : {}),
    },
  });
};

/** Opens a new branch-wide queue session and snapshots all eligible active lanes. */
export const openBranchQueueSession = async (
  branchId: string,
  actor: QueueOperationActor,
  reason: string | null = null,
): Promise<SessionResult> =>
  prisma.$transaction(async (transaction) => {
    await acquireBranchQueueLock(transaction, branchId);

    const branch = await transaction.branch.findUnique({
      where: { id: branchId },
      select: {
        id: true,
        isActive: true,
        business: { select: { status: true } },
        queueConfiguration: {
          select: {
            operatingModel: true,
            timezone: true,
            closingTime: true,
          },
        },
      },
    });
    if (!branch || !branch.isActive || branch.business.status !== "active") {
      return { status: "BRANCH_NOT_FOUND" };
    }

    const existingActive = await transaction.queueSession.findFirst({
      where: {
        branchId,
        status: { in: [...activeSessionStatuses] },
      },
      select: { id: true },
    });
    if (existingActive) {
      return { status: "ACTIVE_SESSION_ALREADY_EXISTS" };
    }

    const config = branch.queueConfiguration;
    const timezone = await resolveValidBranchTimezone(
      transaction,
      config?.timezone,
    );
    if (!config || !timezone || !config.closingTime) {
      return { status: "QUEUE_CONFIGURATION_INCOMPLETE" };
    }

    const activeLanes = await transaction.queueLane.findMany({
      where: { branchId, isActive: true },
      orderBy: [{ kind: "asc" }, { createdAt: "asc" }, { id: "asc" }],
      select: {
        id: true,
        kind: true,
        branchServiceId: true,
        name: true,
        capacity: true,
        tokenPrefix: true,
        branchService: { select: { isActive: true, queueEnabled: true } },
      },
    });

    if (
      activeLanes.some(
        (lane) =>
          !lane.name?.trim() ||
          lane.capacity === null ||
          lane.capacity < 0 ||
          !lane.tokenPrefix?.trim(),
      )
    ) {
      return { status: "QUEUE_CONFIGURATION_INCOMPLETE" };
    }

    const modelLanes = activeLanes.filter((lane) =>
      config.operatingModel === "VISIT"
        ? lane.kind === "VISIT" && lane.branchServiceId === null
        : lane.kind === "TASK" && lane.branchServiceId !== null,
    );
    if (modelLanes.length === 0) {
      return { status: "QUEUE_CONFIGURATION_INCOMPLETE" };
    }

    if (config.operatingModel === "VISIT") {
      const enabledServiceCount = await transaction.branchService.count({
        where: {
          branchId,
          isActive: true,
          queueEnabled: true,
        },
      });
      if (enabledServiceCount === 0) {
        return { status: "QUEUE_LANE_UNAVAILABLE" };
      }
    } else if (
      !modelLanes.some(
        (lane) => lane.branchService?.isActive && lane.branchService.queueEnabled,
      )
    ) {
      return { status: "QUEUE_LANE_UNAVAILABLE" };
    }

    const closingTimeText = formatSqlTime(config.closingTime);
    const clockRows = await transaction.$queryRaw<
      Array<{
        opened_at_utc: Date;
        local_date_text: string;
        close_at_utc: Date;
      }>
    >`
      SELECT
        (clock_timestamp() AT TIME ZONE 'UTC') AS opened_at_utc,
        ((clock_timestamp() AT TIME ZONE ${timezone})::date)::text AS local_date_text,
        (
          (
            (((clock_timestamp() AT TIME ZONE ${timezone})::date)::timestamp + ${closingTimeText}::time(0))
            AT TIME ZONE ${timezone}
          ) AT TIME ZONE 'UTC'
        ) AS close_at_utc
    `;
    const clock = clockRows[0];
    const sessionDate = parsePgDateOnly(clock.local_date_text);
    const endsAt =
      clock.close_at_utc.getTime() > clock.opened_at_utc.getTime()
        ? clock.close_at_utc
        : new Date(clock.opened_at_utc.getTime() + 12 * 60 * 60_000);

    const sessionId = randomUUID();
    await transaction.queueSession.create({
      data: {
        id: sessionId,
        branchId,
        sessionDate,
        startsAt: clock.opened_at_utc,
        endsAt,
        branchCloseAt: clock.close_at_utc,
        status: "closed",
      },
    });

    for (const lane of modelLanes) {
      await transaction.queueSessionLane.create({
        data: {
          id: randomUUID(),
          sessionId,
          laneId: lane.id,
          branchId,
          capacity: lane.capacity!,
          tokenPrefix: lane.tokenPrefix!,
          reservedCount: 0,
          lastTokenNumber: 0,
          lastWaitingSequence: 0,
          lastQueuePositionSequence: 0,
          isPaused: false,
        },
      });
    }

    await transaction.queueSession.update({
      where: { id: sessionId },
      data: {
        status: "open",
        openedAt: clock.opened_at_utc,
      },
    });

    await recordSessionEvent(transaction, sessionId, "OPENED", actor, reason);

    return {
      status: "OK",
      data: {
        session: await loadSessionSummary(transaction, sessionId, branchId),
      },
    };
  });

/** Transitions an open session to stopping_incoming without rejecting pending requests. */
export const stopIncomingQueueRequests = async (
  branchId: string,
  actor: QueueOperationActor,
  reason: string | null = null,
): Promise<SessionResult> =>
  prisma.$transaction(async (transaction) => {
    await acquireBranchQueueLock(transaction, branchId);

    const lockedSessions = await transaction.$queryRaw<
      Array<{ id: string; status: string }>
    >`
      SELECT "id", "status"::text AS status
      FROM "queue_sessions"
      WHERE "branch_id" = ${branchId}::uuid
        AND "status" IN ('open', 'stopping_incoming')
      FOR UPDATE
    `;
    const active = lockedSessions[0];
    if (!active) return { status: "NO_ACTIVE_SESSION" };
    if (active.status !== "open") {
      return { status: "INVALID_STATE_TRANSITION" };
    }

    await transaction.$executeRaw`
      UPDATE "queue_sessions"
      SET "status" = 'stopping_incoming',
          "stopped_incoming_at" = (clock_timestamp() AT TIME ZONE 'UTC')
      WHERE "id" = ${active.id}::uuid
        AND "branch_id" = ${branchId}::uuid
        AND "status" = 'open'
    `;

    await recordSessionEvent(
      transaction,
      active.id,
      "INCOMING_STOPPED",
      actor,
      reason,
    );

    return {
      status: "OK",
      data: {
        session: await loadSessionSummary(transaction, active.id, branchId),
      },
    };
  });

/** Restores a stopping_incoming session to open when branch configuration remains eligible. */
export const resumeIncomingQueueRequests = async (
  branchId: string,
  actor: QueueOperationActor,
  reason: string | null = null,
): Promise<SessionResult> =>
  prisma.$transaction(async (transaction) => {
    await acquireBranchQueueLock(transaction, branchId);

    const lockedSessions = await transaction.$queryRaw<
      Array<{ id: string; status: string }>
    >`
      SELECT "id", "status"::text AS status
      FROM "queue_sessions"
      WHERE "branch_id" = ${branchId}::uuid
        AND "status" IN ('open', 'stopping_incoming')
      FOR UPDATE
    `;
    const active = lockedSessions[0];
    if (!active) return { status: "NO_ACTIVE_SESSION" };
    if (active.status !== "stopping_incoming") {
      return { status: "INVALID_STATE_TRANSITION" };
    }

    const branch = await transaction.branch.findUnique({
      where: { id: branchId },
      select: {
        isActive: true,
        business: { select: { status: true } },
        queueConfiguration: {
          select: { operatingModel: true, timezone: true, closingTime: true },
        },
      },
    });
    const config = branch?.queueConfiguration;
    const timezone = await resolveValidBranchTimezone(
      transaction,
      config?.timezone,
    );
    if (
      !branch ||
      !branch.isActive ||
      branch.business.status !== "active" ||
      !config ||
      !timezone ||
      !config.closingTime
    ) {
      return { status: "QUEUE_CONFIGURATION_INCOMPLETE" };
    }

    const activeLanes = await transaction.queueLane.findMany({
      where: { branchId, isActive: true },
      select: {
        kind: true,
        branchServiceId: true,
        branchService: { select: { isActive: true, queueEnabled: true } },
      },
    });
    const hasEligibleLane =
      config.operatingModel === "VISIT"
        ? activeLanes.some(
            (lane) => lane.kind === "VISIT" && lane.branchServiceId === null,
          ) &&
          (await transaction.branchService.count({
            where: { branchId, isActive: true, queueEnabled: true },
          })) > 0
        : activeLanes.some(
            (lane) =>
              lane.kind === "TASK" &&
              lane.branchServiceId !== null &&
              lane.branchService?.isActive &&
              lane.branchService.queueEnabled,
          );
    if (!hasEligibleLane) {
      return { status: "QUEUE_LANE_UNAVAILABLE" };
    }

    await transaction.$executeRaw`
      UPDATE "queue_sessions"
      SET "status" = 'open',
          "stopped_incoming_at" = NULL
      WHERE "id" = ${active.id}::uuid
        AND "branch_id" = ${branchId}::uuid
        AND "status" = 'stopping_incoming'
    `;

    await recordSessionEvent(
      transaction,
      active.id,
      "INCOMING_RESUMED",
      actor,
      reason,
    );

    return {
      status: "OK",
      data: {
        session: await loadSessionSummary(transaction, active.id, branchId),
      },
    };
  });

/** Explicitly closes an active queue session only when no unresolved entries remain. */
export const closeBranchQueueSession = async (
  branchId: string,
  actor: QueueOperationActor,
  reason: string | null = null,
): Promise<SessionResult> =>
  prisma.$transaction(async (transaction) => {
    await acquireBranchQueueLock(transaction, branchId);

    const lockedSessions = await transaction.$queryRaw<
      Array<{ id: string; status: string }>
    >`
      SELECT "id", "status"::text AS status
      FROM "queue_sessions"
      WHERE "branch_id" = ${branchId}::uuid
        AND "status" IN ('open', 'stopping_incoming')
      FOR UPDATE
    `;
    const active = lockedSessions[0];
    if (!active) return { status: "NO_ACTIVE_SESSION" };

    // Lock all session lanes in canonical order before checking unresolved work.
    await transaction.$queryRaw<Array<{ id: string }>>`
      SELECT "id"
      FROM "queue_session_lanes"
      WHERE "session_id" = ${active.id}::uuid
        AND "branch_id" = ${branchId}::uuid
      ORDER BY "id"
      FOR UPDATE
    `;

    const unresolvedRows = await transaction.$queryRaw<Array<{ count: number }>>`
      SELECT COUNT(*)::int AS count
      FROM "queue_entries" AS entry
      JOIN "queue_session_lanes" AS session_lane
        ON session_lane."id" = entry."session_lane_id"
      WHERE session_lane."session_id" = ${active.id}::uuid
        AND entry."branch_id" = ${branchId}::uuid
        AND entry."status" IN (
          'PENDING_APPROVAL',
          'WAITING',
          'CALLED',
          'READY_FOR_SERVICE',
          'IN_SERVICE'
        )
    `;
    if ((unresolvedRows[0]?.count ?? 0) > 0) {
      return { status: "SESSION_HAS_UNRESOLVED_ENTRIES" };
    }

    await transaction.$executeRaw`
      UPDATE "queue_sessions"
      SET "status" = 'closed',
          "closed_at" = (clock_timestamp() AT TIME ZONE 'UTC')
      WHERE "id" = ${active.id}::uuid
        AND "branch_id" = ${branchId}::uuid
        AND "status" IN ('open', 'stopping_incoming')
    `;

    await recordSessionEvent(transaction, active.id, "CLOSED", actor, reason);

    return {
      status: "OK",
      data: {
        session: await loadSessionSummary(transaction, active.id, branchId),
      },
    };
  });
