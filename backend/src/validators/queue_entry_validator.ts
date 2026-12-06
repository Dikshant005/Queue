import * as z from "zod";

export const queueEntryParamsSchema = z.object({
  branchId: z.string().uuid(),
});

export const submitQueueEntryBodySchema = z
  .object({
    branchServiceIds: z.array(z.string().uuid()).min(1),
    idempotencyKey: z.string().trim().min(1).max(200),
  })
  .strict()
  .superRefine(({ branchServiceIds }, context) => {
    const normalizedIds = branchServiceIds.map((id) => id.toLowerCase());
    if (new Set(normalizedIds).size !== normalizedIds.length) {
      context.addIssue({
        code: "custom",
        message: "Selected services must not contain duplicates.",
        path: ["branchServiceIds"],
      });
    }
  });

export type SubmitQueueEntryBody = z.infer<
  typeof submitQueueEntryBodySchema
>;
