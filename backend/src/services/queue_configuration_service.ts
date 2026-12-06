import { randomUUID } from "node:crypto";
import type { Prisma } from "../../generated/prisma/client.js";
import { prisma } from "../lib/prisma.js";
import {
  acquireBranchQueueLock,
  activeSessionStatuses,
  actorFields,
  resolveValidBranchTimezone,
  type QueueOperationActor,
} from "./queue_lifecycle_helpers.js";

export type UpdateBranchQueueConfigurationInput = {
  operatingModel: "VISIT" | "TASK";
  timezone: string;
  closingTime: string;
  appointmentEarlyCheckInMinutes?: number;
  appointmentLateGraceMinutes?: number;
  visitLane?: {
    name: string;
    tokenPrefix: string;
    capacity: number;
  };
  taskLanes?: Array<{
    branchServiceId: string;
    name: string;
    tokenPrefix: string;
    capacity: number;
  }>;
  reason?: string;
};

export type ConfigurationFailure =
  | "BRANCH_NOT_FOUND"
  | "LANE_NOT_FOUND"
  | "BRANCH_SERVICE_NOT_FOUND"
  | "ACTIVE_SESSION_EXISTS"
  | "ACTIVE_ENTRIES_EXIST"
  | "INVALID_TIMEZONE"
  | "INVALID_CONFIGURATION"
  | "TASK_LANES_INCOMPLETE"
  | "CAPACITY_BELOW_RESERVED_COUNT"
  | "QUEUE_LANE_UNAVAILABLE";

const formatSqlTime = (timeValue: Date | null): string | null =>
  timeValue ? timeValue.toISOString().slice(11, 19) : null;

const parseTimeToDate = (timeString: string): Date => {
  const normalized =
    timeString.length === 5 ? `${timeString}:00` : timeString;
  return new Date(`1970-01-01T${normalized}.000Z`);
};

const loadBranchQueueConfigSnapshot = async (
  client: Pick<
    Prisma.TransactionClient,
    "queueBranchConfiguration" | "queueLane" | "branchService"
  >,
  branchId: string,
) => {
  const configuration = await client.queueBranchConfiguration.findUnique({
    where: { branchId },
    select: {
      id: true,
      operatingModel: true,
      timezone: true,
      closingTime: true,
      appointmentEarlyCheckInMinutes: true,
      appointmentLateGraceMinutes: true,
    },
  });
  const lanes = await client.queueLane.findMany({
    where: { branchId },
    orderBy: [{ kind: "asc" }, { createdAt: "asc" }, { id: "asc" }],
    select: {
      id: true,
      kind: true,
      branchServiceId: true,
      name: true,
      tokenPrefix: true,
      capacity: true,
      isActive: true,
    },
  });
  const services = await client.branchService.findMany({
    where: { branchId },
    orderBy: { id: "asc" },
    select: {
      id: true,
      isActive: true,
      queueEnabled: true,
      appointmentEnabled: true,
    },
  });

  return {
    configuration: configuration
      ? {
          id: configuration.id,
          operatingModel: configuration.operatingModel,
          timezone: configuration.timezone,
          closingTime: formatSqlTime(configuration.closingTime),
          appointmentEarlyCheckInMinutes:
            configuration.appointmentEarlyCheckInMinutes,
          appointmentLateGraceMinutes: configuration.appointmentLateGraceMinutes,
        }
      : null,
    lanes,
    services,
  };
};

/** Returns current persistent branch queue configuration and active session snapshot summary if any. */
export const getBranchQueueConfiguration = async (branchId: string) => {
  const branch = await prisma.branch.findUnique({
    where: { id: branchId },
    select: { id: true },
  });
  if (!branch) return { status: "BRANCH_NOT_FOUND" as const };

  const snapshot = await loadBranchQueueConfigSnapshot(prisma, branchId);
  const activeSession = await prisma.queueSession.findFirst({
    where: { branchId, status: { in: [...activeSessionStatuses] } },
    select: {
      id: true,
      status: true,
      sessionLanes: {
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        select: {
          id: true,
          laneId: true,
          capacity: true,
          reservedCount: true,
          tokenPrefix: true,
          isPaused: true,
        },
      },
    },
  });

  return {
    status: "OK" as const,
    data: {
      branchId,
      ...snapshot,
      activeSession,
    },
  };
};

/** Updates branch queue operating model, timezone, closing time, check-in windows, and lane topology. */
export const updateBranchQueueConfiguration = async (
  branchId: string,
  actor: QueueOperationActor,
  input: UpdateBranchQueueConfigurationInput,
): Promise<
  | { status: "OK"; data: Awaited<ReturnType<typeof loadBranchQueueConfigSnapshot>> & { branchId: string } }
  | { status: ConfigurationFailure }
> =>
  prisma.$transaction(async (transaction) => {
    await acquireBranchQueueLock(transaction, branchId);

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

    const canonicalTimezone = await resolveValidBranchTimezone(
      transaction,
      input.timezone,
    );
    if (!canonicalTimezone) {
      return { status: "INVALID_TIMEZONE" };
    }

    if (input.operatingModel === "VISIT" && (!input.visitLane || input.taskLanes)) {
      return { status: "INVALID_CONFIGURATION" };
    }
    if (input.operatingModel === "TASK" && (!input.taskLanes || input.visitLane)) {
      return { status: "INVALID_CONFIGURATION" };
    }

    const activeSession = await transaction.queueSession.findFirst({
      where: {
        branchId,
        status: { in: [...activeSessionStatuses] },
      },
      select: { id: true },
    });
    if (activeSession) {
      return { status: "ACTIVE_SESSION_EXISTS" };
    }

    const previousSnapshot = await loadBranchQueueConfigSnapshot(
      transaction,
      branchId,
    );
    if (
      previousSnapshot.configuration &&
      previousSnapshot.configuration.operatingModel !== input.operatingModel
    ) {
      const activeEntryCount = await transaction.queueEntry.count({
        where: {
          branchId,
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
      if (activeEntryCount > 0) {
        return { status: "ACTIVE_ENTRIES_EXIST" };
      }
    }

    const branchServices = await transaction.branchService.findMany({
      where: { branchId },
      select: { id: true, isActive: true, queueEnabled: true },
    });
    const enabledServices = branchServices.filter(
      (service) => service.isActive && service.queueEnabled,
    );
    const branchServiceMap = new Map(
      branchServices.map((service) => [service.id, service]),
    );

    if (input.operatingModel === "TASK") {
      const requestedTaskLanes = input.taskLanes!;
      for (const taskLane of requestedTaskLanes) {
        const svc = branchServiceMap.get(taskLane.branchServiceId);
        if (!svc) return { status: "BRANCH_SERVICE_NOT_FOUND" };
        if (!svc.isActive || !svc.queueEnabled) {
          return { status: "INVALID_CONFIGURATION" };
        }
      }
      const requestedIds = new Set(
        requestedTaskLanes.map((item) => item.branchServiceId),
      );
      if (
        enabledServices.length === 0 ||
        enabledServices.some((service) => !requestedIds.has(service.id))
      ) {
        return { status: "TASK_LANES_INCOMPLETE" };
      }
    }

    const closingTimeDate = parseTimeToDate(input.closingTime);
    const earlyMinutes =
      input.appointmentEarlyCheckInMinutes ??
      previousSnapshot.configuration?.appointmentEarlyCheckInMinutes ??
      0;
    const lateMinutes =
      input.appointmentLateGraceMinutes ??
      previousSnapshot.configuration?.appointmentLateGraceMinutes ??
      0;

    await transaction.queueBranchConfiguration.upsert({
      where: { branchId },
      create: {
        id: randomUUID(),
        branchId,
        operatingModel: input.operatingModel,
        timezone: canonicalTimezone,
        closingTime: closingTimeDate,
        appointmentEarlyCheckInMinutes: earlyMinutes,
        appointmentLateGraceMinutes: lateMinutes,
      },
      update: {
        operatingModel: input.operatingModel,
        timezone: canonicalTimezone,
        closingTime: closingTimeDate,
        appointmentEarlyCheckInMinutes: earlyMinutes,
        appointmentLateGraceMinutes: lateMinutes,
      },
    });

    const existingLanes = await transaction.queueLane.findMany({
      where: { branchId },
      select: { id: true, kind: true, branchServiceId: true },
    });

    if (input.operatingModel === "VISIT") {
      const visitLane = input.visitLane!;
      const existingVisit = existingLanes.find(
        (lane) => lane.kind === "VISIT" && lane.branchServiceId === null,
      );
      if (existingVisit) {
        await transaction.queueLane.update({
          where: { id: existingVisit.id },
          data: {
            name: visitLane.name,
            tokenPrefix: visitLane.tokenPrefix,
            capacity: visitLane.capacity,
            isActive: true,
          },
        });
      } else {
        await transaction.queueLane.create({
          data: {
            id: randomUUID(),
            branchId,
            kind: "VISIT",
            branchServiceId: null,
            name: visitLane.name,
            tokenPrefix: visitLane.tokenPrefix,
            capacity: visitLane.capacity,
            isActive: true,
          },
        });
      }

      await transaction.queueLane.updateMany({
        where: { branchId, kind: "TASK", isActive: true },
        data: { isActive: false },
      });
    } else {
      await transaction.queueLane.updateMany({
        where: { branchId, kind: "VISIT", isActive: true },
        data: { isActive: false },
      });

      const taskLanes = input.taskLanes!;
      const activeTaskServiceIds = new Set(
        taskLanes.map((lane) => lane.branchServiceId),
      );
      for (const taskLane of taskLanes) {
        const existingTask = existingLanes.find(
          (lane) =>
            lane.kind === "TASK" &&
            lane.branchServiceId === taskLane.branchServiceId,
        );
        if (existingTask) {
          await transaction.queueLane.update({
            where: { id: existingTask.id },
            data: {
              name: taskLane.name,
              tokenPrefix: taskLane.tokenPrefix,
              capacity: taskLane.capacity,
              isActive: true,
            },
          });
        } else {
          await transaction.queueLane.create({
            data: {
              id: randomUUID(),
              branchId,
              kind: "TASK",
              branchServiceId: taskLane.branchServiceId,
              name: taskLane.name,
              tokenPrefix: taskLane.tokenPrefix,
              capacity: taskLane.capacity,
              isActive: true,
            },
          });
        }
      }

      await transaction.queueLane.updateMany({
        where: {
          branchId,
          kind: "TASK",
          isActive: true,
          branchServiceId: { notIn: [...activeTaskServiceIds] },
        },
        data: { isActive: false },
      });
    }

    const updatedSnapshot = await loadBranchQueueConfigSnapshot(
      transaction,
      branchId,
    );

    await transaction.queueConfigurationEvent.create({
      data: {
        branchId,
        action: "CONFIGURATION_UPDATED",
        ...actorFields(actor),
        ...(input.reason ? { reason: input.reason } : {}),
        previousConfig: previousSnapshot as Prisma.InputJsonValue,
        newConfig: updatedSnapshot as Prisma.InputJsonValue,
      },
    });

    return {
      status: "OK",
      data: {
        branchId,
        ...updatedSnapshot,
      },
    };
  });

/** Updates lane capacity directly when closed or atomically updates active session snapshot via DB audit trigger. */
export const updateQueueLaneCapacity = async (
  branchId: string,
  laneId: string,
  actor: QueueOperationActor,
  input: { capacity: number; reason: string },
): Promise<
  | {
      status: "OK";
      data: {
        laneId: string;
        sessionLaneId: string | null;
        previousCapacity: number | null;
        capacity: number;
        reservedCount: number;
      };
    }
  | { status: ConfigurationFailure }
> =>
  prisma.$transaction(async (transaction) => {
    await acquireBranchQueueLock(transaction, branchId);

    const lane = await transaction.queueLane.findFirst({
      where: { id: laneId, branchId },
      select: { id: true, capacity: true, isActive: true },
    });
    if (!lane) return { status: "LANE_NOT_FOUND" };

    const activeSession = await transaction.queueSession.findFirst({
      where: {
        branchId,
        status: { in: [...activeSessionStatuses] },
      },
      select: { id: true },
    });

    if (activeSession) {
      await transaction.$queryRaw<Array<{ id: string }>>`
        SELECT "id"
        FROM "queue_sessions"
        WHERE "id" = ${activeSession.id}::uuid
          AND "branch_id" = ${branchId}::uuid
        FOR SHARE
      `;
      const sessionLanes = await transaction.$queryRaw<
        Array<{ id: string; capacity: number; reserved_count: number }>
      >`
        SELECT "id", "capacity", "reserved_count"
        FROM "queue_session_lanes"
        WHERE "session_id" = ${activeSession.id}::uuid
          AND "lane_id" = ${laneId}::uuid
          AND "branch_id" = ${branchId}::uuid
        FOR UPDATE
      `;
      const sessionLane = sessionLanes[0];
      if (!sessionLane) {
        return { status: "QUEUE_LANE_UNAVAILABLE" };
      }
      if (input.capacity < sessionLane.reserved_count) {
        return { status: "CAPACITY_BELOW_RESERVED_COUNT" };
      }

      const actorInfo = actorFields(actor);
      await transaction.$executeRaw`
        SELECT set_queue_capacity_actor_context(
          ${actorInfo.actorType}::"QueueAuditActorType",
          ${actorInfo.actorUserId}::uuid,
          ${actorInfo.actorStaffId}::uuid,
          ${input.reason}::text
        )
      `;

      await transaction.$executeRaw`
        UPDATE "queue_session_lanes"
        SET "capacity" = ${input.capacity},
            "updated_at" = (clock_timestamp() AT TIME ZONE 'UTC')
        WHERE "id" = ${sessionLane.id}::uuid
          AND "session_id" = ${activeSession.id}::uuid
          AND "branch_id" = ${branchId}::uuid
      `;

      await transaction.queueConfigurationEvent.create({
        data: {
          branchId,
          action: "CAPACITY_UPDATED",
          ...actorInfo,
          reason: input.reason,
          previousConfig: {
            laneId,
            sessionLaneId: sessionLane.id,
            capacity: sessionLane.capacity,
          },
          newConfig: {
            laneId,
            sessionLaneId: sessionLane.id,
            capacity: input.capacity,
          },
        },
      });

      return {
        status: "OK",
        data: {
          laneId,
          sessionLaneId: sessionLane.id,
          previousCapacity: sessionLane.capacity,
          capacity: input.capacity,
          reservedCount: sessionLane.reserved_count,
        },
      };
    }

    await transaction.$queryRaw<Array<{ id: string }>>`
      SELECT "id"
      FROM "queue_lanes"
      WHERE "id" = ${laneId}::uuid
        AND "branch_id" = ${branchId}::uuid
      FOR UPDATE
    `;

    await transaction.queueLane.update({
      where: { id: laneId },
      data: { capacity: input.capacity },
    });

    await transaction.queueConfigurationEvent.create({
      data: {
        branchId,
        action: "CAPACITY_UPDATED",
        ...actorFields(actor),
        reason: input.reason,
        previousConfig: { laneId, capacity: lane.capacity },
        newConfig: { laneId, capacity: input.capacity },
      },
    });

    return {
      status: "OK",
      data: {
        laneId,
        sessionLaneId: null,
        previousCapacity: lane.capacity,
        capacity: input.capacity,
        reservedCount: 0,
      },
    };
  });

/** Enables or disables a branch service for queue participation while auditing the change. */
export const updateBranchServiceQueueStatus = async (
  branchId: string,
  branchServiceId: string,
  actor: QueueOperationActor,
  input: { queueEnabled?: boolean; isActive?: boolean; reason?: string },
): Promise<
  | {
      status: "OK";
      data: { id: string; branchId: string; isActive: boolean; queueEnabled: boolean };
    }
  | { status: "BRANCH_SERVICE_NOT_FOUND" | "INVALID_CONFIGURATION" }
> =>
  prisma.$transaction(async (transaction) => {
    await acquireBranchQueueLock(transaction, branchId);

    if (input.queueEnabled === undefined && input.isActive === undefined) {
      return { status: "INVALID_CONFIGURATION" };
    }

    const lockedServices = await transaction.$queryRaw<
      Array<{ id: string; is_active: boolean; queue_enabled: boolean }>
    >`
      SELECT "id", "is_active", "queue_enabled"
      FROM "branch_services"
      WHERE "id" = ${branchServiceId}::uuid
        AND "branch_id" = ${branchId}::uuid
      FOR UPDATE
    `;
    const current = lockedServices[0];
    if (!current) {
      return { status: "BRANCH_SERVICE_NOT_FOUND" };
    }

    const updated = await transaction.branchService.update({
      where: { id: branchServiceId },
      data: {
        ...(input.queueEnabled !== undefined
          ? { queueEnabled: input.queueEnabled }
          : {}),
        ...(input.isActive !== undefined ? { isActive: input.isActive } : {}),
      },
      select: { id: true, branchId: true, isActive: true, queueEnabled: true },
    });

    await transaction.queueConfigurationEvent.create({
      data: {
        branchId,
        action: "SERVICE_QUEUE_UPDATED",
        ...actorFields(actor),
        ...(input.reason ? { reason: input.reason } : {}),
        previousConfig: {
          branchServiceId,
          isActive: current.is_active,
          queueEnabled: current.queue_enabled,
        },
        newConfig: {
          branchServiceId,
          isActive: updated.isActive,
          queueEnabled: updated.queueEnabled,
        },
      },
    });

    return { status: "OK", data: updated };
  });
