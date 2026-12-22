-- A planned workout moved to another day in the Garmin calendar itself, after the user agreed.
-- The Garmin crawler does it. TrainingPeaks is not told: there it stays on its old day.
CREATE TABLE "GarminMoves" (
  id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  "plannedId" TEXT NOT NULL,            -- Garmin's workoutScheduleId
  name        TEXT,
  "fromDay"   DATE NOT NULL,
  "toDay"     DATE NOT NULL,
  status      TEXT NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting', 'sending', 'moved', 'failed')),
  problem     TEXT,
  note        TEXT,
  "createdBy" TEXT NOT NULL,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT now(),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX ON "GarminMoves" ("plannedId");
CREATE INDEX ON "GarminMoves" (status) WHERE status IN ('waiting', 'sending');
