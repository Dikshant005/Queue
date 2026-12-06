import { prisma } from "../lib/prisma.js";
import {
  activeSessionStatuses,
  actorFields,
  lockLaneContext,
  type QueueOperationActor,
} from "./queue_lifecycle_helpers.js";

export type LaneManagementData = {
  lane: {
    id: string;
    sessionLaneId: string;
    sessionId: string;
    name: string | null;
    isPaused: boolean;
    reservedCount: number;
    capacity: number;
    acceptsNewRequests: boolean;
  };
};

export type LaneManagementFailure =
  | "BRANCH_NOT_FOUND"
  | "LANE_NOT_FOUND"
  | "NO_ACTIVE_SESSION"
  | "SESSION_CLOSED"
  | "QUEUE_SESSION_UNAVAILABLE"
  | "LANE_UNAVAILABLE"
  | "LANE_ALREADY_PAUSED"
  | "LANE_NOT_PAUSED";

type LaneManagementResult =
  | { status: "OK"; data: LaneManagementData }
  | { status: LaneManagementFailure };

const lockActiveBranchLane = async (
  transaction: Parameters<Parameters<typeof prisma.$transaction>[0]>[0],
  branchId: string,
  laneId: string,
) => {
  const lane = await transaction.queueLane.findFirst({
    where: { id: laneId, branchId },
    select: {
      id: true,
      kind: true,
      branchServiceId: true,
      isActive: true,
      branchService: { select: { isActive: true, queueEnabled: true } },
    },
  });
  if (!lane) return { status: "LANE_NOT_FOUND" as const };

  const activeSession = await transaction.queueSession.findFirst({
    where: {
      branchId,
      status: { in: [...activeSessionStatuses] },
    },
    select: { id: true },
  });
  if (!activeSession) return { status: "NO_ACTIVE_SESSION" as const };

  const sessionLane = await transaction.queueSessionLane.findUnique({
    where: {
      sessionId_laneId: { sessionId: activeSession.id, laneId },
    },
    select: { id: true },
  });
  if (!sessionLane) return { status: "LANE_UNAVAILABLE" as const };

  const locked = await lockLaneContext(
    transaction,
    branchId,
    activeSession.id,
    sessionLane.id,
    laneId,
  );
  if (locked.status !== "LOCKED") {
    return { status: locked.status as LaneManagementFailure };
  }

  return { status: "LOCKED" as const, context: locked.context, lane };
};

/** Pauses an active session lane, preserving reservations and already-approved token issuance. */
export const pauseQueueLane = async (
  branchId: string,
  laneId: string,
  actor: QueueOperationActor,
  reason: string | null = null,
): Promise<LaneManagementResult> =>
  prisma.$transaction(async (transaction) => {
    const locked = await lockActiveBranchLane(transaction, branchId, laneId);
    if (locked.status !== "LOCKED") {
      return { status: locked.status };
    }
    const { context } = locked;
    if (context.sessionLane.isPaused) {
      return { status: "LANE_ALREADY_PAUSED" };
    }

    await transaction.$executeRaw`
      UPDATE "queue_session_lanes"
      SET "is_paused" = true,
          "updated_at" = (clock_timestamp() AT TIME ZONE 'UTC')
      WHERE "id" = ${context.sessionLane.id}::uuid
        AND "session_id" = ${context.session.id}::uuid
        AND "branch_id" = ${branchId}::uuid
    `;

    await transaction.queueLaneEvent.create({
      data: {
        sessionLaneId: context.sessionLane.id,
        eventType: "PAUSED",
        ...actorFields(actor),
        ...(reason ? { reason } : {}),
      },
    });

    return {
      status: "OK",
      data: {
        lane: {
          id: context.lane.id,
          sessionLaneId: context.sessionLane.id,
          sessionId: context.session.id,
          name: context.lane.name,
          isPaused: true,
          reservedCount: context.sessionLane.reservedCount,
          capacity: context.sessionLane.capacity,
          acceptsNewRequests: false,
        },
      },
    };
  });

/** Resumes a paused session lane and reports effective request acceptance from parent session/branch state. */
export const resumeQueueLane = async (
  branchId: string,
  laneId: string,
  actor: QueueOperationActor,
  reason: string | null = null,
): Promise<LaneManagementResult> =>
  prisma.$transaction(async (transaction) => {
    const branch = await transaction.branch.findUnique({
      where: { id: branchId },
      select: {
        id: true,
        isActive: true,
        business: { select: { status: true } },
      },
    });
    if (!branch || !branch.isActive || branch.business.status !== "active") {
      return { status: "BRANCH_NOT_FOUND" };
    }

    const locked = await lockActiveBranchLane(transaction, branchId, laneId);
    if (locked.status !== "LOCKED") {
      return { status: locked.status };
    }
    const { context, lane } = locked;
    if (!context.sessionLane.isPaused) {
      return { status: "LANE_NOT_PAUSED" };
    }

    await transaction.$executeRaw`
      UPDATE "queue_session_lanes"
      SET "is_paused" = false,
          "updated_at" = (clock_timestamp() AT TIME ZONE 'UTC')
      WHERE "id" = ${context.sessionLane.id}::uuid
        AND "session_id" = ${context.session.id}::uuid
        AND "branch_id" = ${branchId}::uuid
    `;

    await transaction.queueLaneEvent.create({
      data: {
        sessionLaneId: context.sessionLane.id,
        eventType: "RESUMED",
        ...actorFields(actor),
        ...(reason ? { reason } : {}),
      },
    });

    const serviceEligible =
      lane.kind === "VISIT"
        ? (await transaction.branchService.count({
            where: { branchId, isActive: true, queueEnabled: true },
          })) > 0
        : Boolean(
            lane.branchService?.isActive && lane.branchService.queueEnabled,
          );

    return {
      status: "OK",
      data: {
        lane: {
          id: context.lane.id,
          sessionLaneId: context.sessionLane.id,
          sessionId: context.session.id,
          name: context.lane.name,
          isPaused: false,
          reservedCount: context.sessionLane.reservedCount,
          capacity: context.sessionLane.capacity,
          acceptsNewRequests:
            context.session.status === "open" &&
            context.lane.isActive &&
            serviceEligible,
        },
      },
    };
  });
