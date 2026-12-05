# Queue architecture migration recovery

The shared migration `20261205210000_add_queue_entry_architecture` contains
unguarded DDL and data updates. Do not replay its SQL blindly after an
interrupted or failed deployment. The branch-specific VISIT configuration is
not a Prisma migration; it is a separate transactional rollout script.

## 1. Stop and inspect

Stop deployments and writes that could change queue-related tables. Take a
database snapshot before repair. From `backend`, inspect Prisma's schema
migration record:

```sql
SELECT migration_name, started_at, finished_at, rolled_back_at, logs
FROM "_prisma_migrations"
WHERE migration_name = '20261205210000_add_queue_entry_architecture'
ORDER BY started_at DESC;
```

Inspect the migration objects before deciding whether it is pending, complete,
or partially applied:

```sql
SELECT typname, enumlabel
FROM pg_type t
JOIN pg_namespace n ON n.oid = t.typnamespace
LEFT JOIN pg_enum e ON e.enumtypid = t.oid
WHERE n.nspname = 'public'
  AND typname IN (
    'QueueOperatingModel', 'QueueSessionStatus', 'QueueTokenOrigin',
    'QueueLaneKind', 'QueueEntryType', 'QueueEntryStatus'
  )
ORDER BY typname, enumsortorder;

SELECT table_name, column_name, data_type, udt_name, column_default
FROM information_schema.columns
WHERE table_schema = 'public'
  AND table_name IN (
    'queue_sessions', 'queue_tokens', 'business_ownerships',
    'queue_branch_configurations', 'queue_lanes', 'queue_session_lanes',
    'queue_entries', 'queue_entry_services', 'queue_entry_events',
    'queue_session_events', 'queue_lane_events',
    'queue_lane_capacity_history', 'branch_staff_roles',
    'branch_permission_overrides'
  )
ORDER BY table_name, ordinal_position;

SELECT tablename, indexname, indexdef
FROM pg_indexes
WHERE schemaname = 'public'
  AND (
    tablename LIKE 'queue_%'
    OR indexname LIKE 'uq_queue_%'
    OR indexname LIKE 'uq_visit_%'
    OR indexname LIKE 'uq_task_%'
  )
ORDER BY tablename, indexname;

SELECT c.relname AS table_name, con.conname, con.contype,
       pg_get_constraintdef(con.oid) AS definition
FROM pg_constraint con
JOIN pg_class c ON c.oid = con.conrelid
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND (
    c.relname LIKE 'queue_%'
    OR con.conname LIKE 'chk_queue_%'
    OR con.conname LIKE 'uq_queue_%'
  )
ORDER BY c.relname, con.conname;

SELECT c.relname AS table_name, t.tgname,
       pg_get_triggerdef(t.oid) AS definition
FROM pg_trigger t
JOIN pg_class c ON c.oid = t.tgrelid
JOIN pg_namespace n ON n.oid = c.relnamespace
WHERE n.nspname = 'public'
  AND NOT t.tgisinternal
  AND c.relname IN (
    'queue_tokens',
    'queue_sessions',
    'queue_session_lanes',
    'queue_lanes',
    'queue_branch_configurations'
  )
ORDER BY c.relname, t.tgname;

SELECT p.proname, pg_get_functiondef(p.oid) AS definition
FROM pg_proc p
JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public'
  AND p.proname IN (
    'validate_queue_session_configuration',
    'validate_queue_session_lane_snapshots',
    'validate_queue_session_lane_insert',
    'protect_queue_configuration_during_active_sessions',
    'protect_active_queue_session_lane_snapshots',
    'record_queue_lane_capacity_change',
    'set_queue_capacity_actor_context',
    'reject_queue_session_lanes_truncate'
  )
ORDER BY p.proname;
```

Also run `npx prisma migrate status` from `backend`. Compare every object and
definition to the unapplied `migration.sql`; table existence alone does not
prove that a migration completed.

## 2. Classify the schema migration

- **Fully applied:** the migration row has `finished_at` set and
  `rolled_back_at` unset, and the catalog contains the complete expected
  schema, indexes, checks, foreign keys, functions, and triggers.
- **Partially applied:** the migration is unfinished or has failure logs,
  catalog objects exist while the row is absent/unfinished, or the catalog
  differs from the migration even though the row says it finished.
- **Cleanly pending:** no completed or failed migration record exists and none
  of the migration's objects or alterations are present.

A completed history row with missing objects is schema drift, not a successful
migration. Do not mark it applied again.

## 3. Repair before resolving

For a partial application, keep writes stopped and have a database operator
compare the catalog and affected rows with every statement in the migration.
Repair forward or roll back only after confirming dependencies and taking a
snapshot. Preserve existing appointments, tokens, and token events; do not
delete or fabricate historical records to make the schema match. In
particular, inspect the `appointment_services.id` update and changed token
foreign keys before removing or recreating related objects.

Use Prisma migration resolution only after the database has been reconciled:

- If all schema migration effects have been manually completed and the complete
  schema and data checks match, use
  `npx prisma migrate resolve --applied 20261205210000_add_queue_entry_architecture`.
- If a failed schema migration has been fully rolled back and catalog
  inspection proves none of its effects remain, use
  `npx prisma migrate resolve --rolled-back 20261205210000_add_queue_entry_architecture`.
  Then deploy the still-pending migration once through Prisma.
- If it is cleanly pending with no failed record or partial objects, do not
  call `migrate resolve`; deploy it once through Prisma when authorized.

Never use `migrate reset` for recovery against a database containing data.
`migrate resolve` records migration state; it does not repair or validate the
database schema. Do not replay SQL or retry deployment until the catalog and
`_prisma_migrations` history agree on one complete state.

## 4. Approved existing-branch rollout

The product decision for the existing FLOWGUARD branch is explicitly `VISIT`.
Do not infer this value from services, queue history, or any other branch
data. Do not create task lanes for this branch.

The rollout is separate from Prisma migrations and must run only after the
queue schema migration has created `queue_branch_configurations`,
`queue_lanes`, their enum types, foreign keys, and uniqueness constraints.
`queue_branch_configurations.branch_id` is unique, so the script's
`ON CONFLICT ("branch_id")` upsert maintains one configuration per branch.
From `backend`, pass the explicitly reviewed `Branch.id`. Prisma connection
URLs may contain Prisma-only query parameters such as `schema=public`, which
libpq/psql does not accept as URL parameters. Populate psql's standard
connection environment from the URL without printing it:

```powershell
$pgConfig = (& node --input-type=module -e "import 'dotenv/config'; const u=new URL(process.env.DATABASE_URL); process.stdout.write(JSON.stringify({host:u.hostname,port:u.port||'5432',user:decodeURIComponent(u.username),password:decodeURIComponent(u.password),database:decodeURIComponent(u.pathname.slice(1))}));" | ConvertFrom-Json)
if ($LASTEXITCODE -ne 0 -or -not $pgConfig) { throw 'Could not load PostgreSQL connection settings' }
$env:PGHOST = $pgConfig.host
$env:PGPORT = $pgConfig.port
$env:PGUSER = $pgConfig.user
$env:PGPASSWORD = $pgConfig.password
$env:PGDATABASE = $pgConfig.database

$env:TARGET_BRANCH_ID = '<reviewed-Branch.id>'
psql -X --set=ON_ERROR_STOP=1 --set=target_branch_id="$env:TARGET_BRANCH_ID" `
  --file=prisma/rollouts/configure_existing_branch_visit_queue.psql
Remove-Item Env:PGHOST,Env:PGPORT,Env:PGUSER,Env:PGPASSWORD,Env:PGDATABASE,Env:TARGET_BRANCH_ID
```

The script uses psql's `:'target_branch_id'` SQL-literal quoting and casts the
value to UUID inside a transaction. It rejects a missing or invalid ID, and
asserts exactly one matching branch. Do not interpolate the ID into SQL text or
commit an environment-specific ID to the script.

The script sets the branch configuration to `VISIT`, preserving nullable
timezone and closing time. It activates the existing branch-wide VISIT lane or
creates exactly one if absent. It leaves lane name, capacity, and token prefix
NULL until explicitly configured. Any existing task lane, including an
inactive one, causes the transaction to fail. The script does not modify
branch, service, or appointment-service records and does not create sessions
or session lanes.

After the script commits, verify its postconditions:

```sql
SELECT b.id, c.operating_model, c.timezone, c.closing_time
FROM "branches" b
JOIN "queue_branch_configurations" c ON c.branch_id = b.id
WHERE b.id = '<reviewed-Branch.id>'::uuid;

SELECT COUNT(*) AS active_branch_wide_visit_lanes
FROM "queue_lanes"
WHERE branch_id = '<reviewed-Branch.id>'::uuid
  AND kind = 'VISIT'
  AND branch_service_id IS NULL
  AND is_active;

SELECT COUNT(*) AS task_lanes
FROM "queue_lanes"
WHERE branch_id = '<reviewed-Branch.id>'::uuid
  AND kind = 'TASK';
```

Require `operating_model = 'VISIT'`, exactly one active branch-wide VISIT lane,
and zero task lanes. Verify nullable settings were not populated with
invented values.

If the psql script errors before commit, its transaction is rolled back when
the connection closes. If the client loses its connection around commit, do
not assume either result: inspect the postconditions and task-lane count before
deciding whether another run is appropriate. The script is idempotent for a
valid VISIT configuration, but refuses conflicting task lanes. Do not blindly
replay it or edit `_prisma_migrations`; the script creates no migration-history
row. If the postconditions are incomplete or contradictory, stop and repair
only after catalog and row inspection.

The session validation trigger checks branch configuration and complete
active-lane settings on initial active insertion and transitions into an
active state. A deferred constraint trigger checks at transaction commit that
every active lane for the operating model has exactly one matching
`QueueSessionLane` snapshot, with capacity and token prefix copied from the
persistent lane and zeroed counters. It then seals the snapshot set by setting
`queue_sessions.lane_snapshots_locked_at`. The insert trigger permits snapshots
only while that seal is unset and validates the lane, initial values, and lane
count. It locks the parent session row `FOR UPDATE`, which conflicts with the
row update that seals snapshots. Session opening, snapshot insertion, and
persistent branch/lane configuration changes also serialize on a branch-scoped
transaction advisory lock. Persistent configuration changes are rejected
while a branch has an active session. While the session is active, snapshot
identity and token prefix cannot be changed, lane snapshots cannot be deleted,
and the seal cannot be cleared. A table-level trigger rejects `TRUNCATE`.
Create the session and every required snapshot in one transaction.
Keep the application database role separate from the migration/table-owner role
and do not grant it privileges that can disable triggers or change replication
role; those administrative bypasses are outside the trigger invariant.

Composite foreign keys additionally require a non-legacy token's queue session
to own its referenced session lane, and require a branch-bound service session
to use a service from that branch. The existing direct service foreign key
remains for legacy branchless sessions; legacy tokens retain NULL entry/lane
mapping fields.

Capacity is the exception to snapshot-value immutability: the session capacity
may change, but a database trigger writes its `QueueLaneCapacityHistory` row in
the same statement and transaction. Inside that same explicit transaction,
the application must call `set_queue_capacity_actor_context` with the
authenticated actor identity and reason before updating capacity. The function
stores context in a temporary table declared `ON COMMIT DELETE ROWS`; context
is therefore cleared at commit or rollback and cannot leak through a reused
pooled connection. The trigger verifies that a user owns the branch business
or that the staff member is active, belongs to the branch, and has an
unrevoked `BRANCH_MANAGER` role. The application must still authenticate the
actor and authorize the operation; queue operators must not receive capacity
permission. If context, authorization, or history insertion fails, the
capacity update fails too. Do not write a separate history row in the
application.

Execution order is `20261203013200_add_branch_coordinate_index`, then
`20261205210000_add_queue_entry_architecture` through Prisma, then
`prisma/rollouts/configure_existing_branch_visit_queue.psql` through psql with
the reviewed branch ID. Both the schema migration and branch rollout remain
unapplied pending final review and explicit approval.
