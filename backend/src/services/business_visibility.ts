import { BusinessVerificationStatus } from "../../generated/prisma/enums.js";
import type { Prisma } from "../../generated/prisma/client.js";

/**
 * Customer-facing discovery/booking visibility predicate.
 * Unapproved or suspended businesses (`DRAFT`, `PENDING_REVIEW`, `REJECTED`,
 * `SUSPENDED`) are excluded even if `status` were ever set to `"active"`.
 * Pre-existing fixture rows with `verificationStatus: null` and
 * `status: "active"` remain supported for backward compatibility.
 */
export const PUBLIC_BUSINESS_WHERE: Prisma.BusinessWhereInput = {
  status: "active",
  OR: [
    { verificationStatus: null },
    { verificationStatus: BusinessVerificationStatus.APPROVED },
  ],
};

export const isBusinessPubliclyVisible = (business: {
  status: string;
  verificationStatus: BusinessVerificationStatus | null;
}): boolean =>
  business.status === "active" &&
  (business.verificationStatus === null ||
    business.verificationStatus === BusinessVerificationStatus.APPROVED);
