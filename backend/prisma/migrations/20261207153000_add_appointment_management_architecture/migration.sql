CREATE EXTENSION IF NOT EXISTS "btree_gist";

CREATE TABLE "branch_appointment_configurations" (
  "id" UUID NOT NULL,
  "branch_id" UUID NOT NULL,
  "accepts_appointments" BOOLEAN NOT NULL DEFAULT false,
  "slot_interval_minutes" INTEGER NOT NULL DEFAULT 15,
  "buffer_minutes" INTEGER NOT NULL DEFAULT 0,
  "booking_cutoff_minutes" INTEGER NOT NULL DEFAULT 15,
  "cancellation_cutoff_minutes" INTEGER NOT NULL DEFAULT 60,
  "rescheduling_cutoff_minutes" INTEGER NOT NULL DEFAULT 60,
  "max_advance_booking_days" INTEGER NOT NULL DEFAULT 30,
  "timezone" TEXT NOT NULL DEFAULT 'Asia/Kolkata',
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "branch_appointment_configurations_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "branch_appointment_configurations_branch_id_key" UNIQUE ("branch_id"),
  CONSTRAINT "chk_appt_config_slot_interval" CHECK ("slot_interval_minutes" > 0),
  CONSTRAINT "chk_appt_config_buffer" CHECK ("buffer_minutes" >= 0),
  CONSTRAINT "chk_appt_config_booking_cutoff" CHECK ("booking_cutoff_minutes" >= 0),
  CONSTRAINT "chk_appt_config_cancellation_cutoff" CHECK ("cancellation_cutoff_minutes" >= 0),
  CONSTRAINT "chk_appt_config_rescheduling_cutoff" CHECK ("rescheduling_cutoff_minutes" >= 0),
  CONSTRAINT "chk_appt_config_max_advance_days" CHECK ("max_advance_booking_days" >= 0),
  CONSTRAINT "chk_appt_config_timezone_not_blank" CHECK (btrim("timezone") <> '')
);

CREATE TABLE "branch_operating_hours" (
  "id" UUID NOT NULL,
  "branch_id" UUID NOT NULL,
  "day_of_week" INTEGER NOT NULL,
  "start_time" TIME(0) NOT NULL,
  "end_time" TIME(0) NOT NULL,
  "is_closed" BOOLEAN NOT NULL DEFAULT false,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "branch_operating_hours_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "chk_branch_operating_hours_dow" CHECK ("day_of_week" BETWEEN 0 AND 6),
  CONSTRAINT "chk_branch_operating_hours_range" CHECK ("is_closed" OR "start_time" < "end_time")
);

CREATE INDEX "branch_operating_hours_branch_id_day_of_week_start_time_idx"
ON "branch_operating_hours" ("branch_id", "day_of_week", "start_time");

CREATE TABLE "branch_closures" (
  "id" UUID NOT NULL,
  "branch_id" UUID NOT NULL,
  "closure_date" DATE,
  "starts_at" TIMESTAMP(3),
  "ends_at" TIMESTAMP(3),
  "reason" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "branch_closures_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "chk_branch_closure_type" CHECK (
    ("closure_date" IS NOT NULL AND "starts_at" IS NULL AND "ends_at" IS NULL)
    OR
    ("closure_date" IS NULL AND "starts_at" IS NOT NULL AND "ends_at" IS NOT NULL AND "starts_at" < "ends_at")
  )
);

CREATE INDEX "branch_closures_branch_id_closure_date_idx"
ON "branch_closures" ("branch_id", "closure_date");

CREATE INDEX "branch_closures_branch_id_starts_at_ends_at_idx"
ON "branch_closures" ("branch_id", "starts_at", "ends_at");

ALTER TABLE "branch_appointment_configurations"
ADD CONSTRAINT "branch_appointment_configurations_branch_id_fkey"
FOREIGN KEY ("branch_id") REFERENCES "branches"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "branch_operating_hours"
ADD CONSTRAINT "branch_operating_hours_branch_id_fkey"
FOREIGN KEY ("branch_id") REFERENCES "branches"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "branch_closures"
ADD CONSTRAINT "branch_closures_branch_id_fkey"
FOREIGN KEY ("branch_id") REFERENCES "branches"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "appointments"
ADD COLUMN "total_price" DECIMAL(10, 2) NOT NULL DEFAULT 0,
ADD COLUMN "total_duration_minutes" INTEGER NOT NULL DEFAULT 0,
ADD COLUMN "idempotency_key" TEXT,
ADD COLUMN "request_fingerprint" TEXT;

UPDATE "appointments" AS appt
SET
  "total_price" = COALESCE(totals."sum_price", 0),
  "total_duration_minutes" = COALESCE(totals."sum_duration", 0)
FROM (
  SELECT
    "appointment_id",
    SUM("price") AS "sum_price",
    SUM("duration_minutes")::integer AS "sum_duration"
  FROM "appointment_services"
  GROUP BY "appointment_id"
) AS totals
WHERE appt."id" = totals."appointment_id";

ALTER TABLE "appointments"
ADD CONSTRAINT "chk_appointment_time_range" CHECK ("scheduled_start" < "scheduled_end"),
ADD CONSTRAINT "chk_appointment_total_price" CHECK ("total_price" >= 0),
ADD CONSTRAINT "chk_appointment_total_duration" CHECK ("total_duration_minutes" >= 0),
ADD CONSTRAINT "chk_appointment_idempotency_fingerprint" CHECK (
  ("idempotency_key" IS NULL AND "request_fingerprint" IS NULL)
  OR
  ("idempotency_key" IS NOT NULL AND "request_fingerprint" IS NOT NULL)
);

CREATE UNIQUE INDEX "uq_customer_appointment_idempotency"
ON "appointments" ("user_id", "branch_id", "idempotency_key")
WHERE "idempotency_key" IS NOT NULL;

CREATE INDEX "appointments_user_id_status_scheduled_start_idx"
ON "appointments" ("user_id", "status", "scheduled_start");

CREATE INDEX "appointments_user_id_created_at_idx"
ON "appointments" ("user_id", "created_at");

ALTER TABLE "appointment_services"
ADD COLUMN "service_name_snapshot" TEXT,
ADD COLUMN "service_order" INTEGER,
ADD COLUMN "scheduled_start" TIMESTAMP(3),
ADD COLUMN "scheduled_end" TIMESTAMP(3),
ADD COLUMN "assigned_staff_id" UUID,
ADD COLUMN "is_active_slot" BOOLEAN NOT NULL DEFAULT true;

WITH ranked_services AS (
  SELECT
    appt_svc."id",
    svc."name" AS "service_name",
    ROW_NUMBER() OVER (
      PARTITION BY appt_svc."appointment_id"
      ORDER BY appt_svc."id" ASC
    ) - 1 AS "computed_order",
    appt."scheduled_start",
    appt."scheduled_end",
    appt."assigned_staff_id",
    (appt."status" = 'confirmed') AS "is_active_slot"
  FROM "appointment_services" AS appt_svc
  JOIN "appointments" AS appt
    ON appt."id" = appt_svc."appointment_id"
  JOIN "branch_services" AS bs
    ON bs."id" = appt_svc."branch_service_id"
  JOIN "services" AS svc
    ON svc."id" = bs."service_id"
)
UPDATE "appointment_services" AS appt_svc
SET
  "service_name_snapshot" = ranked."service_name",
  "service_order" = ranked."computed_order",
  "scheduled_start" = ranked."scheduled_start",
  "scheduled_end" = ranked."scheduled_end",
  "assigned_staff_id" = ranked."assigned_staff_id",
  "is_active_slot" = ranked."is_active_slot"
FROM ranked_services AS ranked
WHERE appt_svc."id" = ranked."id";

ALTER TABLE "appointment_services"
ALTER COLUMN "service_name_snapshot" SET NOT NULL,
ALTER COLUMN "service_order" SET NOT NULL,
ALTER COLUMN "scheduled_start" SET NOT NULL,
ALTER COLUMN "scheduled_end" SET NOT NULL;

ALTER TABLE "appointment_services"
ADD CONSTRAINT "chk_appointment_service_time_range" CHECK ("scheduled_start" < "scheduled_end"),
ADD CONSTRAINT "chk_appointment_service_duration" CHECK ("duration_minutes" > 0),
ADD CONSTRAINT "chk_appointment_service_price" CHECK ("price" >= 0),
ADD CONSTRAINT "chk_appointment_service_order" CHECK ("service_order" >= 0);

ALTER TABLE "appointment_services"
ADD CONSTRAINT "appointment_services_assigned_staff_id_fkey"
FOREIGN KEY ("assigned_staff_id") REFERENCES "branch_staff"("id")
ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "appointment_services"
ADD CONSTRAINT "appointment_services_appointment_id_service_order_key"
UNIQUE ("appointment_id", "service_order");

CREATE INDEX "appointment_services_assigned_staff_id_is_active_slot_sched_idx"
ON "appointment_services" ("assigned_staff_id", "is_active_slot", "scheduled_start", "scheduled_end");

ALTER TABLE "appointment_services"
ADD CONSTRAINT "excl_staff_appointment_service_no_overlap"
EXCLUDE USING gist (
  "assigned_staff_id" WITH =,
  tsrange("scheduled_start", "scheduled_end", '[)') WITH &&
)
WHERE ("assigned_staff_id" IS NOT NULL AND "is_active_slot" = true);

CREATE FUNCTION "populate_appointment_service_defaults"() RETURNS trigger AS $$
DECLARE
  parent_start TIMESTAMP(3);
  parent_end TIMESTAMP(3);
  parent_status TEXT;
  resolved_service_name TEXT;
BEGIN
  SELECT "scheduled_start", "scheduled_end", "status"
  INTO parent_start, parent_end, parent_status
  FROM "appointments"
  WHERE "id" = NEW."appointment_id";

  IF NOT FOUND THEN
    RAISE EXCEPTION 'parent appointment % not found', NEW."appointment_id"
      USING ERRCODE = 'foreign_key_violation';
  END IF;

  NEW."is_active_slot" := (parent_status = 'confirmed');

  IF NEW."scheduled_start" IS NULL THEN
    NEW."scheduled_start" := parent_start;
  END IF;

  IF NEW."scheduled_end" IS NULL THEN
    NEW."scheduled_end" := parent_end;
  END IF;

  IF NEW."service_order" IS NULL THEN
    SELECT COALESCE(MAX("service_order") + 1, 0)
    INTO NEW."service_order"
    FROM "appointment_services"
    WHERE "appointment_id" = NEW."appointment_id";
  END IF;

  IF NEW."service_name_snapshot" IS NULL OR btrim(NEW."service_name_snapshot") = '' THEN
    SELECT svc."name"
    INTO resolved_service_name
    FROM "branch_services" AS bs
    JOIN "services" AS svc ON svc."id" = bs."service_id"
    WHERE bs."id" = NEW."branch_service_id";

    IF resolved_service_name IS NOT NULL THEN
      NEW."service_name_snapshot" := resolved_service_name;
    END IF;
  END IF;

  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "appointment_services_populate_defaults"
BEFORE INSERT ON "appointment_services"
FOR EACH ROW
EXECUTE FUNCTION "populate_appointment_service_defaults"();

CREATE FUNCTION "sync_appointment_service_active_slot"() RETURNS trigger AS $$
BEGIN
  IF NEW."status" IS DISTINCT FROM OLD."status" THEN
    UPDATE "appointment_services"
    SET "is_active_slot" = (NEW."status" = 'confirmed')
    WHERE "appointment_id" = NEW."id";
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER "appointments_sync_service_active_slot"
AFTER UPDATE OF "status" ON "appointments"
FOR EACH ROW
EXECUTE FUNCTION "sync_appointment_service_active_slot"();

ALTER TABLE "appointment_events"
ADD COLUMN "event_type" TEXT,
ADD COLUMN "actor_type" TEXT,
ADD COLUMN "actor_user_id" UUID,
ADD COLUMN "reason" TEXT,
ADD COLUMN "metadata" JSONB;

ALTER TABLE "appointment_events"
ADD CONSTRAINT "appointment_events_actor_user_id_fkey"
FOREIGN KEY ("actor_user_id") REFERENCES "users"("id")
ON DELETE SET NULL ON UPDATE CASCADE;

CREATE INDEX "appointment_events_appointment_id_created_at_idx"
ON "appointment_events" ("appointment_id", "created_at");
