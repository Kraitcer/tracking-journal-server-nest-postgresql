ALTER TABLE "billing_pricing_rules"
    ADD COLUMN "additionalCostPerThousand" DECIMAL(18, 8);

ALTER TABLE "billing_pricing_rules"
    DROP CONSTRAINT "billing_pricing_rules_editor_values_check",
    ADD CONSTRAINT "billing_pricing_rules_editor_values_check"
    CHECK (
      (
        "salePricePerThousand" IS NULL
        AND "maxPricePerThousand" IS NULL
        AND "paymentFeePercent" IS NULL
        AND "taxPercent" IS NULL
        AND "additionalCostPerThousand" IS NULL
      )
      OR
      (
        "salePricePerThousand" IS NOT NULL
        AND "maxPricePerThousand" IS NOT NULL
        AND "paymentFeePercent" IS NOT NULL
        AND "taxPercent" IS NOT NULL
        AND "additionalCostPerThousand" IS NULL
        AND "salePricePerThousand" >= 0
        AND "maxPricePerThousand" > 0
        AND "salePricePerThousand" <= "maxPricePerThousand"
        AND "paymentFeePercent" >= 0
        AND "taxPercent" IN (4, 6)
        AND "paymentFeePercent" + "taxPercent" < 100
        AND (
          ("providerId" IS NOT NULL AND "modelId" IS NULL)
          OR ("providerId" IS NULL AND "modelId" IS NOT NULL)
        )
      )
      OR
      (
        "providerId" IS NOT NULL
        AND "modelId" IS NULL
        AND "salePricePerThousand" IS NULL
        AND "maxPricePerThousand" IS NULL
        AND "additionalCostPerThousand" IS NOT NULL
        AND "additionalCostPerThousand" >= 0
        AND "marginPercent" IS NOT NULL
        AND "marginPercent" >= 0
        AND "paymentFeePercent" IS NOT NULL
        AND "paymentFeePercent" >= 0
        AND "taxPercent" IN (4, 6)
        AND "marginPercent" + "paymentFeePercent" + "taxPercent" < 100
      )
    );
