-- A quick sync between the full ones: today, the newest activities and the plan.
ALTER TABLE "Crawlers" ADD COLUMN "quickRequested" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "Crawlers" ADD COLUMN "nextQuickAt" TIMESTAMPTZ;
ALTER TABLE "SyncRuns" ADD COLUMN quick BOOLEAN NOT NULL DEFAULT false;
