BEGIN;

DO $$
BEGIN
    IF (SELECT count(*) FROM "roles" WHERE "id" IN ('owner', 'guest')) <> 2 THEN
        RAISE EXCEPTION 'Expected the owner and guest system roles before migrating their IDs';
    END IF;
    IF EXISTS (
        SELECT 1 FROM "roles"
        WHERE "id" IN ('cmxulnveo0000i0kb6minbz8c', 'cmxulnvf80001i0kbrket90eb')
    ) THEN
        RAISE EXCEPTION 'The new system role IDs are already in use';
    END IF;
END $$;

UPDATE "roles"
SET "id" = CASE "id"
    WHEN 'owner' THEN 'cmxulnveo0000i0kb6minbz8c'
    WHEN 'guest' THEN 'cmxulnvf80001i0kbrket90eb'
END
WHERE "id" IN ('owner', 'guest');

ALTER TABLE "users"
ALTER COLUMN "role" SET DEFAULT 'cmxulnvf80001i0kbrket90eb';

COMMIT;
