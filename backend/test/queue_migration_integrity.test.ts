import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { test } from "node:test";
import { Pool, type PoolClient } from "pg";

const migrationSql = await readFile(
  new URL(
    "../prisma/migrations/20261205210000_add_queue_entry_architecture/migration.sql",
    import.meta.url,
  ),
  "utf8",
);

const functionSql = (name: string): string => {
  const start = migrationSql.indexOf(`CREATE FUNCTION "${name}"`);
  assert.notEqual(start, -1, `missing function ${name}`);
  const end = migrationSql.indexOf("$$ LANGUAGE plpgsql;", start);
  assert.notEqual(end, -1, `unterminated function ${name}`);
  return migrationSql.slice(start, end);
};

test("snapshot inserts serialize with sealing and persistent config changes", () => {
  const insertTrigger = functionSql("validate_queue_session_lane_insert");
  const sessionTrigger = functionSql("validate_queue_session_configuration");
  const configTrigger = functionSql(
    "protect_queue_configuration_during_active_sessions",
  );

  assert.match(insertTrigger, /FROM "queue_sessions"[\s\S]*FOR UPDATE;/);
  assert.doesNotMatch(insertTrigger, /FOR KEY SHARE/);
  assert.match(insertTrigger, /pg_advisory_xact_lock/);
  assert.match(sessionTrigger, /pg_advisory_xact_lock/);
  assert.match(configTrigger, /pg_advisory_xact_lock/);
  assert.match(migrationSql, /queue_lanes_protect_active_session_configuration/);
  assert.match(
    migrationSql,
    /queue_branch_configurations_protect_active_sessions/,
  );
});

test("capacity context is transaction-local and restricted to owners/managers", () => {
  const capacityTrigger = functionSql("record_queue_lane_capacity_change");
  const contextSetter = functionSql("set_queue_capacity_actor_context");

  assert.match(contextSetter, /ON COMMIT DELETE ROWS/);
  assert.match(capacityTrigger, /pg_temp\.queue_capacity_actor_context/);
  assert.match(capacityTrigger, /"business_ownerships"/);
  assert.match(capacityTrigger, /"role" = 'BRANCH_MANAGER'/);
  assert.match(capacityTrigger, /"status" = 'active'/);
  assert.doesNotMatch(migrationSql, /current_setting\('flowguard\.queue_capacity/);
  assert.match(migrationSql, /chk_capacity_permission_role_only/);
});

test("queue session lane IDs are immutable", () => {
  const protectionTrigger = functionSql(
    "protect_active_queue_session_lane_snapshots",
  );
  assert.match(
    protectionTrigger,
    /NEW\."id" IS DISTINCT FROM OLD\."id"[\s\S]*queue session lane id cannot be changed/,
  );
});

const testDatabaseUrl = process.env.QUEUE_INTEGRITY_TEST_DATABASE_URL;
const testDatabaseName = testDatabaseUrl
  ? decodeURIComponent(new URL(testDatabaseUrl).pathname.slice(1))
  : "";

if (testDatabaseUrl && !/(^|[_-])test($|[_-])/i.test(testDatabaseName)) {
  throw new Error(
    "QUEUE_INTEGRITY_TEST_DATABASE_URL must point to a dedicated test database",
  );
}

const delay = (milliseconds: number) =>
  new Promise((resolve) => setTimeout(resolve, milliseconds));

const waitUntilPending = async (
  operation: Promise<unknown>,
  label: string,
): Promise<void> => {
  const state = await Promise.race([
    operation.then(
      () => "settled",
      () => "settled",
    ),
    delay(150).then(() => "pending"),
  ]);
  assert.equal(state, "pending", `${label} should wait for the session lock`);
};

const expectCheckViolation = async (operation: Promise<unknown>) => {
  await assert.rejects(operation, (error: unknown) => {
    assert.equal((error as { code?: string }).code, "23514");
    return true;
  });
};

type Fixture = {
  businessId: string;
  branchId: string;
  userIds: string[];
  memberIds: string[];
  branchServiceIds: string[];
  laneIds: string[];
  sessionId: string;
  ownerId: string;
  managerStaffId: string;
  operatorStaffId: string;
  sessionLaneIds: string[];
};

const createFixture = async (client: PoolClient): Promise<Fixture> => {
  const businessId = randomUUID();
  const branchId = randomUUID();
  const ownerId = randomUUID();
  const managerUserId = randomUUID();
  const operatorUserId = randomUUID();
  const managerMemberId = randomUUID();
  const operatorMemberId = randomUUID();
  const managerStaffId = randomUUID();
  const operatorStaffId = randomUUID();
  const serviceIds = [randomUUID(), randomUUID(), randomUUID()];
  const branchServiceIds = [randomUUID(), randomUUID(), randomUUID()];
  const laneIds = [randomUUID(), randomUUID(), randomUUID()];
  const sessionId = randomUUID();
  const sessionLaneIds = [randomUUID(), randomUUID()];

  await client.query(
    `INSERT INTO businesses (id, name, status, created_at)
     VALUES ($1, $2, 'active', CURRENT_TIMESTAMP)`,
    [businessId, `queue-integrity-${businessId}`],
  );
  await client.query(
    `INSERT INTO branches
       (id, business_id, name, address, latitude, longitude, is_active)
     VALUES ($1, $2, $3, 'Integrity Test', 0, 0, true)`,
    [branchId, businessId, `queue-integrity-${branchId}`],
  );
  await client.query(
    `INSERT INTO users (id, full_name, phone, created_at, updated_at)
     VALUES
       ($1, 'Integrity Owner', $4, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
       ($2, 'Integrity Manager', $5, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
       ($3, 'Integrity Operator', $6, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
    [
      ownerId,
      managerUserId,
      operatorUserId,
      `+test-${ownerId}`,
      `+test-${managerUserId}`,
      `+test-${operatorUserId}`,
    ],
  );
  await client.query(
    `INSERT INTO business_ownerships (business_id, user_id)
     VALUES ($1, $2)`,
    [businessId, ownerId],
  );
  await client.query(
    `INSERT INTO business_members (id, user_id, business_id, role)
     VALUES
       ($1, $2, $4, 'BRANCH_MANAGER'),
       ($3, $5, $4, 'QUEUE_OPERATOR')`,
    [managerMemberId, managerUserId, operatorMemberId, businessId, operatorUserId],
  );
  await client.query(
    `INSERT INTO branch_staff (id, branch_id, member_id, status)
     VALUES
       ($1, $3, $2, 'active'),
       ($4, $3, $5, 'active')`,
    [managerStaffId, managerMemberId, branchId, operatorStaffId, operatorMemberId],
  );
  await client.query(
    `INSERT INTO branch_staff_roles (id, branch_staff_id, role, granted_at)
     VALUES
       ($1, $2, 'BRANCH_MANAGER', CURRENT_TIMESTAMP),
       ($3, $4, 'QUEUE_OPERATOR', CURRENT_TIMESTAMP)`,
    [randomUUID(), managerStaffId, randomUUID(), operatorStaffId],
  );

  for (let index = 0; index < serviceIds.length; index += 1) {
    await client.query(
      `INSERT INTO services (id, business_id, name)
       VALUES ($1, $2, $3)`,
      [serviceIds[index], businessId, `Queue integrity service ${index}`],
    );
    await client.query(
      `INSERT INTO branch_services
         (id, branch_id, service_id, price, duration_minutes,
          queue_enabled, appointment_enabled, is_active)
       VALUES ($1, $2, $3, 10, 15, true, true, true)`,
      [branchServiceIds[index], branchId, serviceIds[index]],
    );
  }

  await client.query(
    `INSERT INTO queue_branch_configurations
       (id, branch_id, operating_model, timezone, closing_time,
        created_at, updated_at)
     VALUES ($1, $2, 'TASK', 'UTC', '23:59:00',
             CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
    [randomUUID(), branchId],
  );

  for (let index = 0; index < laneIds.length; index += 1) {
    await client.query(
      `INSERT INTO queue_lanes
         (id, branch_id, kind, branch_service_id, name, capacity,
          token_prefix, is_active, created_at, updated_at)
       VALUES ($1, $2, 'TASK', $3, $4, 12, $5, $6,
               CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
      [
        laneIds[index],
        branchId,
        branchServiceIds[index],
        `Integrity lane ${index}`,
        `T${index}`,
        index < 2,
      ],
    );
  }

  await client.query(
    `INSERT INTO queue_sessions
       (id, branch_id, session_date, starts_at, ends_at, status,
        last_token_number, current_token_number)
     VALUES ($1, $2, CURRENT_DATE, CURRENT_TIMESTAMP,
             CURRENT_TIMESTAMP + INTERVAL '8 hours', 'closed', 0, 0)`,
    [sessionId, branchId],
  );

  return {
    businessId,
    branchId,
    userIds: [ownerId, managerUserId, operatorUserId],
    memberIds: [managerMemberId, operatorMemberId],
    branchServiceIds,
    laneIds,
    sessionId,
    ownerId,
    managerStaffId,
    operatorStaffId,
    sessionLaneIds,
  };
};

const insertSessionLane = (
  client: PoolClient,
  fixture: Fixture,
  laneId: string,
  sessionLaneId: string,
) =>
  client.query(
    `INSERT INTO queue_session_lanes
       (id, session_id, lane_id, branch_id, capacity, token_prefix,
        updated_at)
     VALUES ($1, $2, $3, $4, 12, $5, CURRENT_TIMESTAMP)`,
    [sessionLaneId, fixture.sessionId, laneId, fixture.branchId,
      `T${fixture.laneIds.indexOf(laneId)}`],
  );

const integrationTest = testDatabaseUrl ? test : test.skip;

integrationTest(
  "PostgreSQL queue migration integrity",
  { skip: !testDatabaseUrl },
  async (t) => {
    const pool = new Pool({ connectionString: testDatabaseUrl, max: 4 });
    const setupClient = await pool.connect();
    let fixture: Fixture | undefined;
    let poolForReuse: Pool | undefined;

    try {
      const currentDb = await setupClient.query(
        `SELECT current_database() AS database_name,
                to_regclass('public.queue_session_lanes') AS session_lanes,
                to_regprocedure('public.set_queue_capacity_actor_context(public."QueueAuditActorType",uuid,uuid,text)') AS context_setter`,
      );
      assert.equal(currentDb.rows[0].database_name, testDatabaseName);
      assert.ok(currentDb.rows[0].session_lanes, "queue migration must already be applied");
      assert.ok(currentDb.rows[0].context_setter, "capacity context function must exist");

      await setupClient.query("BEGIN");
      fixture = await createFixture(setupClient);
      await setupClient.query("COMMIT");

      await t.test("serializes opening, lane changes, and snapshot insertion", async () => {
        const openingClient = await pool.connect();
        const laneMutationClient = await pool.connect();
        const snapshotClient = await pool.connect();
        try {
          await openingClient.query("BEGIN");
          await openingClient.query(
            `UPDATE queue_sessions SET status = 'open' WHERE id = $1`,
            [fixture!.sessionId],
          );
          await insertSessionLane(
            openingClient,
            fixture!,
            fixture!.laneIds[0],
            fixture!.sessionLaneIds[0],
          );
          await insertSessionLane(
            openingClient,
            fixture!,
            fixture!.laneIds[1],
            fixture!.sessionLaneIds[1],
          );
          await openingClient.query(
            "SET CONSTRAINTS queue_sessions_require_lane_snapshots IMMEDIATE",
          );
          const seal = await openingClient.query(
            `SELECT lane_snapshots_locked_at IS NOT NULL AS sealed
             FROM queue_sessions WHERE id = $1`,
            [fixture!.sessionId],
          );
          assert.equal(seal.rows[0].sealed, true);

          await laneMutationClient.query("BEGIN");
          const activateThirdLane = laneMutationClient.query(
            `UPDATE queue_lanes SET is_active = true WHERE id = $1`,
            [fixture!.laneIds[2]],
          );
          await waitUntilPending(activateThirdLane, "persistent lane mutation");

          await snapshotClient.query("BEGIN");
          const insertLateSnapshot = insertSessionLane(
            snapshotClient,
            fixture!,
            fixture!.laneIds[2],
            randomUUID(),
          );
          await waitUntilPending(insertLateSnapshot, "late lane snapshot insert");

          await openingClient.query("COMMIT");
          await expectCheckViolation(activateThirdLane);
          await laneMutationClient.query("ROLLBACK");
          await expectCheckViolation(insertLateSnapshot);
          await snapshotClient.query("ROLLBACK");

          const lateSnapshot = await setupClient.query(
            `SELECT COUNT(*)::int AS count
             FROM queue_session_lanes
             WHERE session_id = $1 AND lane_id = $2`,
            [fixture!.sessionId, fixture!.laneIds[2]],
          );
          assert.equal(lateSnapshot.rows[0].count, 0);
        } finally {
          await openingClient.query("ROLLBACK");
          await laneMutationClient.query("ROLLBACK");
          await snapshotClient.query("ROLLBACK");
          openingClient.release();
          laneMutationClient.release();
          snapshotClient.release();
        }
      });

      await t.test("rejects session-lane primary key changes", async () => {
        const result = await setupClient.query(
          `SELECT id FROM queue_session_lanes
           WHERE session_id = $1 AND lane_id = $2`,
          [fixture!.sessionId, fixture!.laneIds[0]],
        );
        await setupClient.query("BEGIN");
        await expectCheckViolation(
          setupClient.query(
            `UPDATE queue_session_lanes SET id = $1 WHERE id = $2`,
            [randomUUID(), result.rows[0].id],
          ),
        );
        await setupClient.query("ROLLBACK");
      });

      await t.test("requires a manager or owner and clears context on commit", async () => {
        const lane = await setupClient.query(
          `SELECT id, capacity FROM queue_session_lanes
           WHERE session_id = $1 AND lane_id = $2`,
          [fixture!.sessionId, fixture!.laneIds[0]],
        );
        const laneId = lane.rows[0].id as string;
        const initialCapacity = lane.rows[0].capacity as number;

        await expectCheckViolation(
          setupClient.query(
            `UPDATE queue_session_lanes SET capacity = $1 WHERE id = $2`,
            [initialCapacity + 1, laneId],
          ),
        );
        await setupClient.query("ROLLBACK");

        await setupClient.query("BEGIN");
        await setupClient.query(
          `SELECT set_queue_capacity_actor_context(
             'BRANCH_STAFF', NULL, $1, 'manager capacity test'
           )`,
          [fixture!.managerStaffId],
        );
        await setupClient.query(
          `UPDATE queue_session_lanes SET capacity = $1 WHERE id = $2`,
          [initialCapacity + 1, laneId],
        );
        await setupClient.query("COMMIT");

        await expectCheckViolation(
          setupClient.query("BEGIN").then(() =>
            setupClient.query(
              `SELECT set_queue_capacity_actor_context(
                 'BRANCH_STAFF', NULL, $1, 'operator capacity test'
               )`,
              [fixture!.operatorStaffId],
            ).then(() =>
              setupClient.query(
                `UPDATE queue_session_lanes SET capacity = $1 WHERE id = $2`,
                [initialCapacity + 2, laneId],
              ),
            ),
          ),
        );
        await setupClient.query("ROLLBACK");

        await setupClient.query("BEGIN");
        await setupClient.query(
          `SELECT set_queue_capacity_actor_context(
             'BUSINESS_OWNER', $1, NULL, 'owner capacity test'
           )`,
          [fixture!.ownerId],
        );
        await setupClient.query(
          `UPDATE queue_session_lanes SET capacity = $1 WHERE id = $2`,
          [initialCapacity + 2, laneId],
        );
        await setupClient.query("COMMIT");

        poolForReuse = new Pool({ connectionString: testDatabaseUrl, max: 1 });
        const firstConnection = await poolForReuse.connect();
        const backendPid = await firstConnection.query(
          "SELECT pg_backend_pid() AS pid",
        );
        await firstConnection.query("BEGIN");
        await firstConnection.query(
          `SELECT set_queue_capacity_actor_context(
             'BUSINESS_OWNER', $1, NULL, 'pooled connection test'
           )`,
          [fixture!.ownerId],
        );
        await firstConnection.query(
          `UPDATE queue_session_lanes SET capacity = $1 WHERE id = $2`,
          [initialCapacity + 3, laneId],
        );
        await firstConnection.query("COMMIT");
        firstConnection.release();

        const reusedConnection = await poolForReuse.connect();
        try {
          const reusedPid = await reusedConnection.query(
            "SELECT pg_backend_pid() AS pid",
          );
          assert.equal(reusedPid.rows[0].pid, backendPid.rows[0].pid);
          await reusedConnection.query("BEGIN");
          await expectCheckViolation(
            reusedConnection.query(
              `UPDATE queue_session_lanes SET capacity = $1 WHERE id = $2`,
              [initialCapacity + 4, laneId],
            ),
          );
          await reusedConnection.query("ROLLBACK");
        } finally {
          reusedConnection.release();
        }
      });

      await t.test("capacity history rolls back with its capacity update", async () => {
        const lane = await setupClient.query(
          `SELECT id, capacity FROM queue_session_lanes
           WHERE session_id = $1 AND lane_id = $2`,
          [fixture!.sessionId, fixture!.laneIds[0]],
        );
        const laneId = lane.rows[0].id as string;
        const originalCapacity = lane.rows[0].capacity as number;
        const countBefore = await setupClient.query(
          `SELECT COUNT(*)::int AS count
           FROM queue_lane_capacity_history WHERE session_lane_id = $1`,
          [laneId],
        );

        await setupClient.query("BEGIN");
        await setupClient.query(
          `SELECT set_queue_capacity_actor_context(
             'BUSINESS_OWNER', $1, NULL, 'rollback capacity test'
           )`,
          [fixture!.ownerId],
        );
        await setupClient.query(
          `UPDATE queue_session_lanes SET capacity = $1 WHERE id = $2`,
          [originalCapacity + 1, laneId],
        );
        await setupClient.query("ROLLBACK");

        const after = await setupClient.query(
          `SELECT qsl.capacity,
                  (SELECT COUNT(*)::int
                   FROM queue_lane_capacity_history h
                   WHERE h.session_lane_id = qsl.id) AS history_count
           FROM queue_session_lanes qsl WHERE qsl.id = $1`,
          [laneId],
        );
        assert.equal(after.rows[0].capacity, originalCapacity);
        assert.equal(after.rows[0].history_count, countBefore.rows[0].count);
      });
    } finally {
      if (fixture) {
        await setupClient.query("ROLLBACK");
        const cleanupClient = await pool.connect();
        try {
          await cleanupClient.query("BEGIN");
          await cleanupClient.query(
            `UPDATE queue_sessions SET status = 'closed'
             WHERE id = $1 AND status IN ('open', 'stopping_incoming')`,
            [fixture.sessionId],
          );
          await cleanupClient.query(
            `DELETE FROM queue_lane_capacity_history
             WHERE session_lane_id IN (
               SELECT id FROM queue_session_lanes WHERE session_id = $1
             )`,
            [fixture.sessionId],
          );
          await cleanupClient.query(
            `DELETE FROM queue_session_lanes WHERE session_id = $1`,
            [fixture.sessionId],
          );
          await cleanupClient.query(
            `DELETE FROM queue_sessions WHERE id = $1`,
            [fixture.sessionId],
          );
          await cleanupClient.query(
            `DELETE FROM queue_lanes WHERE branch_id = $1`,
            [fixture.branchId],
          );
          await cleanupClient.query(
            `DELETE FROM queue_branch_configurations WHERE branch_id = $1`,
            [fixture.branchId],
          );
          await cleanupClient.query(
            `DELETE FROM branch_staff_roles
             WHERE branch_staff_id = ANY($1::uuid[])`,
            [[fixture.managerStaffId, fixture.operatorStaffId]],
          );
          await cleanupClient.query(
            `DELETE FROM branch_staff WHERE id = ANY($1::uuid[])`,
            [[fixture.managerStaffId, fixture.operatorStaffId]],
          );
          await cleanupClient.query(
            `DELETE FROM business_ownerships WHERE business_id = $1`,
            [fixture.businessId],
          );
          await cleanupClient.query(
            `DELETE FROM business_members WHERE id = ANY($1::uuid[])`,
            [fixture.memberIds],
          );
          await cleanupClient.query(
            `DELETE FROM branch_services WHERE branch_id = $1`,
            [fixture.branchId],
          );
          await cleanupClient.query(
            `DELETE FROM services WHERE business_id = $1`,
            [fixture.businessId],
          );
          await cleanupClient.query(
            `DELETE FROM users WHERE id = ANY($1::uuid[])`,
            [fixture.userIds],
          );
          await cleanupClient.query(
            `DELETE FROM branches WHERE id = $1`,
            [fixture.branchId],
          );
          await cleanupClient.query(
            `DELETE FROM businesses WHERE id = $1`,
            [fixture.businessId],
          );
          await cleanupClient.query("COMMIT");
        } catch (error) {
          await cleanupClient.query("ROLLBACK");
          throw error;
        } finally {
          cleanupClient.release();
        }
      }
      await setupClient.query("ROLLBACK");
      setupClient.release();
      await poolForReuse?.end();
      await pool.end();
    }
  },
);
