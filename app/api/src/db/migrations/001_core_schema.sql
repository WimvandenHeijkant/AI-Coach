-- Every connected source: Garmin now, Withings and own notes later.
CREATE TABLE "Sources" (
  id   TEXT PRIMARY KEY,
  name TEXT NOT NULL
);
INSERT INTO "Sources" (id, name) VALUES ('garmin', 'Garmin Connect');

-- One row per thing fetched, with the source's answer unchanged in "payload".
-- Readable tables and views are derived from this, so a new field never
-- requires downloading anything again.
CREATE TABLE "RawRecords" (
  source      TEXT NOT NULL REFERENCES "Sources"(id),
  kind        TEXT NOT NULL,            -- e.g. 'sleep', 'activity_detail'
  key         TEXT NOT NULL,            -- e.g. '2026-12-19' or an activity id
  day         DATE,                     -- local day the record belongs to
  status      TEXT NOT NULL CHECK (status IN ('ok', 'empty', 'error')),
  payload     JSONB,
  hash        TEXT,
  attempts    INTEGER NOT NULL DEFAULT 0,   -- failed attempts in a row
  "lastError" TEXT,
  "fetchedAt" TIMESTAMPTZ NOT NULL DEFAULT now(),
  "changedAt" TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (source, kind, key)
);
CREATE INDEX "RawRecords_day" ON "RawRecords" (source, kind, day);

CREATE TABLE "SyncRuns" (
  id           BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  source       TEXT NOT NULL REFERENCES "Sources"(id),
  status       TEXT NOT NULL DEFAULT 'running'
               CHECK (status IN ('running', 'completed', 'rate_limited', 'auth_required', 'failed', 'interrupted')),
  phase        TEXT,
  stats        JSONB NOT NULL DEFAULT '{}',
  message      TEXT,
  "startedAt"  TIMESTAMPTZ NOT NULL DEFAULT now(),
  "updatedAt"  TIMESTAMPTZ NOT NULL DEFAULT now(),
  "finishedAt" TIMESTAMPTZ
);
