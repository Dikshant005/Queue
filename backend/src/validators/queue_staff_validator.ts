import * as z from "zod";

export const queueStaffEntryParamsSchema = z.object({
  branchId: z.string().uuid(),
  entryId: z.string().uuid(),
});

export const queueStaffLaneParamsSchema = z.object({
  branchId: z.string().uuid(),
  laneId: z.string().uuid(),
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
