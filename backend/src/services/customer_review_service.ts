import type { Prisma } from "../../generated/prisma/client.js";
import {
  QueueAuditActorType,
  QueueEntryStatus,
  ReviewEventAction,
  ReviewModerationStatus,
} from "../../generated/prisma/enums.js";
import { prisma } from "../lib/prisma.js";
import type {
  CreateReviewBody,
  ListMyReviewsQuery,
  ReportReviewBody,
  UpdateReviewBody,
} from "../validators/review_validator.js";

export type CustomerReviewFailure =
  | "QUEUE_ENTRY_NOT_FOUND"
  | "APPOINTMENT_NOT_FOUND"
  | "INTERACTION_NOT_COMPLETED"
  | "INVALID_REVIEW_SERVICE"
  | "REVIEW_ALREADY_EXISTS"
  | "REVIEW_NOT_FOUND"
  | "CANNOT_REPORT_OWN_REVIEW"
  | "REVIEW_ALREADY_REPORTED";

const customerReviewSelect = {
  id: true,
  branchId: true,
  serviceId: true,
  appointmentId: true,
  queueEntryId: true,
  queueTokenId: true,
  rating: true,
  comment: true,
  tags: true,
  moderationStatus: true,
  businessResponseText: true,
  businessResponseCreatedAt: true,
  businessResponseUpdatedAt: true,
  createdAt: true,
  updatedAt: true,
  branch: {
    select: {
      id: true,
      name: true,
      city: true,
      business: {
        select: {
          id: true,
          name: true,
          logo: true,
        },
      },
    },
  },
  service: {
    select: {
      id: true,
      name: true,
    },
  },
} satisfies Prisma.ReviewSelect;

type CustomerReviewRow = Prisma.ReviewGetPayload<{
  select: typeof customerReviewSelect;
}>;

const serializeCustomerReview = (row: CustomerReviewRow) => ({
  id: row.id,
  sourceType: row.appointmentId
    ? ("APPOINTMENT" as const)
    : ("QUEUE_ENTRY" as const),
  appointmentId: row.appointmentId,
  queueEntryId: row.queueEntryId,
  queueTokenId: row.queueTokenId,
  rating: row.rating,
  comment: row.comment,
  tags: row.tags,
  moderationStatus: row.moderationStatus,
  business: row.branch.business,
  branch: {
    id: row.branch.id,
    name: row.branch.name,
    city: row.branch.city,
  },
  service: row.service,
  businessResponse:
    row.businessResponseText !== null
      ? {
          text: row.businessResponseText,
          createdAt: row.businessResponseCreatedAt,
          updatedAt: row.businessResponseUpdatedAt,
        }
      : null,
  createdAt: row.createdAt,
  updatedAt: row.updatedAt,
});

const isUniqueConstraintViolation = (error: unknown): boolean => {
  if (!error || typeof error !== "object") return false;
  const candidate = error as {
    code?: unknown;
    message?: unknown;
    cause?: unknown;
    meta?: { driverAdapterError?: { cause?: { code?: unknown } } };
  };
  if (candidate.code === "P2002" || candidate.code === "23505") {
    return true;
  }
  if (candidate.meta?.driverAdapterError?.cause?.code === "23505") {
    return true;
  }
  if (candidate.cause && isUniqueConstraintViolation(candidate.cause)) {
    return true;
  }
  return (
    typeof candidate.message === "string" &&
    candidate.message.includes("uq_review")
  );
};

const resolveServiceIdFromCandidates = (
  requestedServiceId: string | undefined,
  renderedServiceIds: string[],
): { ok: true; serviceId: string | null } | { ok: false } => {
  const uniqueIds = [...new Set(renderedServiceIds)];
  if (requestedServiceId) {
    if (!uniqueIds.includes(requestedServiceId)) {
      return { ok: false };
    }
    return { ok: true, serviceId: requestedServiceId };
  }
  return {
    ok: true,
    serviceId: uniqueIds.length === 1 ? uniqueIds[0] : null,
  };
};

export const createCustomerReview = async (
  userId: string,
  body: CreateReviewBody,
): Promise<
  | { status: "OK"; data: ReturnType<typeof serializeCustomerReview> }
  | { status: CustomerReviewFailure }
> => {
  try {
    return await prisma.$transaction(async (transaction) => {
      let branchId: string;
      let appointmentId: string | null = null;
      let queueEntryId: string | null = null;
      let resolvedServiceId: string | null = null;

      if (body.queueEntryId) {
        const rows = await transaction.$queryRaw<
          Array<{
            id: string;
            branch_id: string;
            customer_id: string;
            status: string;
          }>
        >`
          SELECT "id", "branch_id", "customer_id", "status"
          FROM "queue_entries"
          WHERE "id" = ${body.queueEntryId}::uuid
          FOR UPDATE
        `;
        const entry = rows[0];
        if (!entry || entry.customer_id !== userId) {
          return { status: "QUEUE_ENTRY_NOT_FOUND" as const };
        }
        if (entry.status !== QueueEntryStatus.COMPLETED) {
          return { status: "INTERACTION_NOT_COMPLETED" as const };
        }

        const existing = await transaction.review.findFirst({
          where: { queueEntryId: entry.id, deletedAt: null },
          select: { id: true },
        });
        if (existing) {
          return { status: "REVIEW_ALREADY_EXISTS" as const };
        }

        const entryServices = await transaction.queueEntryService.findMany({
          where: { queueEntryId: entry.id },
          select: { branchService: { select: { serviceId: true } } },
        });
        const serviceCheck = resolveServiceIdFromCandidates(
          body.serviceId,
          entryServices.map((s) => s.branchService.serviceId),
        );
        if (!serviceCheck.ok) {
          return { status: "INVALID_REVIEW_SERVICE" as const };
        }

        branchId = entry.branch_id;
        queueEntryId = entry.id;
        resolvedServiceId = serviceCheck.serviceId;
      } else {
        const targetAppointmentId = body.appointmentId!;
        const rows = await transaction.$queryRaw<
          Array<{
            id: string;
            branch_id: string;
            user_id: string;
            status: string;
          }>
        >`
          SELECT "id", "branch_id", "user_id", "status"
          FROM "appointments"
          WHERE "id" = ${targetAppointmentId}::uuid
          FOR UPDATE
        `;
        const appointment = rows[0];
        if (!appointment || appointment.user_id !== userId) {
          return { status: "APPOINTMENT_NOT_FOUND" as const };
        }
        if (appointment.status !== "completed") {
          return { status: "INTERACTION_NOT_COMPLETED" as const };
        }

        const existing = await transaction.review.findFirst({
          where: { appointmentId: appointment.id, deletedAt: null },
          select: { id: true },
        });
        if (existing) {
          return { status: "REVIEW_ALREADY_EXISTS" as const };
        }

        const appointmentServices =
          await transaction.appointmentService.findMany({
            where: { appointmentId: appointment.id },
            select: { branchService: { select: { serviceId: true } } },
          });
        const serviceCheck = resolveServiceIdFromCandidates(
          body.serviceId,
          appointmentServices.map((s) => s.branchService.serviceId),
        );
        if (!serviceCheck.ok) {
          return { status: "INVALID_REVIEW_SERVICE" as const };
        }

        branchId = appointment.branch_id;
        appointmentId = appointment.id;
        resolvedServiceId = serviceCheck.serviceId;
      }

      const created = await transaction.review.create({
        data: {
          userId,
          branchId,
          serviceId: resolvedServiceId,
          appointmentId,
          queueEntryId,
          rating: body.rating,
          comment: body.comment ?? null,
          tags: body.tags ?? [],
        },
        select: customerReviewSelect,
      });

      await transaction.reviewEvent.create({
        data: {
          reviewId: created.id,
          action: ReviewEventAction.CREATED,
          actorType: QueueAuditActorType.OTHER_USER,
          actorUserId: userId,
          metadata: {
            rating: created.rating,
            appointmentId,
            queueEntryId,
          },
        },
      });

      return { status: "OK" as const, data: serializeCustomerReview(created) };
    });
  } catch (error) {
    if (isUniqueConstraintViolation(error)) {
      return { status: "REVIEW_ALREADY_EXISTS" };
    }
    throw error;
  }
};

export const listCustomerReviews = async (
  userId: string,
  query: ListMyReviewsQuery,
) => {
  const where: Prisma.ReviewWhereInput = {
    userId,
    deletedAt: null,
    ...(query.rating !== undefined ? { rating: query.rating } : {}),
    ...(query.branchId ? { branchId: query.branchId } : {}),
    ...(query.businessId
      ? { branch: { is: { businessId: query.businessId } } }
      : {}),
  };

  const [total, rows] = await Promise.all([
    prisma.review.count({ where }),
    prisma.review.findMany({
      where,
      skip: (query.page - 1) * query.limit,
      take: query.limit,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      select: customerReviewSelect,
    }),
  ]);

  const totalPages = Math.ceil(total / query.limit);
  return {
    items: rows.map(serializeCustomerReview),
    pagination: {
      page: query.page,
      limit: query.limit,
      total,
      totalPages,
      hasNext: query.page < totalPages,
    },
  };
};

export const getCustomerReviewDetail = async (
  userId: string,
  reviewId: string,
) => {
  const row = await prisma.review.findFirst({
    where: { id: reviewId, userId, deletedAt: null },
    select: customerReviewSelect,
  });
  if (!row) return null;
  return serializeCustomerReview(row);
};

export const updateCustomerReview = async (
  userId: string,
  reviewId: string,
  body: UpdateReviewBody,
): Promise<
  | { status: "OK"; data: ReturnType<typeof serializeCustomerReview> }
  | { status: CustomerReviewFailure }
> =>
  prisma.$transaction(async (transaction) => {
    const existing = await transaction.review.findFirst({
      where: { id: reviewId, userId, deletedAt: null },
      select: { id: true, rating: true, comment: true, tags: true },
    });
    if (!existing) {
      return { status: "REVIEW_NOT_FOUND" as const };
    }

    const updated = await transaction.review.update({
      where: { id: existing.id },
      data: {
        ...(body.rating !== undefined ? { rating: body.rating } : {}),
        ...(body.comment !== undefined ? { comment: body.comment } : {}),
        ...(body.tags !== undefined ? { tags: body.tags } : {}),
      },
      select: customerReviewSelect,
    });

    await transaction.reviewEvent.create({
      data: {
        reviewId: existing.id,
        action: ReviewEventAction.UPDATED,
        actorType: QueueAuditActorType.OTHER_USER,
        actorUserId: userId,
        metadata: {
          previousRating: existing.rating,
          newRating: updated.rating,
        },
      },
    });

    return { status: "OK" as const, data: serializeCustomerReview(updated) };
  });

export const deleteCustomerReview = async (
  userId: string,
  reviewId: string,
): Promise<
  | { status: "OK"; data: { id: string; deletedAt: Date } }
  | { status: CustomerReviewFailure }
> =>
  prisma.$transaction(async (transaction) => {
    const existing = await transaction.review.findFirst({
      where: { id: reviewId, userId, deletedAt: null },
      select: { id: true },
    });
    if (!existing) {
      return { status: "REVIEW_NOT_FOUND" as const };
    }

    const deletedAt = new Date();
    await transaction.review.update({
      where: { id: existing.id },
      data: { deletedAt },
    });

    await transaction.reviewEvent.create({
      data: {
        reviewId: existing.id,
        action: ReviewEventAction.DELETED,
        actorType: QueueAuditActorType.OTHER_USER,
        actorUserId: userId,
      },
    });

    return { status: "OK" as const, data: { id: existing.id, deletedAt } };
  });

export const reportReviewByCustomer = async (
  reporterUserId: string,
  reviewId: string,
  body: ReportReviewBody,
): Promise<
  | {
      status: "OK";
      data: {
        reportId: string;
        reviewId: string;
        moderationStatus: ReviewModerationStatus;
      };
    }
  | { status: CustomerReviewFailure }
> => {
  try {
    return await prisma.$transaction(async (transaction) => {
      const review = await transaction.review.findFirst({
        where: {
          id: reviewId,
          deletedAt: null,
          moderationStatus: { not: ReviewModerationStatus.HIDDEN },
        },
        select: { id: true, userId: true, moderationStatus: true },
      });
      if (!review) {
        return { status: "REVIEW_NOT_FOUND" as const };
      }
      if (review.userId === reporterUserId) {
        return { status: "CANNOT_REPORT_OWN_REVIEW" as const };
      }

      const existingReport = await transaction.reviewReport.findUnique({
        where: {
          reviewId_reporterUserId: {
            reviewId: review.id,
            reporterUserId,
          },
        },
        select: { id: true },
      });
      if (existingReport) {
        return { status: "REVIEW_ALREADY_REPORTED" as const };
      }

      const report = await transaction.reviewReport.create({
        data: {
          reviewId: review.id,
          reporterUserId,
          reason: body.reason,
          details: body.details ?? null,
        },
        select: { id: true },
      });

      let moderationStatus = review.moderationStatus;
      if (review.moderationStatus === ReviewModerationStatus.PUBLISHED) {
        await transaction.review.update({
          where: { id: review.id },
          data: { moderationStatus: ReviewModerationStatus.FLAGGED },
        });
        moderationStatus = ReviewModerationStatus.FLAGGED;
      }

      await transaction.reviewEvent.create({
        data: {
          reviewId: review.id,
          action: ReviewEventAction.REPORTED,
          actorType: QueueAuditActorType.OTHER_USER,
          actorUserId: reporterUserId,
          metadata: {
            reportId: report.id,
            reason: body.reason,
          },
        },
      });

      return {
        status: "OK" as const,
        data: {
          reportId: report.id,
          reviewId: review.id,
          moderationStatus,
        },
      };
    });
  } catch (error) {
    if (isUniqueConstraintViolation(error)) {
      return { status: "REVIEW_ALREADY_REPORTED" };
    }
    throw error;
  }
};
