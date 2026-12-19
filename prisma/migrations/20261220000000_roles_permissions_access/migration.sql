INSERT INTO "permissions" ("id", "entity", "route", "action", "description", "sortOrder", "createdAt", "updatedAt")
VALUES
    ('roles-permissions-read', 'roles-permissions', '/roles-permissions', 'read', 'View roles and permissions', 0, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
    ('roles-permissions-write', 'roles-permissions', '/roles-permissions', 'write', 'Manage roles and permissions', 1, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
ON CONFLICT ("entity", "route", "action") DO NOTHING;

INSERT INTO "role_permissions" ("roleId", "permissionId")
SELECT 'owner', "id"
FROM "permissions"
WHERE "entity" = 'roles-permissions'
  AND "route" = '/roles-permissions'
  AND "action" IN ('read', 'write')
ON CONFLICT ("roleId", "permissionId") DO NOTHING;
