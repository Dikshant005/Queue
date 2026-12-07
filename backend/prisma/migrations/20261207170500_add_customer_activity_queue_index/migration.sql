CREATE INDEX "queue_entries_customer_id_created_at_idx"
ON "queue_entries" ("customer_id", "created_at");
