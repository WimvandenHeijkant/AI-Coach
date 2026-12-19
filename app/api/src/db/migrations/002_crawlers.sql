-- One row per crawler. The worker registers itself with its manifest; the rest is set in the GUI.
CREATE TABLE "Crawlers" (
  source         TEXT PRIMARY KEY REFERENCES "Sources"(id),
  manifest       JSONB NOT NULL,
  config         JSONB NOT NULL DEFAULT '{"scheduled": true, "intervalHours": 6, "historyFrom": null, "disabledGroups": []}',
  connection     TEXT NOT NULL DEFAULT 'disconnected' CHECK (connection IN ('disconnected', 'connected', 'expired')),
  "accountName"  TEXT,
  "runRequested" BOOLEAN NOT NULL DEFAULT false,
  "nextRunAt"    TIMESTAMPTZ,
  "lastSeenAt"   TIMESTAMPTZ
);

ALTER TABLE "SyncRuns" ADD COLUMN "stopRequested" BOOLEAN NOT NULL DEFAULT false;
ALTER TABLE "SyncRuns" DROP CONSTRAINT "SyncRuns_status_check";
ALTER TABLE "SyncRuns" ADD CONSTRAINT "SyncRuns_status_check" CHECK (status IN
  ('running', 'completed', 'stopped', 'rate_limited', 'auth_required', 'failed', 'interrupted'));
