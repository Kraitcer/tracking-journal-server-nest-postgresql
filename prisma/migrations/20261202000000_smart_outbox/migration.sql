CREATE TABLE "smart_outbox" (
    "id" TEXT NOT NULL,
    "goalId" TEXT NOT NULL,
    "jobId" TEXT NOT NULL,
    "attempt" INTEGER NOT NULL,
    "destination" TEXT NOT NULL,
    "availableAt" TIMESTAMP(3) NOT NULL,
    "sentAt" TIMESTAMP(3),
    "leaseId" TEXT,
    "leaseUntil" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "smart_outbox_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "smart_outbox_goalId_fkey" FOREIGN KEY ("goalId") REFERENCES "goals"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE UNIQUE INDEX "smart_outbox_jobId_attempt_destination_key" ON "smart_outbox"("jobId", "attempt", "destination");
CREATE INDEX "smart_outbox_sentAt_availableAt_idx" ON "smart_outbox"("sentAt", "availableAt");
