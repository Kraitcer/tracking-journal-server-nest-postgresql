ALTER TABLE "users"
ADD COLUMN "sortOrder" INTEGER NOT NULL DEFAULT 0;

WITH ordered_users AS (
  SELECT
    "id",
    ROW_NUMBER() OVER (ORDER BY "firstName" ASC, "lastName" ASC, "id" ASC) - 1 AS position
  FROM "users"
)
UPDATE "users"
SET "sortOrder" = ordered_users.position
FROM ordered_users
WHERE "users"."id" = ordered_users."id";

CREATE INDEX "users_sortOrder_idx" ON "users"("sortOrder");
