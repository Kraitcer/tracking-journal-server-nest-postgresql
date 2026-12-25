ALTER TABLE "billing_pricing_rules"
    ADD COLUMN "providerId" TEXT;

ALTER TABLE "billing_pricing_rules"
    ADD CONSTRAINT "billing_pricing_rules_providerId_fkey"
    FOREIGN KEY ("providerId") REFERENCES "billing_providers"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;

CREATE INDEX "billing_pricing_rules_providerId_idx"
    ON "billing_pricing_rules"("providerId");

CREATE UNIQUE INDEX "billing_pricing_rules_providerId_roleId_key"
    ON "billing_pricing_rules"("providerId", "roleId")
    WHERE "providerId" IS NOT NULL AND "roleId" IS NOT NULL;

CREATE UNIQUE INDEX "billing_pricing_rules_providerId_default_key"
    ON "billing_pricing_rules"("providerId")
    WHERE "providerId" IS NOT NULL AND "roleId" IS NULL;

ALTER TABLE "billing_pricing_rules"
    DROP CONSTRAINT "billing_pricing_rules_editor_values_check",
    ADD CONSTRAINT "billing_pricing_rules_editor_values_check"
    CHECK (
      ("salePricePerThousand" IS NULL AND "maxPricePerThousand" IS NULL
       AND "paymentFeePercent" IS NULL AND "taxPercent" IS NULL)
      OR
      ("salePricePerThousand" IS NOT NULL AND "maxPricePerThousand" IS NOT NULL
       AND "paymentFeePercent" IS NOT NULL AND "taxPercent" IS NOT NULL
       AND (
         ("providerId" IS NOT NULL AND "modelId" IS NULL)
         OR ("providerId" IS NULL AND "modelId" IS NOT NULL)
       )
       AND "salePricePerThousand" >= 0
       AND "maxPricePerThousand" > 0
       AND "salePricePerThousand" <= "maxPricePerThousand"
       AND "paymentFeePercent" >= 0
       AND "taxPercent" IN (4, 6)
       AND "paymentFeePercent" + "taxPercent" < 100)
    );
