import type { Prisma } from "../../generated/prisma/client.js";
import {
  QueueAuditActorType,
  ReviewEventAction,
  ReviewModerationStatus,
} from "../../generated/prisma/enums.js";
import { prisma } from "../lib/prisma.js";
import { getReviewSummaryAggregate } from "./review_aggregation_service.js";
import type {
  ListStaffReviewsQuery,
  UpsertBusinessResponseBody,
} from "../validators/review_validator.js";

export type StaffReviewActor = {
  userId: string;
  branchStaffId: string | null;
  isOwner: boolean;
};

export type StaffReviewFailure =
  | "REVIEW_NOT_FOUND"
  | "REVIEW_HIDDEN"
  | "RESPONSE_ALREADY_EXISTS"
  | "RESPONSE_NOT_FOUND"
  | "BRANCH_NOT_FOUND"
  | "INSUFFICIENT_PERMISSION";

const staffReviewSelect = {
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
  businessResponseByUserId: true,
  businessResponseByStaffId: true,
  businessResponseCreatedAt: true,
  businessResponseUpdatedAt: true,
  createdAt: true,
  updatedAt: true,
  user: {
    select: {
      fullName: true,
      avatarUrl: true,
    },
  },
  branch: {
    select: {
      id: true,
      businessId: true,
      name: true,
    },
  },
  service: {
    select: {
      id: true,
      name: true,
    },
  },
  _count: {
    select: {
      reports: true,
    },
  },
} satisfies Prisma.ReviewSelect;

type StaffReviewRow = Prisma.ReviewGetPayload<{
  select: typeof staffReviewSelect;
}>;

const serializeStaffReview = (row: StaffReviewRow) => ({
  id: row.id,
  sourceType: row.appointmentId
    ? ("APPOINTMENT" as const)
    : row.queueEntryId
      ? ("QUEUE_ENTRY" as const)
      : ("QUEUE_TOKEN" as const),
  appointmentId: row.appointmentId,
  queueEntryId: row.queueEntryId,
  queueTokenId: row.queueTokenId,
  rating: row.rating,
  comment: row.comment,
  tags: row.tags,
  moderationStatus: row.moderationStatus,
  reportCount: row._count.reports,
  customer: {
    fullName: row.user.fullName,
    avatarUrl: row.user.avatarUrl,
  },
  branch: {
    id: row.branch.id,
    businessId: row.branch.businessId,
    name: row.branch.name,
  },
  service: row.service,
  businessResponse:
    row.businessResponseText !== null
      ? {
          text: row.businessResponseText,
          respondedByUserId: row.businessResponseByUserId,
          respondedByStaffId: row.businessResponseByStaffId,
          createdAt: row.businessResponseCreatedAt,
          updatedAt: row.businessResponseUpdatedAt,
        }
      : null,
  createdAt: row.createdAt,
  updatedAt: row.updatedAt,
});

const buildStaffReviewWhere = (
  branchIds: string[],
  query: ListStaffReviewsQuery,
): Prisma.ReviewWhereInput => ({
  branchId: { in: branchIds },
  deletedAt: null,
  moderationStatus: query.moderationStatus ?? {
    not: ReviewModerationStatus.HIDDEN,
  },
  ...(query.rating !== undefined ? { rating: query.rating } : {}),
  ...(query.hasResponse === true
    ? { businessResponseText: { not: null } }
    : query.hasResponse === false
      ? { businessResponseText: null }
      : {}),
});

const listReviewsForBranches = async (
  branchIds: string[],
  query: ListStaffReviewsQuery,
) => {
  const where = buildStaffReviewWhere(branchIds, query);
  const [summary, total, rows] = await Promise.all([
    getReviewSummaryAggregate({ branchId: { in: branchIds } }),
    prisma.review.count({ where }),
    prisma.review.findMany({
      where,
      skip: (query.page - 1) * query.limit,
      take: query.limit,
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      select: staffReviewSelect,
    }),
  ]);

  const totalPages = Math.ceil(total / query.limit);
  return {
    summary,
    items: rows.map(serializeStaffReview),
    pagination: {
      page: query.page,
      limit: query.limit,
      total,
      totalPages,
      hasNext: query.page < totalPages,
    },
  };
};

export const listBranchReviewsForStaff = async (
  branchId: string,
  query: ListStaffReviewsQuery,
) => listReviewsForBranches([branchId], query);

export const listBusinessReviewsForStaff = async (
  businessId: string,
  authorizedBranchIds: string[],
  query: ListStaffReviewsQuery,
): Promise<
  | { status: "OK"; data: Awaited<ReturnType<typeof listReviewsForBranches>> }
  | { status: StaffReviewFailure }
> => {
  if (query.branchId) {
    if (!authorizedBranchIds.includes(query.branchId)) {
      const branch = await prisma.branch.findUnique({
        where: { id: query.branchId },
        select: { businessId: true },
      });
      if (!branch || branch.businessId !== businessId) {
        return { status: "BRANCH_NOT_FOUND" };
      }
      return { status: "INSUFFICIENT_PERMISSION" };
    }
    return {
      status: "OK",
      data: await listReviewsForBranches([query.branchId], query),
    };
  }

  return {
    status: "OK",
    data: await listReviewsForBranches(authorizedBranchIds, query),
  };
};

const fetchStaffReviewDetail = async (reviewId: string) => {
  const row = await prisma.review.findUnique({
    where: { id: reviewId },
    select: {
      ...staffReviewSelect,
      events: {
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        select: {
          id: true,
          action: true,
          actorType: true,
          metadata: true,
          createdAt: true,
        },
      },
    },
  });
  if (!row) return null;

  return {
    ...serializeStaffReview(row),
    events: row.events,
  };
};

export const getBranchReviewDetailForStaff = async (
  branchId: string,
  reviewId: string,
) => {
  const found = await prisma.review.findFirst({
    where: { id: reviewId, branchId, deletedAt: null },
    select: { id: true },
  });
  if (!found) return null;
  return fetchStaffReviewDetail(found.id);
};

export const getBusinessReviewScopeForStaff = async (
  businessId: string,
  reviewId: string,
) =>
  prisma.review.findFirst({
    where: {
      id: reviewId,
      deletedAt: null,
      branch: { is: { businessId } },
    },
    select: { id: true, branchId: true },
  });

export const getBusinessReviewDetailForStaff = async (
  businessId: string,
  authorizedBranchIds: string[],
  reviewId: string,
): Promise<
  | { status: "OK"; data: NonNullable<Awaited<ReturnType<typeof fetchStaffReviewDetail>>> }
  | { status: StaffReviewFailure }
> => {
  const ref = await getBusinessReviewScopeForStaff(businessId, reviewId);
  if (!ref) return { status: "REVIEW_NOT_FOUND" };
  if (!authorizedBranchIds.includes(ref.branchId)) {
    return { status: "INSUFFICIENT_PERMISSION" };
  }

  const detail = await fetchStaffReviewDetail(ref.id);
  if (!detail) return { status: "REVIEW_NOT_FOUND" };
  return { status: "OK", data: detail };
};

const mutateBranchReviewResponse = async (
  branchId: string,
  reviewId: string,
  actor: StaffReviewActor,
  mode: "ADD" | "UPDATE" | "REMOVE",
  body?: UpsertBusinessResponseBody,
): Promise<
  | { status: "OK"; data: ReturnType<typeof serializeStaffReview> }
  | { status: StaffReviewFailure }
> =>
  prisma.$transaction(async (transaction) => {
    const locked = await transaction.$queryRaw<
      Array<{
        id: string;
        branch_id: string;
        deleted_at: Date | null;
        moderation_status: string;
        business_response_text: string | null;
      }>
    >`
      SELECT
        "id",
        "branch_id",
        "deleted_at",
        "moderation_status",
        "business_response_text"
      FROM "reviews"
      WHERE "id" = ${reviewId}::uuid
        AND "branch_id" = ${branchId}::uuid
      FOR UPDATE
    `;
    const review = locked[0];
    if (!review || review.deleted_at !== null) {
      return { status: "REVIEW_NOT_FOUND" as const };
    }
    if (
      mode !== "REMOVE" &&
      review.moderation_status === ReviewModerationStatus.HIDDEN
    ) {
      return { status: "REVIEW_HIDDEN" as const };
    }

    const hasExisting = review.business_response_text !== null;
    if (mode === "ADD" && hasExisting) {
      return { status: "RESPONSE_ALREADY_EXISTS" as const };
    }
    if ((mode === "UPDATE" || mode === "REMOVE") && !hasExisting) {
      return { status: "RESPONSE_NOT_FOUND" as const };
    }

    const now = new Date();
    const updated = await transaction.review.update({
      where: { id: review.id },
      data:
        mode === "REMOVE"
          ? {
              businessResponseText: null,
              businessResponseByUserId: null,
              businessResponseByStaffId: null,
              businessResponseCreatedAt: null,
              businessResponseUpdatedAt: null,
            }
          : {
              businessResponseText: body!.text,
              businessResponseByUserId: actor.userId,
              businessResponseByStaffId: actor.branchStaffId,
              ...(mode === "ADD" ? { businessResponseCreatedAt: now } : {}),
              businessResponseUpdatedAt: now,
            },
      select: staffReviewSelect,
    });

    await transaction.reviewEvent.create({
      data: {
        reviewId: review.id,
        action:
          mode === "ADD"
            ? ReviewEventAction.RESPONSE_ADDED
            : mode === "UPDATE"
              ? ReviewEventAction.RESPONSE_UPDATED
              : ReviewEventAction.RESPONSE_REMOVED,
        actorType: actor.isOwner
          ? QueueAuditActorType.BUSINESS_OWNER
          : QueueAuditActorType.BRANCH_STAFF,
        actorUserId: actor.userId,
        actorStaffId: actor.branchStaffId,
      },
    });

    return { status: "OK" as const, data: serializeStaffReview(updated) };
  });

export const addBranchReviewResponse = (
  branchId: string,
  reviewId: string,
  actor: StaffReviewActor,
  body: UpsertBusinessResponseBody,
) => mutateBranchReviewResponse(branchId, reviewId, actor, "ADD", body);

export const updateBranchReviewResponse = (
  branchId: string,
  reviewId: string,
  actor: StaffReviewActor,
  body: UpsertBusinessResponseBody,
) => mutateBranchReviewResponse(branchId, reviewId, actor, "UPDATE", body);

export const removeBranchReviewResponse = (
  branchId: string,
  reviewId: string,
  actor: StaffReviewActor,
) => mutateBranchReviewResponse(branchId, reviewId, actor, "REMOVE");
