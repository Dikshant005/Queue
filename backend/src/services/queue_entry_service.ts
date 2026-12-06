import { createHash } from "node:crypto";
import type { Prisma } from "../../generated/prisma/client.js";
import { prisma } from "../lib/prisma.js";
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
          business: { select: { status: true } },
          queueConfiguration: {
            select: {
              operatingModel: true,
              timezone: true,
              closingTime: true,
            },
          },
        },
      });
      if (!branch || !branch.isActive || branch.business.status !== "active") {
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

      const session = await transaction.queueSession.findFirst({
        where: {
          branchId,
          status: { in: ["open", "stopping_incoming"] },
        },
        select: { id: true, status: true },
      });
      if (!session) return { status: "NO_ACTIVE_SESSION" };
      if (session.status === "stopping_incoming") {
        return { status: "QUEUE_STOPPING_INCOMING" };
      }

      const branchServices = await transaction.branchService.findMany({
        where: {
          branchId,
          id: { in: input.branchServiceIds },
          service: { is: { businessId: branch.businessId } },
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
      if (branchServices.length !== input.branchServiceIds.length) {
        return { status: "BRANCH_SERVICE_NOT_FOUND" };
      }
      if (branchServices.some((service) => !isServiceEligible(service))) {
        return { status: "QUEUE_SERVICE_UNAVAILABLE" };
      }

      const branchServiceById = new Map(
        branchServices.map((service) => [service.id.toLowerCase(), service]),
      );
      const orderedServices = input.branchServiceIds.map((id) =>
        branchServiceById.get(id.toLowerCase()),
      );
      if (orderedServices.some((service) => service === undefined)) {
        return { status: "BRANCH_SERVICE_NOT_FOUND" };
      }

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

      const sessionLane = await transaction.queueSessionLane.findUnique({
        where: {
          sessionId_laneId: { sessionId: session.id, laneId: lane.id },
        },
        select: { id: true, isPaused: true },
      });
      if (!sessionLane) return { status: "QUEUE_LANE_UNAVAILABLE" };
      if (sessionLane.isPaused) return { status: "QUEUE_LANE_PAUSED" };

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
