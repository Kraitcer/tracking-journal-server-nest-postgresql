ALTER TABLE "tasks" ADD COLUMN "priority" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "subTasks" ADD COLUMN "priority" INTEGER NOT NULL DEFAULT 0;

WITH ranked AS (
  SELECT "id", (ROW_NUMBER() OVER (PARTITION BY "goal_id" ORDER BY "id") - 1)::integer AS priority
  FROM "tasks"
)
UPDATE "tasks" AS task SET "priority" = ranked.priority
FROM ranked WHERE task."id" = ranked."id";

WITH ranked AS (
  SELECT "id", (ROW_NUMBER() OVER (PARTITION BY "task_id" ORDER BY "id") - 1)::integer AS priority
  FROM "subTasks"
)
UPDATE "subTasks" AS task SET "priority" = ranked.priority
FROM ranked WHERE task."id" = ranked."id";

DROP INDEX "tasks_goal_id_idx";
DROP INDEX "subTasks_task_id_idx";
CREATE INDEX "tasks_goal_id_priority_idx" ON "tasks"("goal_id", "priority");
CREATE INDEX "subTasks_task_id_priority_idx" ON "subTasks"("task_id", "priority");
