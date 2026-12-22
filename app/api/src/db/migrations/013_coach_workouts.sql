-- Workouts that an assistant made, for the Garmin calendar. The Garmin crawler puts them there; this is the only thing
-- AI Coach writes to Garmin, and it only ever changes or removes what is in this table.
CREATE TABLE "CoachWorkouts" (
  id            BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  day           DATE NOT NULL,
  name          TEXT NOT NULL,           -- as on the watch, with "AI Coach: " in front
  sport         TEXT NOT NULL,
  seconds       INTEGER,
  steps         JSONB NOT NULL,          -- as the assistant gave them
  garmin        JSONB NOT NULL,          -- what is sent to Garmin
  replaces      TEXT,                    -- plannedId of the workout it takes the place of
  status        TEXT NOT NULL DEFAULT 'waiting'
                CHECK (status IN ('waiting', 'sending', 'scheduled', 'failed', 'removing', 'removed')),
  "workoutId"   BIGINT,                  -- in Garmin
  "scheduleId"  BIGINT,                  -- in the Garmin calendar; the plannedId once it is synced
  problem       TEXT,
  "createdBy"   TEXT NOT NULL,
  "createdAt"   TIMESTAMPTZ NOT NULL DEFAULT now(),
  "updatedAt"   TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX ON "CoachWorkouts" (day);
CREATE INDEX ON "CoachWorkouts" (status) WHERE status IN ('waiting', 'sending', 'removing');

-- A planned workout that is replaced by one of these. It stays in Garmin and TrainingPeaks; here it counts as skipped.
ALTER TABLE "PlanChanges" ADD COLUMN "replacedBy" BIGINT REFERENCES "CoachWorkouts" (id) ON DELETE SET NULL;
