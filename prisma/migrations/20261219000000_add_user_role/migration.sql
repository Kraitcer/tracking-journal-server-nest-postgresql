DO $$
BEGIN
    IF EXISTS (
        SELECT 1
        FROM "roles" AS existing_role
        WHERE existing_role."name" IN ('owner', 'guest')
          AND existing_role."id" <> existing_role."name"
          AND EXISTS (
              SELECT 1
              FROM "roles" AS canonical_role
              WHERE canonical_role."id" = existing_role."name"
          )
    ) THEN
        RAISE EXCEPTION 'Role IDs owner or guest are already in use; resolve the role catalog before migration';
    END IF;
END $$;

UPDATE "roles"
SET "id" = "name",
    "sortOrder" = CASE "name" WHEN 'owner' THEN 0 ELSE 1 END,
    "updatedAt" = CURRENT_TIMESTAMP
WHERE "name" IN ('owner', 'guest')
  AND "id" <> "name";

INSERT INTO "roles" ("id", "name", "description", "sortOrder", "createdAt", "updatedAt")
VALUES
    ('owner', 'owner', 'Owner role', 0, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
    ('guest', 'guest', 'Default guest role', 1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
ON CONFLICT ("id") DO UPDATE
SET "name" = EXCLUDED."name",
    "description" = EXCLUDED."description",
    "sortOrder" = EXCLUDED."sortOrder",
    "updatedAt" = CURRENT_TIMESTAMP;

ALTER TABLE "users"
ADD COLUMN "role" TEXT NOT NULL DEFAULT 'guest';

ALTER TABLE "users"
ADD CONSTRAINT "users_role_fkey"
FOREIGN KEY ("role") REFERENCES "roles"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;

UPDATE "users"
SET "role" = CASE
    WHEN "id" = 'b17a1c7e-9bfa-4351-a7bd-dd600566abaa' THEN 'owner'
    ELSE 'guest'
END;