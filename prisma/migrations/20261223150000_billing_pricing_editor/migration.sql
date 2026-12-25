ALTER TABLE "billing_pricing_rules"
    ALTER COLUMN "marginPercent" DROP NOT NULL,
    ADD COLUMN "salePricePerThousand" DECIMAL(18, 8),
    ADD COLUMN "maxPricePerThousand" DECIMAL(18, 8),
    ADD COLUMN "paymentFeePercent" DECIMAL(5, 2),
    ADD COLUMN "taxPercent" DECIMAL(5, 2);

ALTER TABLE "billing_pricing_rules"
    ADD CONSTRAINT "billing_pricing_rules_editor_values_check"
    CHECK (
      ("salePricePerThousand" IS NULL AND "maxPricePerThousand" IS NULL
       AND "paymentFeePercent" IS NULL AND "taxPercent" IS NULL)
      OR
      ("salePricePerThousand" IS NOT NULL AND "maxPricePerThousand" IS NOT NULL
       AND "paymentFeePercent" IS NOT NULL AND "taxPercent" IS NOT NULL
       AND "modelId" IS NOT NULL
       AND "salePricePerThousand" >= 0
       AND "maxPricePerThousand" > 0
       AND "salePricePerThousand" <= "maxPricePerThousand"
       AND "paymentFeePercent" >= 0
       AND "taxPercent" IN (4, 6)
       AND "paymentFeePercent" + "taxPercent" < 100)
    );
