import "dotenv/config";
import { Pool, type PoolClient } from "pg";

type IdRow = { id: string };
type BranchRow = { id: string; business_id: string };
type BranchServiceRow = {
  id: string;
  branch_id: string;
  service_id: string;
  queue_enabled: boolean;
  is_active: boolean;
};
type ServiceRow = { id: string; business_id: string };
type SessionRow = {
  id: string;
  branch_service_id: string | null;
  session_date: Date | string;
  starts_at: Date | string;
  ends_at: Date | string;
  status: string;
};
type TokenRow = {
  id: string;
  queue_session_id: string;
  user_id: string;
  assigned_staff_id: string | null;
  appointment_id: string | null;
  token_number: number;
  status: string;
};
type TokenEventRow = { id: string; queue_token_id: string };
type AppointmentRow = { id: string; branch_id: string };
type AppointmentServiceRow = {
  appointment_id: string;
  branch_service_id: string;
};
type BranchStaffRow = { id: string; branch_id: string; status: string };
type StaffServiceRow = { branch_service_id: string; branch_staff_id: string };
type BranchQueueConfigurationRow = {
  branch_id: string;
  operating_model: string;
};

type Conflict = {
  category: string;
  recordIds: string[];
  reason: string;
  resolution: string;
};

type QueueTables = {
  branches: BranchRow[];
  branchServices: BranchServiceRow[];
  services: ServiceRow[];
  sessions: SessionRow[];
  tokens: TokenRow[];
  tokenEvents: TokenEventRow[];
  appointments: AppointmentRow[];
  appointmentServices: AppointmentServiceRow[];
  branchStaff: BranchStaffRow[];
  staffServices: StaffServiceRow[];
  branchConfigurations: BranchQueueConfigurationRow[];
};

const activeStatuses = new Set([
  "PENDING_APPROVAL",
  "WAITING",
  "CALLED",
  "READY_FOR_SERVICE",
  "IN_SERVICE",
]);
const sessionStatuses = new Set(["open", "stopping_incoming", "closed"]);
const terminalStatuses = new Set([
  "COMPLETED",
  "CANCELLED",
  "DECLINED",
  "NO_SHOW",
  "NOSHOW",
]);

const conflict = (
  category: string,
  recordIds: string[],
  reason: string,
  resolution: string,
): Conflict => ({ category, recordIds, reason, resolution });

const normalizeStatus = (status: string): string => status.trim().toUpperCase();

const instant = (value: Date | string): number =>
  value instanceof Date ? value.getTime() : new Date(value).getTime();

const loadRows = async <T>(
  client: PoolClient,
  query: string,
): Promise<T[]> => {
  const result = await client.query(query);
  return (result as { rows: T[] }).rows;
};

const inspectDatabase = async (
  client: PoolClient,
  hasBranchConfiguration: boolean,
): Promise<QueueTables> => {
  const branches = await loadRows<BranchRow>(
    client,
    `SELECT id, business_id FROM branches`,
  );
  const branchServices = await loadRows<BranchServiceRow>(
    client,
    `SELECT id, branch_id, service_id, queue_enabled, is_active FROM branch_services`,
  );
  const services = await loadRows<ServiceRow>(
    client,
    `SELECT id, business_id FROM services`,
  );
  const sessions = await loadRows<SessionRow>(
    client,
    `SELECT id, branch_service_id, session_date, starts_at, ends_at, status FROM queue_sessions`,
  );
  const tokens = await loadRows<TokenRow>(
    client,
    `SELECT id, queue_session_id, user_id, assigned_staff_id, appointment_id, token_number, status
     FROM queue_tokens`,
  );
  const tokenEvents = await loadRows<TokenEventRow>(
    client,
    `SELECT id, queue_token_id FROM queue_token_events`,
  );
  const appointments = await loadRows<AppointmentRow>(
    client,
    `SELECT id, branch_id FROM appointments`,
  );
  const appointmentServices = await loadRows<AppointmentServiceRow>(
    client,
    `SELECT appointment_id, branch_service_id FROM appointment_services`,
  );
  const branchStaff = await loadRows<BranchStaffRow>(
    client,
    `SELECT id, branch_id, status FROM branch_staff`,
  );
  const staffServices = await loadRows<StaffServiceRow>(
    client,
    `SELECT branch_service_id, branch_staff_id FROM staff_services`,
  );
  const branchConfigurations = hasBranchConfiguration
    ? await loadRows<BranchQueueConfigurationRow>(
        client,
        `SELECT branch_id, operating_model FROM queue_branch_configurations`,
      )
    : [];

  return {
    branches,
    branchServices,
    services,
    sessions,
    tokens,
    tokenEvents,
    appointments,
    appointmentServices,
    branchStaff,
    staffServices,
    branchConfigurations,
  };
};

const validateLegacyData = (tables: QueueTables) => {
  const conflicts: Conflict[] = [];
  const branchById = new Map(tables.branches.map((row) => [row.id, row]));
  const serviceById = new Map(tables.services.map((row) => [row.id, row]));
  const sessionById = new Map(tables.sessions.map((row) => [row.id, row]));
  const appointmentById = new Map(
    tables.appointments.map((row) => [row.id, row]),
  );
  const branchStaffById = new Map(
    tables.branchStaff.map((row) => [row.id, row]),
  );
  const operatingModelByBranch = new Map(
    tables.branchConfigurations.map((row) => [
      row.branch_id,
      normalizeStatus(row.operating_model),
    ]),
  );

  const servicesByAppointment = new Map<string, AppointmentServiceRow[]>();
  for (const appointmentService of tables.appointmentServices) {
    const current =
      servicesByAppointment.get(appointmentService.appointment_id) ?? [];
    current.push(appointmentService);
    servicesByAppointment.set(appointmentService.appointment_id, current);
  }

  const staffServiceKeys = new Set(
    tables.staffServices.map(
      (row) => `${row.branch_staff_id}:${row.branch_service_id}`,
    ),
  );
  let validStaffServiceMappings = 0;
  let invalidStaffServiceMappings = 0;

  const branchServicesById = new Map<string, BranchServiceRow>();
  for (const branchService of tables.branchServices) {
    branchServicesById.set(branchService.id, branchService);
    const branch = branchById.get(branchService.branch_id);
    const service = serviceById.get(branchService.service_id);
    if (!branch || !service) {
      conflicts.push(
        conflict(
          "service_relationship",
          [branchService.id],
          "BranchService references a missing branch or service.",
          "Repair the missing relationship before migration.",
        ),
      );
    } else if (branch.business_id !== service.business_id) {
      conflicts.push(
        conflict(
          "service_relationship",
          [branchService.id, branch.id, service.id],
          "The branch and service belong to different businesses; this is not prevented by the current foreign keys.",
          "Correct the service offering or explicitly exclude it from queue-lane migration.",
        ),
      );
    }
  }

  for (const staffService of tables.staffServices) {
    const staff = branchStaffById.get(staffService.branch_staff_id);
    const branchService = branchServicesById.get(
      staffService.branch_service_id,
    );
    if (!staff || !branchService || staff.branch_id !== branchService.branch_id) {
      invalidStaffServiceMappings += 1;
      conflicts.push(
        conflict(
          "staff_service_relationship",
          [staffService.branch_staff_id, staffService.branch_service_id],
          "StaffService does not connect an employee and service offered by the same branch, or one side is missing.",
          "Resolve the cross-branch/missing mapping before using it for queue eligibility.",
        ),
      );
    } else {
      validStaffServiceMappings += 1;
    }
  }

  const validSessions: SessionRow[] = [];
  const sessionsByBranch = new Map<string, SessionRow[]>();
  const sessionStatusCounts: Record<string, number> = {};
  for (const session of tables.sessions) {
    const normalizedSessionStatus = session.status.trim().toLowerCase();
    sessionStatusCounts[normalizedSessionStatus] =
      (sessionStatusCounts[normalizedSessionStatus] ?? 0) + 1;
    if (!sessionStatuses.has(normalizedSessionStatus)) {
      conflicts.push(
        conflict(
          "session_status_mapping",
          [session.id],
          `Legacy session status "${session.status}" cannot be cast to QueueSessionStatus.`,
          "Resolve the status explicitly before applying the enum conversion; do not silently coerce unknown statuses.",
        ),
      );
    }

    const branchService = session.branch_service_id
      ? branchServicesById.get(session.branch_service_id)
      : undefined;
    if (!branchService) {
      conflicts.push(
        conflict(
          "session_mapping",
          [session.id],
          "The legacy session has no resolvable BranchService and therefore no branch/lane mapping.",
          "Resolve the session's branch-service lane manually; do not infer it from token data.",
        ),
      );
      continue;
    }

    const start = instant(session.starts_at);
    const end = instant(session.ends_at);
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) {
      conflicts.push(
        conflict(
          "session_interval",
          [session.id],
          "The session interval is invalid or has no positive duration.",
          "Correct the source interval or define an explicit historical repair.",
        ),
      );
      continue;
    }

    validSessions.push(session);
    const branchSessions = sessionsByBranch.get(branchService.branch_id) ?? [];
    branchSessions.push(session);
    sessionsByBranch.set(branchService.branch_id, branchSessions);
  }

  const sessionBranchService = new Map<string, BranchServiceRow>();
  for (const session of validSessions) {
    const branchService = branchServicesById.get(session.branch_service_id!);
    if (branchService) sessionBranchService.set(session.id, branchService);
  }

  const sequentialPairs: Array<{ earlier: string; later: string }> = [];
  const overlapGroups: Array<{
    branchId: string;
    sessionIds: string[];
    classification: "exact-window-candidate" | "ambiguous";
    reasons: string[];
  }> = [];

  for (const [branchId, branchSessions] of sessionsByBranch) {
    const sorted = [...branchSessions].sort(
      (left, right) =>
        instant(left.starts_at) - instant(right.starts_at) ||
        left.id.localeCompare(right.id),
    );

    for (let index = 0; index < sorted.length - 1; index += 1) {
      const current = sorted[index];
      const next = sorted[index + 1];
      if (instant(current.ends_at) <= instant(next.starts_at)) {
        sequentialPairs.push({ earlier: current.id, later: next.id });
      }
    }

    const adjacency = new Map<string, Set<string>>(
      sorted.map((session) => [session.id, new Set<string>()]),
    );
    for (let leftIndex = 0; leftIndex < sorted.length; leftIndex += 1) {
      for (let rightIndex = leftIndex + 1; rightIndex < sorted.length; rightIndex += 1) {
        const left = sorted[leftIndex];
        const right = sorted[rightIndex];
        if (
          instant(left.starts_at) < instant(right.ends_at) &&
          instant(right.starts_at) < instant(left.ends_at)
        ) {
          adjacency.get(left.id)!.add(right.id);
          adjacency.get(right.id)!.add(left.id);
        }
      }
    }

    const visited = new Set<string>();
    for (const session of sorted) {
      if (visited.has(session.id) || adjacency.get(session.id)!.size === 0) {
        continue;
      }

      const stack = [session.id];
      const component: string[] = [];
      visited.add(session.id);
      while (stack.length > 0) {
        const id = stack.pop()!;
        component.push(id);
        for (const neighbor of adjacency.get(id)!) {
          if (!visited.has(neighbor)) {
            visited.add(neighbor);
            stack.push(neighbor);
          }
        }
      }

      const componentSessions = component.map(
        (id) => sessionById.get(id)!,
      );
      const first = componentSessions[0];
      const identicalWindows = componentSessions.every(
        (candidate) =>
          instant(candidate.starts_at) === instant(first.starts_at) &&
          instant(candidate.ends_at) === instant(first.ends_at),
      );
      const commonStart = Math.max(
        ...componentSessions.map((candidate) => instant(candidate.starts_at)),
      );
      const commonEnd = Math.min(
        ...componentSessions.map((candidate) => instant(candidate.ends_at)),
      );
      const sameServiceIds = componentSessions
        .map((candidate) => candidate.branch_service_id)
        .filter((id): id is string => id !== null);
      const duplicateLane = sameServiceIds.some(
        (id, index) => sameServiceIds.indexOf(id) !== index,
      );
      const reasons: string[] = [];

      if (!identicalWindows) {
        reasons.push(
          "Overlapping source sessions have different intervals, but the target session has one branch-wide interval and QueueSessionLane has no per-lane operating window.",
        );
      }
      if (commonStart >= commonEnd) {
        reasons.push(
          "The overlap component is transitive rather than sharing one common operating interval.",
        );
      }
      if (duplicateLane) {
        reasons.push(
          "More than one overlapping legacy session maps to the same BranchService lane.",
        );
      }

      const classification =
        reasons.length === 0 ? "exact-window-candidate" : "ambiguous";
      overlapGroups.push({
        branchId,
        sessionIds: component.sort(),
        classification,
        reasons,
      });

      if (classification === "ambiguous") {
        conflicts.push(
          conflict(
            "ambiguous_session_group",
            component.sort(),
            reasons.join(" "),
            "Approve an explicit mapping/window policy or keep these legacy sessions separate; do not auto-consolidate.",
          ),
        );
      }
    }
  }

  const tokensBySession = new Map<string, TokenRow[]>();
  const tokenMappingIssues = new Set<string>();
  const tokenNumbersBySession = new Map<string, Map<number, string[]>>();
  const activeTokens: Array<{
    token: TokenRow;
    session: SessionRow;
    branchService: BranchServiceRow;
  }> = [];
  const staffEligibilityCounts = {
    assignedTokens: 0,
    eligibleForLegacyService: 0,
    ineligibleOrUnresolvable: 0,
  };
  const statusCounts: Record<string, number> = {};

  for (const token of tables.tokens) {
    const normalizedStatus = normalizeStatus(token.status);
    statusCounts[normalizedStatus] = (statusCounts[normalizedStatus] ?? 0) + 1;
    const session = sessionById.get(token.queue_session_id);
    const branchService = session
      ? session.branch_service_id
        ? branchServicesById.get(session.branch_service_id)
        : undefined
      : undefined;

    if (!session || !branchService) {
      tokenMappingIssues.add(token.id);
      conflicts.push(
        conflict(
          "token_mapping",
          [token.id, token.queue_session_id],
          "The token cannot be mapped through QueueSession to a BranchService lane.",
          "Resolve the session/lane mapping before migrating this token; preserve its original ID, number and events.",
        ),
      );
      continue;
    }

    const sessionTokens = tokensBySession.get(session.id) ?? [];
    sessionTokens.push(token);
    tokensBySession.set(session.id, sessionTokens);

    const numbers = tokenNumbersBySession.get(session.id) ?? new Map();
    const ids = numbers.get(token.token_number) ?? [];
    ids.push(token.id);
    numbers.set(token.token_number, ids);
    tokenNumbersBySession.set(session.id, numbers);

    if (activeStatuses.has(normalizedStatus)) {
      activeTokens.push({ token, session, branchService });
    } else if (!terminalStatuses.has(normalizedStatus)) {
      conflicts.push(
        conflict(
          "unknown_token_status",
          [token.id],
          `Token status "${token.status}" has no defined legacy active/terminal mapping.`,
          "Define an explicit state mapping before migration; do not silently treat it as active or terminal.",
        ),
      );
    }

    if (token.assigned_staff_id) {
      staffEligibilityCounts.assignedTokens += 1;
      const staff = branchStaffById.get(token.assigned_staff_id);
      if (!staff) {
        staffEligibilityCounts.ineligibleOrUnresolvable += 1;
        conflicts.push(
          conflict(
            "staff_assignment",
            [token.id, token.assigned_staff_id],
            "The assigned staff record is missing.",
            "Resolve the employee reference before migrating the assignment.",
          ),
        );
      } else if (staff.branch_id !== branchService.branch_id) {
        staffEligibilityCounts.ineligibleOrUnresolvable += 1;
        conflicts.push(
          conflict(
            "staff_assignment",
            [token.id, staff.id, branchService.id],
            "The assigned employee belongs to a different branch.",
            "Reassign through an explicit authorized decision or clear the invalid legacy assignment without changing event history.",
          ),
        );
      } else if (
        !staffServiceKeys.has(`${staff.id}:${branchService.id}`)
      ) {
        staffEligibilityCounts.ineligibleOrUnresolvable += 1;
        conflicts.push(
          conflict(
            "staff_service_eligibility",
            [token.id, staff.id, branchService.id],
            "The assigned employee has no StaffService mapping for the token's service.",
            "Verify eligibility and record an explicit migration resolution; the legacy token does not establish visit-wide multi-service eligibility.",
          ),
        );
      } else {
        staffEligibilityCounts.eligibleForLegacyService += 1;
      }
    }
  }

  let existingTokenNumberConflicts = 0;
  for (const [sessionId, numbers] of tokenNumbersBySession) {
    for (const [number, tokenIds] of numbers) {
      if (tokenIds.length > 1) {
        existingTokenNumberConflicts += 1;
        conflicts.push(
          conflict(
            "token_number_conflict",
            [sessionId, ...tokenIds],
            `Legacy session has ${tokenIds.length} tokens numbered ${number}.`,
            "Resolve duplicate numbers before applying a uniqueness constraint; preserve the decision in the migration report.",
          ),
        );
      }
    }
  }

  let overlappingLaneNumberConflicts = 0;
  for (const group of overlapGroups) {
    const sessionsByLane = new Map<string, string[]>();
    for (const sessionId of group.sessionIds) {
      const branchService = sessionBranchService.get(sessionId);
      if (!branchService) continue;
      const sessionIds = sessionsByLane.get(branchService.id) ?? [];
      sessionIds.push(sessionId);
      sessionsByLane.set(branchService.id, sessionIds);
    }

    for (const [branchServiceId, sessionIds] of sessionsByLane) {
      if (sessionIds.length < 2) continue;
      const tokenIdsByNumber = new Map<number, string[]>();
      for (const sessionId of sessionIds) {
        for (const token of tokensBySession.get(sessionId) ?? []) {
          const tokenIds = tokenIdsByNumber.get(token.token_number) ?? [];
          tokenIds.push(token.id);
          tokenIdsByNumber.set(token.token_number, tokenIds);
        }
      }

      for (const [number, tokenIds] of tokenIdsByNumber) {
        if (tokenIds.length < 2) continue;
        overlappingLaneNumberConflicts += 1;
        conflicts.push(
          conflict(
            "overlapping_lane_token_number",
            [branchServiceId, ...sessionIds, ...tokenIds],
            `Overlapping legacy sessions map to the same lane and reuse token number ${number}.`,
            "Keep the sessions separate or define a token-number remapping policy before combining the lane history.",
          ),
        );
      }
    }
  }

  const visitKeys = new Map<string, string[]>();
  const taskKeys = new Map<string, string[]>();
  for (const { token, branchService } of activeTokens) {
    if (token.appointment_id) continue;

    const visitKey = `${token.user_id}:${branchService.branch_id}`;
    const visitIds = visitKeys.get(visitKey) ?? [];
    visitIds.push(token.id);
    visitKeys.set(visitKey, visitIds);

    const taskKey = `${token.user_id}:${branchService.branch_id}:${branchService.id}`;
    const taskIds = taskKeys.get(taskKey) ?? [];
    taskIds.push(token.id);
    taskKeys.set(taskKey, taskIds);
  }

  let visitConflicts = 0;
  for (const [key, tokenIds] of visitKeys) {
    if (tokenIds.length > 1) {
      const branchId = key.split(":")[1];
      if (operatingModelByBranch.get(branchId) === "TASK") continue;
      visitConflicts += 1;
      conflicts.push(
        conflict(
          "active_visit_uniqueness",
          tokenIds,
          `Potential visit-mode conflict for customer/branch key ${key}; legacy tokens are separate service-scoped records and cannot be safely merged automatically.`,
          "Choose the branch operating model and explicitly decide whether these records remain distinct, are resolved as duplicates, or map through an approved visit-entry process.",
        ),
      );
    }
  }

  let taskConflicts = 0;
  for (const [key, tokenIds] of taskKeys) {
    if (tokenIds.length > 1) {
      const branchId = key.split(":")[1];
      if (operatingModelByBranch.get(branchId) === "VISIT") continue;
      taskConflicts += 1;
      conflicts.push(
        conflict(
          "active_task_uniqueness",
          tokenIds,
          `Potential task-mode conflict for customer/branch-service key ${key}.`,
          "Resolve the duplicate active service entries before enabling the task-mode partial index.",
        ),
      );
    }
  }

  const appointmentMappingCounts: Record<string, number> = {
    uniquely_mappable: 0,
    missing_appointment: 0,
    no_appointment_services: 0,
    multiple_appointment_services: 0,
    branch_mismatch: 0,
  };
  const appointmentTokensByService = new Map<string, string[]>();
  for (const token of tables.tokens) {
    if (!token.appointment_id) continue;

    const appointment = appointmentById.get(token.appointment_id);
    const session = sessionById.get(token.queue_session_id);
    const branchService = session?.branch_service_id
      ? branchServicesById.get(session.branch_service_id)
      : undefined;

    if (!appointment) {
      appointmentMappingCounts.missing_appointment += 1;
      conflicts.push(
        conflict(
          "appointment_mapping",
          [token.id, token.appointment_id],
          "QueueToken references an appointment that cannot be found.",
          "Repair the appointment mapping or explicitly retain the token as unmapped legacy history.",
        ),
      );
      continue;
    }

    if (!branchService || appointment.branch_id !== branchService.branch_id) {
      appointmentMappingCounts.branch_mismatch += 1;
      conflicts.push(
        conflict(
          "appointment_branch_mapping",
          [token.id, appointment.id, ...(branchService ? [branchService.id] : [])],
          "The appointment branch does not match the token session's service branch.",
          "Resolve the branch mismatch before creating an appointment-service entry.",
        ),
      );
      continue;
    }

    const appointmentServices =
      servicesByAppointment.get(appointment.id) ?? [];
    if (appointmentServices.length === 0) {
      appointmentMappingCounts.no_appointment_services += 1;
      conflicts.push(
        conflict(
          "appointment_service_mapping",
          [token.id, appointment.id],
          "The appointment has no AppointmentService rows, so no appointment-service entry can be identified.",
          "Resolve the appointment-service mapping; do not invent one.",
        ),
      );
    } else if (appointmentServices.length > 1) {
      appointmentMappingCounts.multiple_appointment_services += 1;
      conflicts.push(
        conflict(
          "appointment_service_mapping",
          [token.id, appointment.id],
          `The legacy token points to an appointment with ${appointmentServices.length} services but does not identify which service was checked in.`,
          "Manually identify the checked-in service or retain this record as unmapped legacy history.",
        ),
      );
    } else {
      const appointmentService = appointmentServices[0];
      const appointmentBranchService = branchServicesById.get(
        appointmentService.branch_service_id,
      );
      if (
        !appointmentBranchService ||
        appointmentBranchService.branch_id !== appointment.branch_id
      ) {
        appointmentMappingCounts.branch_mismatch += 1;
        conflicts.push(
          conflict(
            "appointment_service_branch_mapping",
            [token.id, appointment.id, appointmentService.branch_service_id],
            "The appointment service does not resolve to a BranchService at the appointment's branch.",
            "Correct the source relationship or explicitly retain the token as unmapped.",
          ),
        );
        continue;
      }
      appointmentMappingCounts.uniquely_mappable += 1;
      const appointmentServiceKey =
        `${appointmentService.appointment_id}:${appointmentService.branch_service_id}`;
      const mappedTokens = appointmentTokensByService.get(appointmentServiceKey) ?? [];
      mappedTokens.push(token.id);
      appointmentTokensByService.set(
        appointmentServiceKey,
        mappedTokens,
      );
    }
  }

  for (const [branchServiceId, tokenIds] of appointmentTokensByService) {
    if (tokenIds.length > 1) {
      conflicts.push(
        conflict(
          "duplicate_appointment_service_checkin",
          tokenIds,
          `Multiple legacy tokens appear to map to appointment service ${branchServiceId}.`,
          "Choose the authoritative check-in record and preserve the others as legacy history before applying appointment-service uniqueness.",
        ),
      );
    }
  }

  const unconfiguredBranchIds = tables.branches
    .map((branch) => branch.id)
    .filter((branchId) => !operatingModelByBranch.has(branchId));
  if (unconfiguredBranchIds.length > 0) {
    conflicts.push(
      conflict(
        "branch_operating_model",
        unconfiguredBranchIds,
        `${unconfiguredBranchIds.length} branches have no configured VISIT/TASK operating model.`,
        "Assign and review an explicit queue operating model for every branch before creating customer entry mappings or activating mode-specific uniqueness constraints.",
      ),
    );
  }

  if (activeTokens.length > 0) {
    conflicts.push(
      conflict(
        "capacity_migration",
        activeTokens.map(({ token }) => token.id),
        `${activeTokens.length} active legacy tokens have no historical capacity reservation state.`,
        "Choose whether to establish a new V1 reservation baseline for each eligible active entry or migrate them as unreserved; do not represent either choice as historical fact.",
      ),
    );
  }

  const eventTokenIds = new Set(tables.tokens.map((token) => token.id));
  const orphanEventRows = tables.tokenEvents.filter(
    (event) => !eventTokenIds.has(event.queue_token_id),
  );
  for (const event of orphanEventRows) {
    conflicts.push(
      conflict(
        "token_event_mapping",
        [event.id, event.queue_token_id],
        "QueueTokenEvent has no corresponding QueueToken.",
        "Preserve the event and resolve its parent mapping before migration.",
      ),
    );
  }

  const activeLegacyOpenSessions = new Map<string, string[]>();
  for (const session of validSessions) {
    if (!["OPEN", "STOPPING_INCOMING"].includes(normalizeStatus(session.status))) {
      continue;
    }
    const branchService = sessionBranchService.get(session.id);
    if (!branchService) continue;
    const current =
      activeLegacyOpenSessions.get(branchService.branch_id) ?? [];
    current.push(session.id);
    activeLegacyOpenSessions.set(branchService.branch_id, current);
  }

  for (const [branchId, sessionIds] of activeLegacyOpenSessions) {
    if (sessionIds.length > 1) {
      conflicts.push(
        conflict(
          "active_session_uniqueness",
          sessionIds,
          `Branch ${branchId} has ${sessionIds.length} legacy sessions marked open/stopping incoming.`,
          "Map overlapping service sessions into one branch session or explicitly resolve sequential sessions' legacy status before activating one-active-session enforcement.",
        ),
      );
    }
  }

  const overlappingCandidateCount = overlapGroups.filter(
    (group) => group.classification === "exact-window-candidate",
  ).length;
  const ambiguousGroupCount = overlapGroups.filter(
    (group) => group.classification === "ambiguous",
  ).length;
  const sequentialSessionIds = new Set(
    sequentialPairs.flatMap((pair) => [pair.earlier, pair.later]),
  );

  return {
    conflicts,
    sessionAnalysis: {
      validBranchServiceMappings: validSessions.length,
      sessionStatusCounts,
      sequentialSessionsRetainedSeparately: sequentialSessionIds.size,
      sequentialPairs,
      overlappingGroups: overlapGroups,
      exactWindowCandidateGroups: overlappingCandidateCount,
      ambiguousGroupCount,
    },
    tokenAnalysis: {
      validSessionLaneCandidates: tables.tokens.length - tokenMappingIssues.size,
      unmappableTokenCount: tokenMappingIssues.size,
      tokenStatusCounts: statusCounts,
      existingTokenNumberConflictGroups: existingTokenNumberConflicts,
      overlappingLaneTokenNumberConflictGroups:
        overlappingLaneNumberConflicts,
      activeCustomerRequestTokens: activeTokens.filter(
        ({ token }) => !token.appointment_id,
      ).length,
      activeAppointmentTokens: activeTokens.filter(
        ({ token }) => Boolean(token.appointment_id),
      ).length,
      potentialVisitUniquenessConflicts: visitConflicts,
      potentialTaskUniquenessConflicts: taskConflicts,
    },
    appointmentMappingCounts,
    staffEligibilityAnalysis: {
      ...staffEligibilityCounts,
      multiServiceVisitCoverageDerivable: false,
      note:
        "Legacy QueueToken identifies one QueueSession/BranchService only. It cannot prove the complete ordered service set of a future multi-service visit; validated assignments cover only the single legacy service.",
    },
    operatingModelCoverage: {
      totalBranches: tables.branches.length,
      configuredBranches: tables.branches.length - unconfiguredBranchIds.length,
      unconfiguredBranchIds,
    },
    staffServiceRelationshipAnalysis: {
      validMappings: validStaffServiceMappings,
      invalidMappings: invalidStaffServiceMappings,
    },
    eventAnalysis: {
      mappedEvents: tables.tokenEvents.length - orphanEventRows.length,
      orphanEvents: orphanEventRows.length,
    },
    capacityAnalysis: {
      activeLegacyTokensWithoutHistoricalReservationState: activeTokens.length,
      historicalReservationStateAvailable: false,
      note:
        "The legacy schema has no capacity reservation fields or counters. Do not infer historical reservations. Any V1 baseline reservation must be an explicit migration policy.",
    },
    unresolvedActiveSessionBranches: activeLegacyOpenSessions.size,
  };
};

const main = async (): Promise<void> => {
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    console.error(
      JSON.stringify(
        {
          status: "DATABASE_UNAVAILABLE",
          reason: "DATABASE_URL is not configured.",
          recordsInspected: {},
          conflicts: [],
        },
        null,
        2,
      ),
    );
    process.exitCode = 2;
    return;
  }

  const pool = new Pool({ connectionString: databaseUrl });
  let client: PoolClient | undefined;

  try {
    client = await pool.connect();
    await client.query(
      "BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY",
    );

    const tableState = await client.query<{
      legacy_sessions: string | null;
      legacy_tokens: string | null;
      legacy_events: string | null;
      target_entries: string | null;
      target_lanes: string | null;
      target_session_lanes: string | null;
      branch_configuration: string | null;
    }>(`
      SELECT
        to_regclass('public.queue_sessions')::text AS legacy_sessions,
        to_regclass('public.queue_tokens')::text AS legacy_tokens,
        to_regclass('public.queue_token_events')::text AS legacy_events,
        to_regclass('public.queue_entries')::text AS target_entries,
        to_regclass('public.queue_lanes')::text AS target_lanes,
        to_regclass('public.queue_session_lanes')::text AS target_session_lanes,
        to_regclass('public.queue_branch_configurations')::text AS branch_configuration
    `);

    const tablesPresent = tableState.rows[0];
    if (
      !tablesPresent.legacy_sessions ||
      !tablesPresent.legacy_tokens ||
      !tablesPresent.legacy_events
    ) {
      throw new Error(
        "The expected legacy queue tables are not present in the public schema.",
      );
    }

    const tables = await inspectDatabase(
      client,
      Boolean(tablesPresent.branch_configuration),
    );
    const validation = validateLegacyData(tables);
    const recordsInspected = {
      branches: tables.branches.length,
      branchServices: tables.branchServices.length,
      services: tables.services.length,
      queueBranchConfigurations: tables.branchConfigurations.length,
      queueSessions: tables.sessions.length,
      queueTokens: tables.tokens.length,
      queueTokenEvents: tables.tokenEvents.length,
      appointments: tables.appointments.length,
      appointmentServices: tables.appointmentServices.length,
      branchStaff: tables.branchStaff.length,
      staffServices: tables.staffServices.length,
      queueEntries: tablesPresent.target_entries ? "present (not legacy input)" : 0,
      queueLanes: tablesPresent.target_lanes ? "present (not legacy input)" : 0,
      queueSessionLanes: tablesPresent.target_session_lanes
        ? "present (not legacy input)"
        : 0,
    };

    await client.query("COMMIT");

    const blocked = validation.conflicts.length > 0;
    const report = {
      status: blocked ? "BLOCKED" : "NO_DETECTED_CONFLICTS",
      database: "connected; read-only repeatable-read transaction",
      targetQueueSchema: {
        entriesTablePresent: Boolean(tablesPresent.target_entries),
        lanesTablePresent: Boolean(tablesPresent.target_lanes),
        sessionLanesTablePresent: Boolean(tablesPresent.target_session_lanes),
        branchConfigurationPresent: Boolean(tablesPresent.branch_configuration),
      },
      recordsInspected,
      validMappings: {
        legacySessionsToBranchServices:
          validation.sessionAnalysis.validBranchServiceMappings,
        tokensToLegacySessions:
          validation.tokenAnalysis.validSessionLaneCandidates,
        tokenEventsToTokens: validation.eventAnalysis.mappedEvents,
        appointmentServiceCandidates:
          validation.appointmentMappingCounts.uniquely_mappable,
      },
      sessionAnalysis: validation.sessionAnalysis,
      tokenAnalysis: validation.tokenAnalysis,
      appointmentMapping: validation.appointmentMappingCounts,
      staffEligibility: validation.staffEligibilityAnalysis,
      staffServiceRelationships:
        validation.staffServiceRelationshipAnalysis,
      operatingModelCoverage: validation.operatingModelCoverage,
      eventAnalysis: validation.eventAnalysis,
      capacityAnalysis: validation.capacityAnalysis,
      constraints: {
        canSafelyActivateOnExistingData: [
          "Constraints and indexes on queue_entries, queue_lanes, and queue_session_lanes: these tables are created empty by the additive migration.",
          "uq_queue_session_one_active_per_branch: legacy queue_sessions receive a NULL branch_id until explicitly mapped, so the partial index excludes them.",
          "uq_queue_token_lane_number and the composite queue_entry_id/session_lane_id unique key: both key columns are new nullable fields and remain NULL on legacy rows until explicitly mapped.",
          "branch_services(branch_id, id) unique key: id is already the branch_services primary key.",
        ],
        blockedByConflicts: [
          "Branch one-active-session index after legacy sessions receive branch_id mappings",
          "Visit/task active-entry partial indexes after token-to-entry mapping",
          "Appointment-service uniqueness after legacy appointment mapping",
          "Session-lane token-number uniqueness after legacy lane/session mapping",
        ],
        note:
          "The additive queue migration is pending. No new queue tables were read or altered; current legacy rows cannot be checked against target indexes until an explicit mapping policy is selected.",
      },
      readiness: {
        legacyQueueDataMappingSafe:
          tables.sessions.length === 0 &&
          tables.tokens.length === 0 &&
          tables.tokenEvents.length === 0,
        appointmentServiceIdBackfillRows: tables.appointmentServices.length,
        legacyDataMappingReady: validation.conflicts.every(
          (item) => item.category === "branch_operating_model",
        ),
        queueActivationReady:
          validation.conflicts.length === 0 &&
          validation.operatingModelCoverage.unconfiguredBranchIds.length === 0,
      },
      conflicts: validation.conflicts,
      migrationRecommendation: blocked
        ? `The additive migration has no legacy queue sessions, tokens, or events to map; its appointment-service ID backfill would affect ${tables.appointmentServices.length} existing rows. The dry run is not a clean rollout pass: assign the missing branch operating model before entry mapping or queue activation.`
        : "No conflicts were detected by this validator, but review branch operating-model assignments and migration mapping policy before rollout.",
    };

    console.log(JSON.stringify(report, null, 2));
    if (blocked) process.exitCode = 1;
  } catch (error) {
    if (client) {
      try {
        await client.query("ROLLBACK");
      } catch (rollbackError) {
        console.error(
          "Read-only validation rollback failed:",
          rollbackError instanceof Error
            ? rollbackError.message
            : String(rollbackError),
        );
      }
    }
    console.error(
      JSON.stringify(
        {
          status: "DATABASE_UNAVAILABLE_OR_VALIDATION_FAILED",
          reason: error instanceof Error ? error.message : String(error),
          recordsInspected: {},
          migrationRecommendation:
            "Dry run did not complete; do not apply the migration.",
        },
        null,
        2,
      ),
    );
    process.exitCode = 2;
  } finally {
    client?.release();
    await pool.end();
  }
};

await main();
