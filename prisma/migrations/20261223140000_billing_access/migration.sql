INSERT INTO "permissions"
    ("id", "entity", "route", "action", "description", "sortOrder", "createdAt", "updatedAt")
VALUES
    ('billing-monitor-view', 'billing-monitor', '/billing-monitor', 'view', 'Open the billing monitor page', 99, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
    ('billing-monitor-read', 'billing-monitor', '/billing-monitor', 'read', 'View AI Here billing and prices', 100, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
    ('billing-monitor-write', 'billing-monitor', '/billing-monitor', 'write', 'Manage AI Here billing and pricing rules', 101, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
ON CONFLICT ("entity", "route", "action") DO NOTHING;

INSERT INTO "role_permissions" ("roleId", "permissionId")
SELECT r."id", p."id"
FROM "roles" r
JOIN "permissions" p
  ON p."entity" = 'billing-monitor'
 AND p."route" = '/billing-monitor'
 AND p."action" IN ('view', 'read', 'write')
WHERE r."name" = 'owner'
ON CONFLICT ("roleId", "permissionId") DO NOTHING;
