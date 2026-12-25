CREATE TABLE "billing_providers" (
    "id" TEXT NOT NULL,
    "adapterType" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "extra" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "billing_providers_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "billing_providers_name_key" ON "billing_providers"("name");

CREATE TABLE "billing_models" (
    "id" TEXT NOT NULL,
    "providerId" TEXT NOT NULL,
    "externalId" TEXT NOT NULL,
    "title" TEXT,
    "entityType" TEXT NOT NULL DEFAULT 'model',
    "extra" JSONB,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "billing_models_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "billing_models_providerId_externalId_key"
ON "billing_models"("providerId", "externalId");
CREATE INDEX "billing_models_providerId_idx" ON "billing_models"("providerId");

CREATE TABLE "billing_price_snapshots" (
    "id" TEXT NOT NULL,
    "providerId" TEXT NOT NULL,
    "modelId" TEXT NOT NULL,
    "priceIn" DECIMAL(18,10) NOT NULL,
    "priceOut" DECIMAL(18,10) NOT NULL,
    "unit" TEXT NOT NULL DEFAULT 'token',
    "extra" JSONB,
    "capturedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "billing_price_snapshots_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "billing_price_snapshots_providerId_modelId_capturedAt_key"
ON "billing_price_snapshots"("providerId", "modelId", "capturedAt");
CREATE INDEX "billing_price_snapshots_providerId_capturedAt_idx"
ON "billing_price_snapshots"("providerId", "capturedAt" DESC);
CREATE INDEX "billing_price_snapshots_modelId_capturedAt_idx"
ON "billing_price_snapshots"("modelId", "capturedAt" DESC);

CREATE TABLE "billing_balances" (
    "providerId" TEXT NOT NULL,
    "amount" DECIMAL(18,6) NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'RUB',
    "syncedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "billing_balances_pkey" PRIMARY KEY ("providerId")
);

CREATE TABLE "billing_spend_events" (
    "id" TEXT NOT NULL,
    "providerId" TEXT NOT NULL,
    "modelId" TEXT,
    "externalId" TEXT,
    "amount" DECIMAL(18,6) NOT NULL,
    "tokensIn" BIGINT,
    "tokensOut" BIGINT,
    "entityName" TEXT,
    "source" TEXT NOT NULL DEFAULT 'api',
    "extra" JSONB,
    "spentAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "billing_spend_events_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "billing_spend_events_providerId_spentAt_idx"
ON "billing_spend_events"("providerId", "spentAt" DESC);
CREATE INDEX "billing_spend_events_modelId_spentAt_idx"
ON "billing_spend_events"("modelId", "spentAt" DESC);
CREATE UNIQUE INDEX "billing_spend_events_providerId_externalId_key"
ON "billing_spend_events"("providerId", "externalId");

CREATE TABLE "billing_pricing_rules" (
    "id" TEXT NOT NULL,
    "roleId" TEXT,
    "modelId" TEXT,
    "marginPercent" DECIMAL(8,5) NOT NULL,
    "maxPrice" DECIMAL(18,10) NOT NULL,
    "isDefault" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "billing_pricing_rules_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "billing_pricing_rules_roleId_modelId_key"
ON "billing_pricing_rules"("roleId", "modelId");
CREATE INDEX "billing_pricing_rules_roleId_idx" ON "billing_pricing_rules"("roleId");
CREATE INDEX "billing_pricing_rules_modelId_idx" ON "billing_pricing_rules"("modelId");

ALTER TABLE "billing_models"
ADD CONSTRAINT "billing_models_providerId_fkey"
FOREIGN KEY ("providerId") REFERENCES "billing_providers"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "billing_price_snapshots"
ADD CONSTRAINT "billing_price_snapshots_providerId_fkey"
FOREIGN KEY ("providerId") REFERENCES "billing_providers"("id")
ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "billing_price_snapshots"
ADD CONSTRAINT "billing_price_snapshots_modelId_fkey"
FOREIGN KEY ("modelId") REFERENCES "billing_models"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "billing_balances"
ADD CONSTRAINT "billing_balances_providerId_fkey"
FOREIGN KEY ("providerId") REFERENCES "billing_providers"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "billing_spend_events"
ADD CONSTRAINT "billing_spend_events_providerId_fkey"
FOREIGN KEY ("providerId") REFERENCES "billing_providers"("id")
ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "billing_spend_events"
ADD CONSTRAINT "billing_spend_events_modelId_fkey"
FOREIGN KEY ("modelId") REFERENCES "billing_models"("id")
ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "billing_pricing_rules"
ADD CONSTRAINT "billing_pricing_rules_roleId_fkey"
FOREIGN KEY ("roleId") REFERENCES "roles"("id")
ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "billing_pricing_rules"
ADD CONSTRAINT "billing_pricing_rules_modelId_fkey"
FOREIGN KEY ("modelId") REFERENCES "billing_models"("id")
ON DELETE CASCADE ON UPDATE CASCADE;

INSERT INTO "permissions"
("id", "entity", "route", "action", "description", "sortOrder", "createdAt", "updatedAt")
VALUES
('billing-monitor-read', 'billing-monitor', '/billing-monitor', 'read', 'View AI Here billing and prices', 100, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
('billing-monitor-write', 'billing-monitor', '/billing-monitor', 'write', 'Manage AI Here billing and pricing rules', 101, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
ON CONFLICT ("entity", "route", "action") DO NOTHING;

INSERT INTO "role_permissions" ("roleId", "permissionId")
SELECT r."id", p."id"
FROM "roles" r
JOIN "permissions" p
  ON p."entity" = 'billing-monitor'
 AND p."route" = '/billing-monitor'
 AND p."action" IN ('read', 'write')
WHERE r."name" = 'owner'
ON CONFLICT ("roleId", "permissionId") DO NOTHING;
