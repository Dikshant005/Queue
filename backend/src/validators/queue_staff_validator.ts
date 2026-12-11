import * as z from "zod";
import { QueueEntryStatus } from "../../generated/prisma/enums.js";
import { paginationQuerySchema } from "./discovery_validator.js";

const queueEntryStatusValues = Object.values(QueueEntryStatus) as [
  (typeof QueueEntryStatus)[keyof typeof QueueEntryStatus],
  ...Array<(typeof QueueEntryStatus)[keyof typeof QueueEntryStatus]>,
];

const parseStatusFilter = (value: unknown): unknown => {
  if (value === undefined || value === "") {
    return undefined;
  }
  const rawList = Array.isArray(value)
    ? value.flatMap((entry) =>
        typeof entry === "string" ? entry.split(",") : [entry],
      )
    : typeof value === "string"
      ? value.split(",")
      : [value];
  const normalized = rawList
    .map((entry) => (typeof entry === "string" ? entry.trim() : entry))
    .filter((entry) => entry !== "");
  if (normalized.length === 0) {
    return undefined;
  }
  return Array.from(new Set(normalized));
};

export const listOperationalQueueEntriesQuerySchema = z
  .object({
    page: paginationQuerySchema.shape.page,
    limit: paginationQuerySchema.shape.limit,
    status: z.preprocess(
      parseStatusFilter,
      z.array(z.enum(queueEntryStatusValues)).min(1).optional(),
    ),
    laneId: z.preprocess(
      (value) => (value === "" ? undefined : value),
      z.string().uuid().optional(),
    ),
  })
  .strict();

export const queueStaffEntryParamsSchema = z.object({
  branchId: z.string().uuid(),
  entryId: z.string().uuid(),
});

export const queueStaffLaneParamsSchema = z.object({
  branchId: z.string().uuid(),
  laneId: z.string().uuid(),
});

export const queueStaffBranchServiceParamsSchema = z.object({
  branchId: z.string().uuid(),
  branchServiceId: z.string().uuid(),
});

export const queueAppointmentCheckInParamsSchema = z.object({
  branchId: z.string().uuid(),
  appointmentId: z.string().uuid(),
  appointmentServiceId: z.string().uuid(),
});

export const checkInAppointmentServiceBodySchema = z.object({}).strict();

export const declineQueueEntryBodySchema = z
  .object({
    reason: z.string().trim().min(1).max(500).optional(),
  })
  .strict();

export const skipQueueEntryBodySchema = declineQueueEntryBodySchema;

export const cancelQueueEntryBodySchema = declineQueueEntryBodySchema;

export const assignQueueEntryBodySchema = z
  .object({
    staffId: z.string().uuid(),
  })
  .strict();

export const reassignQueueEntryBodySchema = z
  .object({
    staffId: z.string().uuid(),
    reason: z.string().trim().min(1).max(500).optional(),
  })
  .strict();

export const optionalReasonBodySchema = declineQueueEntryBodySchema;

export const updateBranchQueueConfigurationBodySchema = z
  .object({
    operatingModel: z.enum(["VISIT", "TASK"]),
    timezone: z.string().trim().min(1).max(100),
    closingTime: z
      .string()
      .trim()
      .regex(
        /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/,
        "Closing time must match HH:MM or HH:MM:SS.",
      ),
    appointmentEarlyCheckInMinutes: z.number().int().min(0).max(1440).optional(),
    appointmentLateGraceMinutes: z.number().int().min(0).max(1440).optional(),
    visitLane: z
      .object({
        name: z.string().trim().min(1).max(100),
        tokenPrefix: z.string().trim().min(1).max(10),
        capacity: z.number().int().min(0).max(10_000),
      })
      .strict()
      .optional(),
    taskLanes: z
      .array(
        z
          .object({
            branchServiceId: z.string().uuid(),
            name: z.string().trim().min(1).max(100),
            tokenPrefix: z.string().trim().min(1).max(10),
            capacity: z.number().int().min(0).max(10_000),
          })
          .strict(),
      )
      .min(1)
      .optional(),
    reason: z.string().trim().min(1).max(500).optional(),
  })
  .strict()
  .superRefine((value, context) => {
    if (
      value.operatingModel === "VISIT" &&
      (!value.visitLane || value.taskLanes)
    ) {
      context.addIssue({
        code: "custom",
        message: "VISIT configuration requires visitLane without taskLanes.",
        path: ["visitLane"],
      });
    }
    if (
      value.operatingModel === "TASK" &&
      (!value.taskLanes || value.visitLane)
    ) {
      context.addIssue({
        code: "custom",
        message: "TASK configuration requires taskLanes without visitLane.",
        path: ["taskLanes"],
      });
    }
    if (value.taskLanes) {
      const seen = new Set<string>();
      for (const lane of value.taskLanes) {
        const key = lane.branchServiceId.toLowerCase();
        if (seen.has(key)) {
          context.addIssue({
            code: "custom",
            message: "taskLanes must not contain duplicate branchServiceId values.",
            path: ["taskLanes"],
          });
          break;
        }
        seen.add(key);
      }
    }
  });

export const updateQueueLaneCapacityBodySchema = z
  .object({
    capacity: z.number().int().min(0).max(10_000),
    reason: z.string().trim().min(1).max(500),
  })
  .strict();

export const updateBranchServiceQueueStatusBodySchema = z
  .object({
    queueEnabled: z.boolean().optional(),
    isActive: z.boolean().optional(),
    reason: z.string().trim().min(1).max(500).optional(),
  })
  .strict()
  .superRefine((value, context) => {
    if (value.queueEnabled === undefined && value.isActive === undefined) {
      context.addIssue({
        code: "custom",
        message: "Provide queueEnabled and/or isActive.",
      });
    }
  });
