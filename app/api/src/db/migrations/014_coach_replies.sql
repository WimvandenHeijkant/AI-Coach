-- A conversation under a message of the coach: what the athlete answered, and what the coach said back.
CREATE TABLE "CoachReplies" (
  id             BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  "messageId"    BIGINT NOT NULL REFERENCES "CoachMessages" (id) ON DELETE CASCADE,
  role           TEXT NOT NULL CHECK (role IN ('athlete', 'coach')),
  text           TEXT NOT NULL,
  workout        JSONB,                 -- coach: a proposed workout, as create_garmin_workout takes it
  "workoutId"    BIGINT REFERENCES "CoachWorkouts" (id) ON DELETE SET NULL,   -- once the athlete put it in Garmin
  notes          JSONB NOT NULL DEFAULT '[]',   -- coach: ids of the notes it saved or updated
  model          TEXT,
  "inputTokens"  INTEGER NOT NULL DEFAULT 0,
  "outputTokens" INTEGER NOT NULL DEFAULT 0,
  "createdAt"    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX ON "CoachReplies" ("messageId");
