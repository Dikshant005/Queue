import * as z from "zod";

const TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/;

const isValidCalendarDate = (value: string): boolean => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [year, month, day] = value.split("-").map(Number);
  const candidate = new Date(Date.UTC(year, month - 1, day));
  return (
    candidate.getUTCFullYear() === year &&
    candidate.getUTCMonth() === month - 1 &&
    candidate.getUTCDate() === day
  );
};

const timeToSeconds = (value: string): number => {
  const parts = value.split(":").map(Number);
  return parts[0] * 3600 + parts[1] * 60 + (parts[2] ?? 0);
};

const timeStringSchema = z
  .string()
  .trim()
  .regex(TIME_PATTERN, "Time must match HH:MM or HH:MM:SS.");

const dayOfWeekParamSchema = z
  .string()
  .regex(/^[0-6]$/, "dayOfWeek must be an integer between 0 and 6.")
  .transform((value) => Number(value));

const isoDateTimeWithOffsetSchema = z
  .string()
  .trim()
  .refine(
    (value) =>
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,6})?)?(Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.test(
        value,
      ) && !Number.isNaN(Date.parse(value)),
    "Timestamp must be a valid ISO-8601 datetime with timezone offset or Z.",
  )
  .transform((value) => new Date(value));

const reasonSchema = z.string().trim().min(1).max(500).optional();

export const operatingHoursParamsSchema = z.object({
  branchId: z.string().uuid(),
  operatingHoursId: z.string().uuid(),
});

export const operatingHoursWeekdayParamsSchema = z.object({
  branchId: z.string().uuid(),
  dayOfWeek: dayOfWeekParamSchema,
});

export const closureParamsSchema = z.object({
  branchId: z.string().uuid(),
  closureId: z.string().uuid(),
});

export const branchStaffParamsSchema = z.object({
  branchId: z.string().uuid(),
  staffId: z.string().uuid(),
});

export const staffScheduleParamsSchema = z.object({
  branchId: z.string().uuid(),
  staffId: z.string().uuid(),
  scheduleId: z.string().uuid(),
});

export const staffScheduleWeekdayParamsSchema = z.object({
  branchId: z.string().uuid(),
  staffId: z.string().uuid(),
  dayOfWeek: dayOfWeekParamSchema,
});

export const staffServiceParamsSchema = z.object({
  branchId: z.string().uuid(),
  staffId: z.string().uuid(),
  branchServiceId: z.string().uuid(),
});

export const optionalAuditReasonBodySchema = z
  .object({
    reason: reasonSchema,
  })
  .strict();

const appointmentConfigFields = {
  acceptsAppointments: z.boolean().optional(),
  slotIntervalMinutes: z.number().int().min(1).max(240).optional(),
  bufferMinutes: z.number().int().min(0).max(240).optional(),
  bookingCutoffMinutes: z.number().int().min(0).max(10_080).optional(),
  cancellationCutoffMinutes: z.number().int().min(0).max(43_200).optional(),
  reschedulingCutoffMinutes: z.number().int().min(0).max(43_200).optional(),
  maxAdvanceBookingDays: z.number().int().min(0).max(365).optional(),
  timezone: z.string().trim().min(1).max(100).optional(),
  reason: reasonSchema,
};

export const upsertAppointmentConfigBodySchema = z
  .object(appointmentConfigFields)
  .strict();

export const updateAppointmentConfigBodySchema = z
  .object(appointmentConfigFields)
  .strict()
  .superRefine((value, context) => {
    if (
      value.acceptsAppointments === undefined &&
      value.slotIntervalMinutes === undefined &&
      value.bufferMinutes === undefined &&
      value.bookingCutoffMinutes === undefined &&
      value.cancellationCutoffMinutes === undefined &&
      value.reschedulingCutoffMinutes === undefined &&
      value.maxAdvanceBookingDays === undefined &&
      value.timezone === undefined
    ) {
      context.addIssue({
        code: "custom",
        message: "Provide at least one appointment configuration field to update.",
      });
    }
  });

export const createOperatingHoursBodySchema = z
  .object({
    dayOfWeek: z.number().int().min(0).max(6),
    isClosed: z.boolean().optional(),
    startTime: timeStringSchema.optional(),
    endTime: timeStringSchema.optional(),
    reason: reasonSchema,
  })
  .strict()
  .superRefine((value, context) => {
    const isClosed = value.isClosed ?? false;
    if (isClosed) {
      const nonZeroStart =
        value.startTime !== undefined && timeToSeconds(value.startTime) !== 0;
      const nonZeroEnd =
        value.endTime !== undefined && timeToSeconds(value.endTime) !== 0;
      if (nonZeroStart || nonZeroEnd) {
        context.addIssue({
          code: "custom",
          message: "Closed operating-hours entry must not specify non-zero open hours.",
        });
      }
      return;
    }
    if (!value.startTime || !value.endTime) {
      context.addIssue({
        code: "custom",
        message: "startTime and endTime are required when isClosed is false.",
      });
      return;
    }
    if (timeToSeconds(value.startTime) >= timeToSeconds(value.endTime)) {
      context.addIssue({
        code: "custom",
        message: "startTime must be earlier than endTime.",
        path: ["endTime"],
      });
    }
  });

export const updateOperatingHoursBodySchema = z
  .object({
    dayOfWeek: z.number().int().min(0).max(6).optional(),
    isClosed: z.boolean().optional(),
    startTime: timeStringSchema.optional(),
    endTime: timeStringSchema.optional(),
    reason: reasonSchema,
  })
  .strict()
  .superRefine((value, context) => {
    if (
      value.dayOfWeek === undefined &&
      value.isClosed === undefined &&
      value.startTime === undefined &&
      value.endTime === undefined
    ) {
      context.addIssue({
        code: "custom",
        message: "Provide at least one operating-hours field to update.",
      });
      return;
    }
    if (value.isClosed === true) {
      const nonZeroStart =
        value.startTime !== undefined && timeToSeconds(value.startTime) !== 0;
      const nonZeroEnd =
        value.endTime !== undefined && timeToSeconds(value.endTime) !== 0;
      if (nonZeroStart || nonZeroEnd) {
        context.addIssue({
          code: "custom",
          message: "Closed operating-hours entry must not specify non-zero open hours.",
        });
      }
      return;
    }
    if (
      value.startTime !== undefined &&
      value.endTime !== undefined &&
      timeToSeconds(value.startTime) >= timeToSeconds(value.endTime)
    ) {
      context.addIssue({
        code: "custom",
        message: "startTime must be earlier than endTime.",
        path: ["endTime"],
      });
    }
  });

const operatingHoursRangeSchema = z
  .object({
    startTime: timeStringSchema,
    endTime: timeStringSchema,
  })
  .strict()
  .superRefine((value, context) => {
    if (timeToSeconds(value.startTime) >= timeToSeconds(value.endTime)) {
      context.addIssue({
        code: "custom",
        message: "startTime must be earlier than endTime.",
        path: ["endTime"],
      });
    }
  });

export const replaceWeekdayOperatingHoursBodySchema = z
  .object({
    isClosed: z.boolean(),
    ranges: z.array(operatingHoursRangeSchema).max(24).optional(),
    reason: reasonSchema,
  })
  .strict()
  .superRefine((value, context) => {
    if (value.isClosed && value.ranges && value.ranges.length > 0) {
      context.addIssue({
        code: "custom",
        message: "Closed weekday cannot include operating-hour ranges.",
        path: ["ranges"],
      });
    }
    if (!value.isClosed && (!value.ranges || value.ranges.length === 0)) {
      context.addIssue({
        code: "custom",
        message: "Open weekday requires at least one operating-hour range.",
        path: ["ranges"],
      });
    }
  });

export const createBranchClosureBodySchema = z
  .object({
    closureDate: z
      .string()
      .trim()
      .refine(
        isValidCalendarDate,
        "closureDate must be a valid YYYY-MM-DD calendar date.",
      )
      .optional(),
    startsAt: isoDateTimeWithOffsetSchema.optional(),
    endsAt: isoDateTimeWithOffsetSchema.optional(),
    reason: reasonSchema,
  })
  .strict()
  .superRefine((value, context) => {
    const hasFullDay = value.closureDate !== undefined;
    const hasRange = value.startsAt !== undefined || value.endsAt !== undefined;

    if (hasFullDay && hasRange) {
      context.addIssue({
        code: "custom",
        message: "Specify either closureDate or startsAt/endsAt, not both.",
      });
      return;
    }
    if (!hasFullDay && (!value.startsAt || !value.endsAt)) {
      context.addIssue({
        code: "custom",
        message: "Specify closureDate or both startsAt and endsAt.",
      });
      return;
    }
    if (
      value.startsAt &&
      value.endsAt &&
      value.startsAt.getTime() >= value.endsAt.getTime()
    ) {
      context.addIssue({
        code: "custom",
        message: "startsAt must be earlier than endsAt.",
        path: ["endsAt"],
      });
    }
  });

export const updateBranchClosureBodySchema = z
  .object({
    closureDate: z
      .string()
      .trim()
      .refine(
        isValidCalendarDate,
        "closureDate must be a valid YYYY-MM-DD calendar date.",
      )
      .optional(),
    startsAt: isoDateTimeWithOffsetSchema.optional(),
    endsAt: isoDateTimeWithOffsetSchema.optional(),
    reason: reasonSchema,
  })
  .strict()
  .superRefine((value, context) => {
    if (
      value.closureDate === undefined &&
      value.startsAt === undefined &&
      value.endsAt === undefined &&
      value.reason === undefined
    ) {
      context.addIssue({
        code: "custom",
        message: "Provide at least one closure field to update.",
      });
      return;
    }
    const hasFullDay = value.closureDate !== undefined;
    const hasRange = value.startsAt !== undefined || value.endsAt !== undefined;
    if (hasFullDay && hasRange) {
      context.addIssue({
        code: "custom",
        message: "Specify either closureDate or startsAt/endsAt, not both.",
      });
      return;
    }
    if (
      value.startsAt &&
      value.endsAt &&
      value.startsAt.getTime() >= value.endsAt.getTime()
    ) {
      context.addIssue({
        code: "custom",
        message: "startsAt must be earlier than endsAt.",
        path: ["endsAt"],
      });
    }
  });

export const createStaffScheduleBodySchema = z
  .object({
    dayOfWeek: z.number().int().min(0).max(6),
    startTime: timeStringSchema,
    endTime: timeStringSchema,
    isAvailable: z.boolean().optional(),
    reason: reasonSchema,
  })
  .strict()
  .superRefine((value, context) => {
    if (timeToSeconds(value.startTime) >= timeToSeconds(value.endTime)) {
      context.addIssue({
        code: "custom",
        message: "startTime must be earlier than endTime.",
        path: ["endTime"],
      });
    }
  });

export const updateStaffScheduleBodySchema = z
  .object({
    dayOfWeek: z.number().int().min(0).max(6).optional(),
    startTime: timeStringSchema.optional(),
    endTime: timeStringSchema.optional(),
    isAvailable: z.boolean().optional(),
    reason: reasonSchema,
  })
  .strict()
  .superRefine((value, context) => {
    if (
      value.dayOfWeek === undefined &&
      value.startTime === undefined &&
      value.endTime === undefined &&
      value.isAvailable === undefined
    ) {
      context.addIssue({
        code: "custom",
        message: "Provide at least one staff schedule field to update.",
      });
      return;
    }
    if (
      value.startTime !== undefined &&
      value.endTime !== undefined &&
      timeToSeconds(value.startTime) >= timeToSeconds(value.endTime)
    ) {
      context.addIssue({
        code: "custom",
        message: "startTime must be earlier than endTime.",
        path: ["endTime"],
      });
    }
  });

const staffScheduleRangeSchema = z
  .object({
    startTime: timeStringSchema,
    endTime: timeStringSchema,
    isAvailable: z.boolean().optional(),
  })
  .strict()
  .superRefine((value, context) => {
    if (timeToSeconds(value.startTime) >= timeToSeconds(value.endTime)) {
      context.addIssue({
        code: "custom",
        message: "startTime must be earlier than endTime.",
        path: ["endTime"],
      });
    }
  });

export const replaceStaffWeekdaySchedulesBodySchema = z
  .object({
    ranges: z.array(staffScheduleRangeSchema).max(24),
    reason: reasonSchema,
  })
  .strict();

export const assignStaffServiceBodySchema = z
  .object({
    branchServiceId: z.string().uuid(),
    reason: reasonSchema,
  })
  .strict();

export const updateBranchStaffStatusBodySchema = z
  .object({
    status: z.enum(["active", "inactive"]),
    reason: reasonSchema,
  })
  .strict();
