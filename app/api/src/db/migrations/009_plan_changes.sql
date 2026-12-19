-- The athlete's own changes to the plan. The plan itself comes from Garmin and is
-- never written to; these are laid over it.

-- Something planned that is not on Garmin's calendar.
CREATE TABLE "PlanItems" (
  id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  day         DATE NOT NULL,
  name        TEXT NOT NULL,
  sport       TEXT NOT NULL,
  seconds     INTEGER CHECK (seconds > 0),
  training    BOOLEAN NOT NULL,         -- false: a sauna, a massage; shown, but never missed or counted
  note        TEXT,
  "createdBy" TEXT NOT NULL,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX ON "PlanItems" (day);

-- What became of one planned workout.
CREATE TABLE "PlanChanges" (
  "plannedId" TEXT PRIMARY KEY,         -- Garmin's workoutScheduleId, or own-<PlanItems.id>
  "fromDay"   DATE NOT NULL,            -- where the plan had it. If Garmin has another day by now, this change is outdated
  day         DATE,                     -- moved to
  outcome     TEXT CHECK (outcome IN ('skipped', 'done')),
  note        TEXT,
  "setBy"     TEXT NOT NULL,
  "setAt"     TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (day IS NOT NULL OR outcome IS NOT NULL)
);
CREATE INDEX ON "PlanChanges" ("fromDay");
