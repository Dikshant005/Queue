import { createHash } from "node:crypto";
import type { Prisma } from "../../generated/prisma/client.js";
import { prisma } from "../lib/prisma.js";
import { isBusinessPubliclyVisible } from "./business_visibility.js";
import type { SubmitQueueEntryBody } from "../validators/queue_entry_validator.js";

const submissionSelect = {
  id: true,
  entryType: true,
  status: true,
  createdAt: true,
  services: {
    orderBy: { serviceOrder: "asc" },
    select: {
      branchServiceId: true,
      serviceNameSnapshot: true,
      servicePriceSnapshot: true,
      durationMinutesSnapshot: true,
      serviceOrder: true,
    },
  },
} satisfies Prisma.QueueEntrySelect;

type QueueEntrySubmission = Prisma.QueueEntryGetPayload<{
  select: typeof submissionSelect;
}>;

type QueueEntrySubmissionResult =
  | { status: "CREATED"; entry: QueueEntrySubmission }
  | { status: "REPLAYED"; entry: QueueEntrySubmission }
  | { status: "BRANCH_NOT_FOUND" }
  | { status: "QUEUE_NOT_CONFIGURED" }
  | { status: "NO_ACTIVE_SESSION" }
  | { status: "QUEUE_STOPPING_INCOMING" }
  | { status: "TASK_REQUIRES_ONE_SERVICE" }
  | { status: "BRANCH_SERVICE_NOT_FOUND" }
  | { status: "QUEUE_SERVICE_UNAVAILABLE" }
  | { status: "QUEUE_LANE_UNAVAILABLE" }
  | { status: "QUEUE_LANE_PAUSED" }
  | { status: "DUPLICATE_ACTIVE_ENTRY" }
  | { status: "IDEMPOTENCY_KEY_CONFLICT" };

const createRequestFingerprint = (
  branchId: string,
  branchServiceIds: string[],
): string =>
  createHash("sha256")
    .update(
      JSON.stringify({
        branchId: branchId.toLowerCase(),
        branchServiceIds: branchServiceIds.map((id) => id.toLowerCase()),
      }),
    )
    .digest("hex");

const isUniqueConstraintError = (
  error: unknown,
): error is { code: "P2002" } =>
  typeof error === "object" &&
  error !== null &&
  "code" in error &&
  error.code === "P2002";

const getExistingIdempotentSubmission = async (
  client: Pick<Prisma.TransactionClient, "queueEntry">,
  customerId: string,
  branchId: string,
  idempotencyKey: string,
  requestFingerprint: string,
): Promise<QueueEntrySubmissionResult | null> => {
  const existing = await client.queueEntry.findFirst({
    where: { customerId, branchId, idempotencyKey },
    select: {
      requestFingerprint: true,
      ...submissionSelect,
    },
  });
  if (!existing) return null;

  if (existing.requestFingerprint !== requestFingerprint) {
    return { status: "IDEMPOTENCY_KEY_CONFLICT" };
  }

  return { status: "REPLAYED", entry: existing };
};

const isCompleteConfiguration = (
  configuration: {
    operatingModel: "VISIT" | "TASK";
    timezone: string | null;
    closingTime: Date | null;
  },
  lanes: Array<{
    kind: "VISIT" | "TASK";
    branchServiceId: string | null;
    name: string | null;
    capacity: number | null;
    tokenPrefix: string | null;
  }>,
): boolean => {
  if (
    !configuration.timezone?.trim() ||
    !configuration.closingTime ||
    lanes.some(
      (lane) =>
        !lane.name?.trim() ||
        lane.capacity === null ||
        !lane.tokenPrefix?.trim(),
    )
  ) {
    return false;
  }

  return lanes.some(
    (lane) =>
      lane.kind === configuration.operatingModel &&
      (configuration.operatingModel === "VISIT"
        ? lane.branchServiceId === null
        : lane.branchServiceId !== null),
  );
};

const isServiceEligible = (
  service: { isActive: boolean; queueEnabled: boolean },
): boolean => service.isActive && service.queueEnabled;

const fetchAndValidateBranchServices = async (
  transaction: Prisma.TransactionClient,
  branchId: string,
  businessId: string,
  branchServiceIds: string[],
) => {
  const branchServices = await transaction.branchService.findMany({
    where: {
      branchId,
      id: { in: branchServiceIds },
      service: { is: { businessId } },
    },
    select: {
      id: true,
      isActive: true,
      queueEnabled: true,
      price: true,
      durationMinutes: true,
      service: { select: { name: true } },
    },
  });
  if (branchServices.length !== branchServiceIds.length) {
    return { status: "BRANCH_SERVICE_NOT_FOUND" as const };
  }
  if (branchServices.some((service) => !isServiceEligible(service))) {
    return { status: "QUEUE_SERVICE_UNAVAILABLE" as const };
  }

  const branchServiceById = new Map(
    branchServices.map((service) => [service.id.toLowerCase(), service]),
  );
  const orderedServices = branchServiceIds.map((id) =>
    branchServiceById.get(id.toLowerCase()),
  );
  if (orderedServices.some((service) => service === undefined)) {
    return { status: "BRANCH_SERVICE_NOT_FOUND" as const };
  }

  return {
    status: "OK" as const,
    orderedServices: orderedServices.filter(
      (service): service is NonNullable<typeof service> => service !== undefined,
    ),
  };
};

export const submitCustomerQueueEntry = async (
  customerId: string,
  branchId: string,
  input: SubmitQueueEntryBody,
): Promise<QueueEntrySubmissionResult> => {
  const requestFingerprint = createRequestFingerprint(
    branchId,
    input.branchServiceIds,
  );

  try {
    return await prisma.$transaction(async (transaction) => {
      const replay = await getExistingIdempotentSubmission(
        transaction,
        customerId,
        branchId,
        input.idempotencyKey,
        requestFingerprint,
      );
      if (replay) return replay;

      const branch = await transaction.branch.findUnique({
        where: { id: branchId },
        select: {
          id: true,
          businessId: true,
          isActive: true,
          business: { select: { status: true, verificationStatus: true } },
          queueConfiguration: {
            select: {
              operatingModel: true,
              timezone: true,
              closingTime: true,
            },
          },
        },
      });
      if (!branch || !branch.isActive || !isBusinessPubliclyVisible(branch.business)) {
        return { status: "BRANCH_NOT_FOUND" };
      }

      const configuration = branch.queueConfiguration;
      const lanes = await transaction.queueLane.findMany({
        where: { branchId, isActive: true },
        select: {
          id: true,
          kind: true,
          branchServiceId: true,
          name: true,
          capacity: true,
          tokenPrefix: true,
        },
      });
      if (
        !configuration ||
        !isCompleteConfiguration(configuration, lanes)
      ) {
        return { status: "QUEUE_NOT_CONFIGURED" };
      }

      if (
        configuration.operatingModel === "TASK" &&
        input.branchServiceIds.length !== 1
      ) {
        return { status: "TASK_REQUIRES_ONE_SERVICE" };
      }

      const sessionRef = await transaction.queueSession.findFirst({
        where: {
          branchId,
          status: { in: ["open", "stopping_incoming"] },
        },
        select: { id: true },
      });
      if (!sessionRef) return { status: "NO_ACTIVE_SESSION" };

      // Canonical lock order: session -> session lane -> lane -> branch services.
      const lockedSessions = await transaction.$queryRaw<
        Array<{ id: string; status: string }>
      >`
        SELECT "id", "status"::text AS status
        FROM "queue_sessions"
        WHERE "id" = ${sessionRef.id}::uuid
          AND "branch_id" = ${branchId}::uuid
        FOR SHARE
      `;
      const session = lockedSessions[0];
      if (!session || session.status === "closed") {
        return { status: "NO_ACTIVE_SESSION" };
      }
      if (session.status === "stopping_incoming") {
        return { status: "QUEUE_STOPPING_INCOMING" };
      }

      const precheck = await fetchAndValidateBranchServices(
        transaction,
        branchId,
        branch.businessId,
        input.branchServiceIds,
      );
      if (precheck.status !== "OK") return { status: precheck.status };

      const lane =
        configuration.operatingModel === "VISIT"
          ? lanes.find(
              (candidate) =>
                candidate.kind === "VISIT" &&
                candidate.branchServiceId === null,
            )
          : lanes.find(
              (candidate) =>
                candidate.kind === "TASK" &&
                candidate.branchServiceId?.toLowerCase() ===
                  input.branchServiceIds[0].toLowerCase(),
            );
      if (!lane) return { status: "QUEUE_LANE_UNAVAILABLE" };

      const lockedSessionLanes = await transaction.$queryRaw<
        Array<{ id: string; is_paused: boolean }>
      >`
        SELECT "id", "is_paused"
        FROM "queue_session_lanes"
        WHERE "session_id" = ${session.id}::uuid
          AND "lane_id" = ${lane.id}::uuid
          AND "branch_id" = ${branchId}::uuid
        FOR SHARE
      `;
      const sessionLane = lockedSessionLanes[0];
      if (!sessionLane) return { status: "QUEUE_LANE_UNAVAILABLE" };
      if (sessionLane.is_paused) return { status: "QUEUE_LANE_PAUSED" };

      const lockedLanes = await transaction.$queryRaw<
        Array<{ is_active: boolean }>
      >`
        SELECT "is_active"
        FROM "queue_lanes"
        WHERE "id" = ${lane.id}::uuid
          AND "branch_id" = ${branchId}::uuid
        FOR SHARE
      `;
      if (!lockedLanes[0]?.is_active) {
        return { status: "QUEUE_LANE_UNAVAILABLE" };
      }

      const normalizedServiceIds = [
        ...new Set(input.branchServiceIds.map((id) => id.toLowerCase())),
      ].sort();
      await transaction.$queryRaw<Array<{ id: string }>>`
        SELECT bs."id"
        FROM "branch_services" AS bs
        WHERE bs."branch_id" = ${branchId}::uuid
          AND bs."id" = ANY(${normalizedServiceIds}::uuid[])
        ORDER BY bs."id" ASC
        FOR SHARE OF bs
      `;

      const validatedServices = await fetchAndValidateBranchServices(
        transaction,
        branchId,
        branch.businessId,
        input.branchServiceIds,
      );
      if (validatedServices.status !== "OK") {
        return { status: validatedServices.status };
      }
      const { orderedServices } = validatedServices;

      const entry = await transaction.queueEntry.create({
        data: {
          branchId,
          queueLaneId: lane.id,
          sessionLaneId: sessionLane.id,
          customerId,
          entryType:
            configuration.operatingModel === "VISIT"
              ? "CUSTOMER_VISIT"
              : "CUSTOMER_TASK",
          status: "PENDING_APPROVAL",
          capacityReserved: false,
          idempotencyKey: input.idempotencyKey,
          requestFingerprint,
          services: {
            create: orderedServices.map((service, serviceOrder) => {
              if (!service) {
                throw new Error("Validated branch service was not available.");
              }
              return {
                branchService: {
                  connect: {
                    branchId_id: { branchId, id: service.id },
                  },
                },
                serviceNameSnapshot: service.service.name,
                servicePriceSnapshot: service.price,
                durationMinutesSnapshot: service.durationMinutes,
                serviceOrder,
              };
            }),
          },
        },
        select: submissionSelect,
      });

      return { status: "CREATED", entry };
    });
  } catch (error) {
    if (!isUniqueConstraintError(error)) throw error;

    const replay = await getExistingIdempotentSubmission(
      prisma,
      customerId,
      branchId,
      input.idempotencyKey,
      requestFingerprint,
    );
    if (replay) return replay;

    return { status: "DUPLICATE_ACTIVE_ENTRY" };
  }
};
