import { BusinessVerificationStatus } from "../../generated/prisma/enums.js";
import type { Prisma } from "../../generated/prisma/client.js";

/**
 * Customer-facing discovery/booking visibility predicate.
 * Only businesses with operational `status: "active"` AND explicit
 * `verificationStatus: "APPROVED"` are publicly discoverable/bookable.
 * `DRAFT`, `PENDING_REVIEW`, `REJECTED`, `SUSPENDED`, and legacy `null`
 * businesses remain hidden until explicitly verified and activated.
 */
export const PUBLIC_BUSINESS_WHERE: Prisma.BusinessWhereInput = {
  status: "active",
  verificationStatus: BusinessVerificationStatus.APPROVED,
};

export const isBusinessPubliclyVisible = (business: {
  status: string;
  verificationStatus: BusinessVerificationStatus | null;
}): boolean =>
  business.status === "active" &&
  business.verificationStatus === BusinessVerificationStatus.APPROVED;
