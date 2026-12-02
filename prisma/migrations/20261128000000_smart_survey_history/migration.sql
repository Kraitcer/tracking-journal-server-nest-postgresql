BEGIN;

ALTER TABLE "goals"
  ADD COLUMN "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  ADD COLUMN "smartStatus" TEXT NOT NULL DEFAULT 'idle',
  ADD COLUMN "smartJobId" TEXT,
  ADD COLUMN "smartStartedAt" TIMESTAMP(3),
  ADD COLUMN "smartError" TEXT,
  ADD COLUMN "smartContentVersion" TEXT;

CREATE TABLE "smartServeys" (
  "id" TEXT NOT NULL,
  "goal_id" TEXT NOT NULL,
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "sourceVersion" TEXT,
  "specific" JSONB NOT NULL,
  "measurable" JSONB NOT NULL,
  "actionable" JSONB NOT NULL,
  "reasonable" JSONB NOT NULL,
  "timeBound" JSONB NOT NULL,
  "legacy" JSONB,
  CONSTRAINT "smartServeys_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "smartServeys_goal_id_fkey" FOREIGN KEY ("goal_id")
    REFERENCES "goals"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "smartServeys_goal_id_createdAt_idx"
  ON "smartServeys"("goal_id", "createdAt" DESC);

INSERT INTO "smartServeys"
  ("id", "goal_id", "specific", "measurable", "actionable", "reasonable", "timeBound", "legacy")
SELECT
  md5('smart-legacy-' || g."id"), g."id",
  base.value || jsonb_build_object(
    'definition', COALESCE(g."smart"->'specific'->'definition', '""'::jsonb),
    'currentNameConclusion', g."smart"->'specific'->'currentNameConclusion',
    'proposedNames', g."smart"->'specific'->'proposedNames'),
  base.value || jsonb_build_object(
    'definition', COALESCE(g."smart"->'mesurable'->'definition', '""'::jsonb),
    'currentGoalConclusion', g."smart"->'mesurable'->'currentGoalConclusion',
    'proposedMeasures', g."smart"->'mesurable'->'proposedMeasures'),
  base.value || jsonb_build_object(
    'definition', COALESCE(g."smart"->'actionable'->'definition', '""'::jsonb),
    'currentGoalConclusion', g."smart"->'actionable'->'currentGoalConclusion',
    'proposedActions', g."smart"->'actionable'->'proposedActions'),
  base.value || jsonb_build_object(
    'definition', COALESCE(g."smart"->'resonable'->'definition', '""'::jsonb),
    'currentGoalConclusion', g."smart"->'resonable'->'currentGoalConclusion',
    'proposedReasons', g."smart"->'resonable'->'proposedReasons'),
  base.value || jsonb_build_object(
    'definition', COALESCE(g."smart"->'timeBound'->'definition', '""'::jsonb),
    'currentGoalConclusion', g."smart"->'timeBound'->'currentGoalConclusion',
    'proposedTimeFrames', g."smart"->'timeBound'->'proposedTimeFrames'),
  g."smart"
FROM "goals" g
CROSS JOIN LATERAL (
  SELECT jsonb_build_object(
    'status', 'not_enough_data', 'score', 0, 'confidence', 0,
    'currentGoalConclusion', NULL, 'evidence', '[]'::jsonb,
    'missingInformation', '[]'::jsonb
  ) AS value
) base;

ALTER TABLE "goals" DROP COLUMN "smart";

COMMIT;
