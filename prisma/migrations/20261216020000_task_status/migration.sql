CREATE TYPE "TaskStatus" AS ENUM ('inProgress', 'onHold', 'competed');

ALTER TABLE "tasks" ADD COLUMN "status" "TaskStatus" NOT NULL DEFAULT 'inProgress';
UPDATE "tasks" SET "status" = 'competed' WHERE "completed" = true;
ALTER TABLE "tasks" DROP COLUMN "completed";

ALTER TABLE "subTasks" ADD COLUMN "status" "TaskStatus" NOT NULL DEFAULT 'inProgress';
UPDATE "subTasks" SET "status" = 'competed' WHERE "completed" = true;
ALTER TABLE "subTasks" DROP COLUMN "completed";
