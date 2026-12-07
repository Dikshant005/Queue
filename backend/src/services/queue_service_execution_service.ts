import type { Prisma } from "../../generated/prisma/client.js";
import { QueueStaffRole } from "../../generated/prisma/enums.js";
import { prisma } from "../lib/prisma.js";
import {
  notifyQueueServiceCompleted,
  notifyQueueServiceStarted,
} from "./notification_events.js";
import {
  lockEntryContext,
  recordEntryEvent,
  tokenData,
  type EntryContext,
  type QueueOperationActor,
  type QueueOperationFailureResult,
  type TokenData,
} from "./queue_lifecycle_helpers.js";

type AssignData = {
  entry: {
    id: string;
    status: "READY_FOR_SERVICE";
    assignedStaffId: string;
    assignedAt: Date;
  };
  token: TokenData;
};

type ReassignData = {
  entry: {
    id: string;
    status: "READY_FOR_SERVICE" | "IN_SERVICE";
    previousStaffId: string;
    assignedStaffId: string;
    assignedAt: Date;
  };
  token: TokenData;
  reason: string | null;
};

type StartServiceData = {
  entry: {
    id: string;
    status: "IN_SERVICE";
    assignedStaffId: string;
    serviceStartedAt: Date;
  };
  token: TokenData;
};

type CompleteServiceData = {
  entry: {
    id: string;
    status: "COMPLETED";
    assignedStaffId: string;
    capacityReserved: false;
    completedAt: Date;
    capacityReleasedAt: Date;
  };
  token: TokenData;
  reservedCount: number;
};

const hasManagementOversight = (actor: QueueOperationActor): boolean =>
  Boolean(actor.isOwner || actor.roles?.has(QueueStaffRole.BRANCH_MANAGER));

const hasPostStartReassignmentAuthority = (
  actor: QueueOperationActor,
): boolean =>
  Boolean(
    hasManagementOversight(actor) ||
      actor.roles?.has(QueueStaffRole.SERVICE_STAFF),
  );

const validateEligibleStaffForEntry = async (
  transaction: Prisma.TransactionClient,
  branchId: string,
  entry: EntryContext["entry"],
  targetStaffId: string,
): Promise<{ status: "ELIGIBLE" } | QueueOperationFailureResult> => {
  const staffRows = await transaction.$queryRaw<
    Array<{
      id: string;
      status: string;
      user_status: string;
    }>
  >`
    SELECT staff."id",
           staff."status",
           usr."status" AS user_status
    FROM "branch_staff" AS staff
    INNER JOIN "branches" AS branch
      ON branch."id" = staff."branch_id"
    INNER JOIN "business_members" AS member
      ON member."id" = staff."member_id"
     AND member."business_id" = branch."business_id"
    INNER JOIN "users" AS usr
      ON usr."id" = member."user_id"
    WHERE staff."id" = ${targetStaffId}::uuid
      AND staff."branch_id" = ${branchId}::uuid
    FOR SHARE OF staff
  `;
  const staff = staffRows[0];
  if (!staff) return { status: "STAFF_NOT_FOUND" };
  if (staff.status !== "active" || staff.user_status !== "active") {
    return { status: "STAFF_INACTIVE" };
  }

  if (entry.services.length === 0) {
    return { status: "STAFF_SERVICE_INELIGIBLE" };
  }

  const qualifiedRows = await transaction.$queryRaw<
    Array<{ branch_service_id: string }>
  >`
    SELECT staff_svc."branch_service_id"
    FROM "staff_services" AS staff_svc
    INNER JOIN "queue_entry_services" AS entry_svc
      ON entry_svc."branch_service_id" = staff_svc."branch_service_id"
    WHERE staff_svc."branch_staff_id" = ${targetStaffId}::uuid
      AND entry_svc."queue_entry_id" = ${entry.id}::uuid
      AND entry_svc."branch_id" = ${branchId}::uuid
    FOR SHARE OF staff_svc
  `;
  const qualifiedSet = new Set(
    qualifiedRows.map(({ branch_service_id }) => branch_service_id),
  );
  const eligibleForAllServices = entry.services.every(({ branchServiceId }) =>
    qualifiedSet.has(branchServiceId),
  );
  if (!eligibleForAllServices) {
    return { status: "STAFF_SERVICE_INELIGIBLE" };
  }

  return { status: "ELIGIBLE" };
};

export const assignQueueEntryStaff = async (
  branchId: string,
  entryId: string,
  targetStaffId: string,
  actor: QueueOperationActor,
): Promise<{ status: "ASSIGNED"; data: AssignData } | QueueOperationFailureResult> =>
  prisma.$transaction(async (transaction) => {
    const locked = await lockEntryContext(transaction, branchId, entryId);
    if (locked.status !== "LOCKED") return locked;

    const { context } = locked;
    const { entry } = context;

    if (entry.status !== "READY_FOR_SERVICE") {
      return { status: "INVALID_STATE_TRANSITION" };
    }
    if (!entry.capacityReserved) return { status: "CAPACITY_NOT_RESERVED" };
    if (!entry.token) return { status: "NO_ISSUED_TOKEN" };
    if (entry.token.status !== "ready_for_service") {
      return { status: "INVALID_STATE_TRANSITION" };
    }
    if (entry.assignedStaffId !== null) {
      return { status: "STAFF_ALREADY_ASSIGNED" };
    }

    const eligibility = await validateEligibleStaffForEntry(
      transaction,
      branchId,
      entry,
      targetStaffId,
    );
    if (eligibility.status !== "ELIGIBLE") return eligibility;

    const updatedEntries = await transaction.$queryRaw<
      Array<{ assigned_at: Date }>
    >`
      WITH assign_time AS (
        SELECT clock_timestamp() AS assigned_at
      )
      UPDATE "queue_entries" AS entry
      SET "assigned_staff_id" = ${targetStaffId}::uuid,
          "assigned_at" = assign_time.assigned_at,
          "updated_at" = assign_time.assigned_at
      FROM assign_time
      WHERE entry."id" = ${entry.id}::uuid
        AND entry."session_lane_id" = ${context.sessionLane.id}::uuid
        AND entry."status" = 'READY_FOR_SERVICE'
        AND entry."assigned_staff_id" IS NULL
        AND entry."capacity_reserved"
      RETURNING entry."assigned_at"
    `;
    const updatedEntry = updatedEntries[0];
    if (!updatedEntry) {
      return { status: "INVALID_STATE_TRANSITION" };
    }

    const updatedTokens = await transaction.$queryRaw<
      Array<{
        id: string;
        token_number: number;
        token_letter: string;
        token_display: string;
        status: string;
      }>
    >`
      UPDATE "queue_tokens"
      SET "assigned_staff_id" = ${targetStaffId}::uuid
      WHERE "id" = ${entry.token.id}::uuid
        AND "queue_entry_id" = ${entry.id}::uuid
        AND "session_lane_id" = ${context.sessionLane.id}::uuid
      RETURNING "id", "token_number", "token_letter", "token_display", "status"
    `;
    const updatedToken = updatedTokens[0];
    if (!updatedToken) {
      throw new Error("Queue token changed during staff assignment.");
    }

    await recordEntryEvent(
      transaction,
      entry.id,
      actor,
      "ASSIGNED",
      "READY_FOR_SERVICE",
      "READY_FOR_SERVICE",
      {
        metadata: { assignedStaffId: targetStaffId },
      },
    );

    return {
      status: "ASSIGNED",
      data: {
        entry: {
          id: entry.id,
          status: "READY_FOR_SERVICE",
          assignedStaffId: targetStaffId,
          assignedAt: updatedEntry.assigned_at,
        },
        token: tokenData({
          id: updatedToken.id,
          tokenNumber: updatedToken.token_number,
          tokenLetter: updatedToken.token_letter,
          tokenDisplay: updatedToken.token_display,
          status: updatedToken.status,
        }),
      },
    };
  });

export const reassignQueueEntryStaff = async (
  branchId: string,
  entryId: string,
  replacementStaffId: string,
  actor: QueueOperationActor,
  reason: string | null,
): Promise<
  { status: "REASSIGNED"; data: ReassignData } | QueueOperationFailureResult
> =>
  prisma.$transaction(async (transaction) => {
    const locked = await lockEntryContext(transaction, branchId, entryId);
    if (locked.status !== "LOCKED") return locked;

    const { context } = locked;
    const { entry } = context;

    if (entry.status !== "READY_FOR_SERVICE" && entry.status !== "IN_SERVICE") {
      return { status: "INVALID_STATE_TRANSITION" };
    }
    if (entry.status === "IN_SERVICE" && !hasPostStartReassignmentAuthority(actor)) {
      return { status: "INSUFFICIENT_PERMISSION" };
    }
    if (!entry.capacityReserved) return { status: "CAPACITY_NOT_RESERVED" };
    if (!entry.token) return { status: "NO_ISSUED_TOKEN" };

    const expectedTokenStatus =
      entry.status === "READY_FOR_SERVICE" ? "ready_for_service" : "in_service";
    if (entry.token.status !== expectedTokenStatus) {
      return { status: "INVALID_STATE_TRANSITION" };
    }
    if (!entry.assignedStaffId) {
      return { status: "STAFF_NOT_ASSIGNED" };
    }
    if (replacementStaffId === entry.assignedStaffId) {
      return { status: "SAME_STAFF_REASSIGNMENT" };
    }

    const eligibility = await validateEligibleStaffForEntry(
      transaction,
      branchId,
      entry,
      replacementStaffId,
    );
    if (eligibility.status !== "ELIGIBLE") return eligibility;

    const previousStaffId = entry.assignedStaffId;
    const currentStatus = entry.status;
    const updatedEntries = await transaction.$queryRaw<
      Array<{ assigned_at: Date }>
    >`
      WITH reassign_time AS (
        SELECT clock_timestamp() AS assigned_at
      )
      UPDATE "queue_entries" AS entry
      SET "assigned_staff_id" = ${replacementStaffId}::uuid,
          "assigned_at" = reassign_time.assigned_at,
          "updated_at" = reassign_time.assigned_at
      FROM reassign_time
      WHERE entry."id" = ${entry.id}::uuid
        AND entry."session_lane_id" = ${context.sessionLane.id}::uuid
        AND entry."status" = ${currentStatus}::"QueueEntryStatus"
        AND entry."assigned_staff_id" = ${previousStaffId}::uuid
        AND entry."capacity_reserved"
      RETURNING entry."assigned_at"
    `;
    const updatedEntry = updatedEntries[0];
    if (!updatedEntry) {
      return { status: "INVALID_STATE_TRANSITION" };
    }

    const updatedTokens = await transaction.$queryRaw<
      Array<{
        id: string;
        token_number: number;
        token_letter: string;
        token_display: string;
        status: string;
      }>
    >`
      UPDATE "queue_tokens"
      SET "assigned_staff_id" = ${replacementStaffId}::uuid
      WHERE "id" = ${entry.token.id}::uuid
        AND "queue_entry_id" = ${entry.id}::uuid
        AND "session_lane_id" = ${context.sessionLane.id}::uuid
      RETURNING "id", "token_number", "token_letter", "token_display", "status"
    `;
    const updatedToken = updatedTokens[0];
    if (!updatedToken) {
      throw new Error("Queue token changed during staff reassignment.");
    }

    await recordEntryEvent(
      transaction,
      entry.id,
      actor,
      "REASSIGNED",
      currentStatus,
      currentStatus,
      {
        reason: reason ?? undefined,
        metadata: { previousStaffId, replacementStaffId },
      },
    );

    return {
      status: "REASSIGNED",
      data: {
        entry: {
          id: entry.id,
          status: currentStatus,
          previousStaffId,
          assignedStaffId: replacementStaffId,
          assignedAt: updatedEntry.assigned_at,
        },
        token: tokenData({
          id: updatedToken.id,
          tokenNumber: updatedToken.token_number,
          tokenLetter: updatedToken.token_letter,
          tokenDisplay: updatedToken.token_display,
          status: updatedToken.status,
        }),
        reason,
      },
    };
  });

export const startQueueEntryService = async (
  branchId: string,
  entryId: string,
  actor: QueueOperationActor,
): Promise<
  { status: "STARTED"; data: StartServiceData } | QueueOperationFailureResult
> =>
  prisma.$transaction(async (transaction) => {
    const locked = await lockEntryContext(transaction, branchId, entryId);
    if (locked.status !== "LOCKED") return locked;

    const { context } = locked;
    const { entry } = context;

    if (entry.status !== "READY_FOR_SERVICE") {
      return { status: "INVALID_STATE_TRANSITION" };
    }
    if (!entry.assignedStaffId) {
      return { status: "STAFF_NOT_ASSIGNED" };
    }
    if (
      !hasManagementOversight(actor) &&
      entry.assignedStaffId !== actor.branchStaffId
    ) {
      return { status: "INSUFFICIENT_PERMISSION" };
    }
    if (!entry.capacityReserved) return { status: "CAPACITY_NOT_RESERVED" };
    if (!entry.token) return { status: "NO_ISSUED_TOKEN" };
    if (entry.token.status !== "ready_for_service") {
      return { status: "INVALID_STATE_TRANSITION" };
    }

    const updatedEntries = await transaction.$queryRaw<
      Array<{ service_started_at: Date }>
    >`
      WITH start_time AS (
        SELECT clock_timestamp() AS service_started_at
      )
      UPDATE "queue_entries" AS entry
      SET "status" = 'IN_SERVICE',
          "service_started_at" = start_time.service_started_at,
          "updated_at" = start_time.service_started_at
      FROM start_time
      WHERE entry."id" = ${entry.id}::uuid
        AND entry."session_lane_id" = ${context.sessionLane.id}::uuid
        AND entry."status" = 'READY_FOR_SERVICE'
        AND entry."assigned_staff_id" = ${entry.assignedStaffId}::uuid
        AND entry."capacity_reserved"
      RETURNING entry."service_started_at"
    `;
    const updatedEntry = updatedEntries[0];
    if (!updatedEntry) {
      return { status: "INVALID_STATE_TRANSITION" };
    }

    const updatedTokens = await transaction.$queryRaw<
      Array<{
        id: string;
        token_number: number;
        token_letter: string;
        token_display: string;
        status: string;
      }>
    >`
      UPDATE "queue_tokens"
      SET "status" = 'in_service'
      WHERE "id" = ${entry.token.id}::uuid
        AND "queue_entry_id" = ${entry.id}::uuid
        AND "session_lane_id" = ${context.sessionLane.id}::uuid
        AND "status" = 'ready_for_service'
      RETURNING "id", "token_number", "token_letter", "token_display", "status"
    `;
    const updatedToken = updatedTokens[0];
    if (!updatedToken) {
      throw new Error("Queue token changed during service start.");
    }

    await recordEntryEvent(
      transaction,
      entry.id,
      actor,
      "SERVICE_STARTED",
      "READY_FOR_SERVICE",
      "IN_SERVICE",
      {
        metadata: { assignedStaffId: entry.assignedStaffId },
      },
    );
    await transaction.queueTokenEvent.create({
      data: {
        queueTokenId: updatedToken.id,
        previousStatus: "ready_for_service",
        newStatus: "in_service",
      },
    });

    await notifyQueueServiceStarted(transaction, {
      userId: entry.customerId,
      branchId,
      queueEntryId: entry.id,
      tokenDisplay: updatedToken.token_display,
    });

    return {
      status: "STARTED",
      data: {
        entry: {
          id: entry.id,
          status: "IN_SERVICE",
          assignedStaffId: entry.assignedStaffId,
          serviceStartedAt: updatedEntry.service_started_at,
        },
        token: tokenData({
          id: updatedToken.id,
          tokenNumber: updatedToken.token_number,
          tokenLetter: updatedToken.token_letter,
          tokenDisplay: updatedToken.token_display,
          status: updatedToken.status,
        }),
      },
    };
  });

export const completeQueueEntryService = async (
  branchId: string,
  entryId: string,
  actor: QueueOperationActor,
): Promise<
  { status: "COMPLETED"; data: CompleteServiceData } | QueueOperationFailureResult
> =>
  prisma.$transaction(async (transaction) => {
    const locked = await lockEntryContext(transaction, branchId, entryId);
    if (locked.status !== "LOCKED") return locked;

    const { context } = locked;
    const { entry } = context;

    if (entry.status !== "IN_SERVICE") {
      return { status: "INVALID_STATE_TRANSITION" };
    }
    if (!entry.assignedStaffId) {
      return { status: "STAFF_NOT_ASSIGNED" };
    }
    if (
      !hasManagementOversight(actor) &&
      entry.assignedStaffId !== actor.branchStaffId
    ) {
      return { status: "INSUFFICIENT_PERMISSION" };
    }
    if (!entry.capacityReserved) return { status: "CAPACITY_NOT_RESERVED" };
    if (!entry.token) return { status: "NO_ISSUED_TOKEN" };
    if (entry.token.status !== "in_service") {
      return { status: "INVALID_STATE_TRANSITION" };
    }

    const updatedEntries = await transaction.$queryRaw<
      Array<{ completed_at: Date; capacity_released_at: Date }>
    >`
      WITH completion_time AS (
        SELECT clock_timestamp() AS completed_at
      )
      UPDATE "queue_entries" AS entry
      SET "status" = 'COMPLETED',
          "completed_at" = completion_time.completed_at,
          "capacity_reserved" = false,
          "capacity_released_at" = completion_time.completed_at,
          "updated_at" = completion_time.completed_at
      FROM completion_time
      WHERE entry."id" = ${entry.id}::uuid
        AND entry."session_lane_id" = ${context.sessionLane.id}::uuid
        AND entry."status" = 'IN_SERVICE'
        AND entry."capacity_reserved" = true
      RETURNING entry."completed_at", entry."capacity_released_at"
    `;
    const updatedEntry = updatedEntries[0];
    if (!updatedEntry) {
      return { status: "INVALID_STATE_TRANSITION" };
    }

    const updatedLanes = await transaction.$queryRaw<
      Array<{ reserved_count: number }>
    >`
      UPDATE "queue_session_lanes"
      SET "reserved_count" = "reserved_count" - 1,
          "updated_at" = ${updatedEntry.completed_at}
      WHERE "id" = ${context.sessionLane.id}::uuid
        AND "session_id" = ${context.session.id}::uuid
        AND "branch_id" = ${branchId}::uuid
        AND "reserved_count" > 0
      RETURNING "reserved_count"
    `;
    const updatedLane = updatedLanes[0];
    if (!updatedLane) {
      throw new Error(
        "Queue session lane capacity underflow during service completion.",
      );
    }

    const updatedTokens = await transaction.$queryRaw<
      Array<{
        id: string;
        token_number: number;
        token_letter: string;
        token_display: string;
        status: string;
      }>
    >`
      UPDATE "queue_tokens"
      SET "status" = 'completed',
          "completed_at" = ${updatedEntry.completed_at}
      WHERE "id" = ${entry.token.id}::uuid
        AND "queue_entry_id" = ${entry.id}::uuid
        AND "session_lane_id" = ${context.sessionLane.id}::uuid
        AND "status" = 'in_service'
      RETURNING "id", "token_number", "token_letter", "token_display", "status"
    `;
    const updatedToken = updatedTokens[0];
    if (!updatedToken) {
      throw new Error("Queue token changed during service completion.");
    }

    await recordEntryEvent(
      transaction,
      entry.id,
      actor,
      "COMPLETED",
      "IN_SERVICE",
      "COMPLETED",
      {
        metadata: { assignedStaffId: entry.assignedStaffId },
      },
    );
    await transaction.queueTokenEvent.create({
      data: {
        queueTokenId: updatedToken.id,
        previousStatus: "in_service",
        newStatus: "completed",
      },
    });

    await notifyQueueServiceCompleted(transaction, {
      userId: entry.customerId,
      branchId,
      queueEntryId: entry.id,
      tokenDisplay: updatedToken.token_display,
    });

    return {
      status: "COMPLETED",
      data: {
        entry: {
          id: entry.id,
          status: "COMPLETED",
          assignedStaffId: entry.assignedStaffId,
          capacityReserved: false,
          completedAt: updatedEntry.completed_at,
          capacityReleasedAt: updatedEntry.capacity_released_at,
        },
        token: tokenData({
          id: updatedToken.id,
          tokenNumber: updatedToken.token_number,
          tokenLetter: updatedToken.token_letter,
          tokenDisplay: updatedToken.token_display,
          status: updatedToken.status,
        }),
        reservedCount: updatedLane.reserved_count,
      },
    };
  });
