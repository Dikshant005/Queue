import type { Prisma } from "../../generated/prisma/client.js";
import { ReviewModerationStatus } from "../../generated/prisma/enums.js";
import { prisma } from "../lib/prisma.js";

/**
 * Only non-deleted reviews whose moderation status is not HIDDEN count
 * toward public listings and business/branch rating aggregates.
 */
export const PUBLIC_REVIEW_WHERE: Prisma.ReviewWhereInput = {
  deletedAt: null,
  moderationStatus: { not: ReviewModerationStatus.HIDDEN },
};

export type RatingDistribution = {
  1: number;
  2: number;
  3: number;
  4: number;
  5: number;
};

export type ReviewSummaryAggregate = {
  average: number | null;
  reviewCount: number;
  distribution: RatingDistribution;
};

export type BranchRatingSummary = {
  average: number | null;
  weightedSum: number;
  reviewCount: number;
};

const emptyDistribution = (): RatingDistribution => ({
  1: 0,
  2: 0,
  3: 0,
  4: 0,
  5: 0,
});

export const roundRatingAverage = (
  weightedSum: number,
  reviewCount: number,
): number | null => {
  if (reviewCount <= 0) return null;
  return Math.round((weightedSum / reviewCount) * 10) / 10;
};

/**
 * Fetches rating averages and counts grouped by branchId in a single query.
 */
export const getBranchRatingSummaries = async (
  branchIds: string[],
): Promise<Map<string, BranchRatingSummary>> => {
  if (branchIds.length === 0) {
    return new Map();
  }

  const uniqueBranchIds = [...new Set(branchIds)];
  const rows = await prisma.review.groupBy({
    by: ["branchId"],
    where: {
      branchId: { in: uniqueBranchIds },
      ...PUBLIC_REVIEW_WHERE,
    },
    _avg: { rating: true },
    _count: { _all: true },
  });

  const result = new Map<string, BranchRatingSummary>();
  for (const row of rows) {
    const reviewCount = row._count._all;
    const rawAverage = row._avg.rating;
    const weightedSum =
      rawAverage === null ? 0 : rawAverage * reviewCount;
    result.set(row.branchId, {
      average: roundRatingAverage(weightedSum, reviewCount),
      weightedSum,
      reviewCount,
    });
  }

  return result;
};

/**
 * Computes average rating, total review count, and 1-5 rating distribution
 * using a single database GROUP BY query.
 */
export const getReviewSummaryAggregate = async (
  where: Prisma.ReviewWhereInput,
): Promise<ReviewSummaryAggregate> => {
  const grouped = await prisma.review.groupBy({
    by: ["rating"],
    where: {
      AND: [where, PUBLIC_REVIEW_WHERE],
    },
    _count: { _all: true },
  });

  const distribution = emptyDistribution();
  let reviewCount = 0;
  let weightedSum = 0;

  for (const bucket of grouped) {
    const count = bucket._count._all;
    reviewCount += count;
    weightedSum += bucket.rating * count;
    if (
      bucket.rating === 1 ||
      bucket.rating === 2 ||
      bucket.rating === 3 ||
      bucket.rating === 4 ||
      bucket.rating === 5
    ) {
      distribution[bucket.rating] = count;
    }
  }

  return {
    average: roundRatingAverage(weightedSum, reviewCount),
    reviewCount,
    distribution,
  };
};
