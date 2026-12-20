ALTER TABLE "users"
ADD COLUMN "online" BOOLEAN NOT NULL DEFAULT false;

CREATE TABLE "user_sessions" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "device" TEXT NOT NULL,
    "userAgent" TEXT,
    "ipAddress" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastActivityAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "endedAt" TIMESTAMP(3),

    CONSTRAINT "user_sessions_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "user_sessions_userId_createdAt_idx"
ON "user_sessions"("userId", "createdAt" DESC);

CREATE INDEX "user_sessions_userId_lastActivityAt_idx"
ON "user_sessions"("userId", "lastActivityAt" DESC);

ALTER TABLE "user_sessions"
ADD CONSTRAINT "user_sessions_userId_fkey"
FOREIGN KEY ("userId") REFERENCES "users"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

INSERT INTO "permissions" ("id", "entity", "route", "action", "description", "sortOrder", "createdAt", "updatedAt")
VALUES
    ('users-read', 'users', '/users', 'read', 'View and monitor users and their sessions', 0, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
    ('users-write', 'users', '/users', 'write', 'Edit and manage users', 1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
ON CONFLICT ("entity", "route", "action") DO NOTHING;

INSERT INTO "role_permissions" ("roleId", "permissionId")
SELECT r."id", p."id"
FROM "roles" r
CROSS JOIN "permissions" p
WHERE r."name" = 'owner'
  AND p."entity" = 'users'
  AND p."route" = '/users'
  AND p."action" IN ('read', 'write')
ON CONFLICT ("roleId", "permissionId") DO NOTHING;
