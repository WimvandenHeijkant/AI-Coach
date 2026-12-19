-- The coach: short messages written by Claude. The API key is not here but in a file of its own (src/claude.js).
CREATE TABLE "CoachSettings" (
  "oneRow"  BOOLEAN PRIMARY KEY DEFAULT true CHECK ("oneRow"),  -- one row
  automatic BOOLEAN NOT NULL DEFAULT true,
  language  TEXT NOT NULL DEFAULT 'nl' CHECK (language IN ('nl', 'en')),
  place     JSONB                                            -- { name, latitude, longitude }, rounded; for the weather
);
INSERT INTO "CoachSettings" DEFAULT VALUES;

CREATE TABLE "CoachMessages" (
  id             BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  day            DATE NOT NULL,
  kind           TEXT NOT NULL CHECK (kind IN ('morning', 'before', 'after')),
  about          TEXT,                  -- before: the planned workout; after: the activity
  verdict        TEXT NOT NULL,
  title          TEXT NOT NULL,
  text           TEXT NOT NULL,
  tips           JSONB NOT NULL DEFAULT '[]',
  model          TEXT NOT NULL,
  "inputTokens"  INTEGER NOT NULL DEFAULT 0,
  "outputTokens" INTEGER NOT NULL DEFAULT 0,
  "createdAt"    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX ON "CoachMessages" (day);
CREATE INDEX ON "CoachMessages" (about) WHERE about IS NOT NULL;

-- Tests by a professional, such as a lactate test. The values are read from the PDF by Claude and
-- count only once the athlete has checked them. The PDF itself is in FILES_DIR/tests.
CREATE TABLE "LabTests" (
  id             BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  day            DATE,
  status         TEXT NOT NULL CHECK (status IN ('reading', 'review', 'confirmed')),
  "fileName"     TEXT NOT NULL,
  result         JSONB,                 -- see testResult in src/labTests.js
  problem        TEXT,
  "inputTokens"  INTEGER NOT NULL DEFAULT 0,
  "outputTokens" INTEGER NOT NULL DEFAULT 0,
  "createdAt"    TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK (status <> 'confirmed' OR (day IS NOT NULL AND result IS NOT NULL))
);

-- A power meter that is off: what to add to its values, in percent. The raw data stays as Garmin sent it.
CREATE TABLE "PowerMeters" (
  serial      TEXT PRIMARY KEY,
  name        TEXT,
  percent     NUMERIC NOT NULL DEFAULT 0 CHECK (percent BETWEEN -50 AND 50),
  "updatedAt" TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- The serial number of the power meter that was used.
CREATE FUNCTION power_meter(src TEXT, activity TEXT) RETURNS TEXT
LANGUAGE sql STABLE AS $$
  SELECT s->>'serialNumber' FROM "RawRecords" r
  CROSS JOIN LATERAL jsonb_array_elements(CASE WHEN jsonb_typeof(r.payload#>'{metadataDTO,sensors}') = 'array' THEN r.payload#>'{metadataDTO,sensors}' ELSE '[]' END) s
  WHERE r.source = src AND r.kind = 'activity_detail' AND r.key = activity AND r.status = 'ok'
    AND s->>'antplusDeviceType' = 'BIKE_POWER' AND s->>'serialNumber' IS NOT NULL LIMIT 1
$$;

CREATE OR REPLACE VIEW "Activities" AS
SELECT r.source, r.key AS id, r.day,
       payload->>'startTimeLocal'                    AS "startTime",
       payload->>'activityName'                      AS name,
       payload#>>'{activityType,typeKey}'            AS type,
       json_number(payload, 'distance') / 1000       AS "distanceKm",
       json_number(payload, 'duration')              AS "durationSeconds",
       json_number(payload, 'elevationGain')         AS "elevationGain",
       json_number(payload, 'averageHR')             AS "averageHeartRate",
       json_number(payload, 'maxHR')                 AS "maxHeartRate",
       COALESCE(round(json_number(payload, 'avgPower') * p.factor), json_number(payload, 'avgPower'))   AS "averagePower",
       COALESCE(round(json_number(payload, 'normPower') * p.factor), json_number(payload, 'normPower')) AS "normalizedPower",
       json_number(payload, 'activityTrainingLoad')  AS "trainingLoad",
       json_number(payload, 'calories')              AS calories,
       payload->>'workoutId'                         AS "workoutId",
       COALESCE(json_number(payload, 'hrTimeInZone_2'), 0) + COALESCE(json_number(payload, 'hrTimeInZone_3'), 0)
         + COALESCE(json_number(payload, 'hrTimeInZone_4'), 0) + COALESCE(json_number(payload, 'hrTimeInZone_5'), 0) AS "aboveZone1Seconds",
       l.label, l."setBy" AS "labelBy"
FROM "RawRecords" r
LEFT JOIN "ActivityLabels" l ON l.source = r.source AND l."activityId" = r.key
LEFT JOIN LATERAL (SELECT 1 + m.percent / 100 AS factor FROM "PowerMeters" m
                   WHERE m.percent <> 0 AND json_number(r.payload, 'avgPower') IS NOT NULL AND m.serial = power_meter(r.source, r.key)) p ON true
WHERE r.source = 'garmin' AND r.kind = 'activity' AND r.status = 'ok';
