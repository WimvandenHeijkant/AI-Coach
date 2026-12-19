-- The goal and training philosophy of the athlete, in Markdown. Every save is a new version: the latest
-- counts, and an empty text means that it was removed.
CREATE TABLE "TrainingGuides" (
  id          BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  text        TEXT NOT NULL,
  "createdBy" TEXT NOT NULL,
  "createdAt" TIMESTAMPTZ NOT NULL DEFAULT now()
);
