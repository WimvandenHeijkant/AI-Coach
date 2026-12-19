-- What the athlete tells us: feelings, illness, reasons. Apart from the measured
-- data, which nothing but a crawler writes.
CREATE TABLE "Notes" (
  id             BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  kind           TEXT NOT NULL CHECK (kind IN ('feeling', 'illness', 'injury', 'training', 'sleep', 'life', 'goal', 'other')),
  text           TEXT NOT NULL,
  "fromDay"      DATE NOT NULL,
  "toDay"        DATE CHECK ("toDay" >= "fromDay"),   -- empty: one day, or still going on while open
  score          SMALLINT CHECK (score BETWEEN 1 AND 5),
  "activityId"   TEXT,
  "followUpOn"   DATE,                                -- from this day on, ask how it is now
  "followUpQuestion" TEXT,
  status         TEXT NOT NULL DEFAULT 'noted' CHECK (status IN ('noted', 'open', 'closed')),
  updates        JSONB NOT NULL DEFAULT '[]',         -- [{ at, text, by }] later answers and corrected texts
  "createdBy"    TEXT NOT NULL,
  "createdAt"    TIMESTAMPTZ NOT NULL DEFAULT now(),
  "updatedAt"    TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK ((status = 'open') = ("followUpOn" IS NOT NULL))
);
CREATE INDEX ON "Notes" ("fromDay");
