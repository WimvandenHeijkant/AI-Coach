-- The athlete's own choice: was this training, or movement that happened to be
-- recorded? Without a row here the proposal in src/classify.js counts.
CREATE TABLE "ActivityLabels" (
  source       TEXT NOT NULL REFERENCES "Sources"(id),
  "activityId" TEXT NOT NULL,
  label        TEXT NOT NULL CHECK (label IN ('training', 'movement')),
  "setBy"      TEXT NOT NULL,
  "setAt"      TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (source, "activityId")
);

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
       json_number(payload, 'avgPower')              AS "averagePower",
       json_number(payload, 'normPower')             AS "normalizedPower",
       json_number(payload, 'activityTrainingLoad')  AS "trainingLoad",
       json_number(payload, 'calories')              AS calories,
       payload->>'workoutId'                         AS "workoutId",
       COALESCE(json_number(payload, 'hrTimeInZone_2'), 0) + COALESCE(json_number(payload, 'hrTimeInZone_3'), 0)
         + COALESCE(json_number(payload, 'hrTimeInZone_4'), 0) + COALESCE(json_number(payload, 'hrTimeInZone_5'), 0) AS "aboveZone1Seconds",
       l.label, l."setBy" AS "labelBy"
FROM "RawRecords" r
LEFT JOIN "ActivityLabels" l ON l.source = r.source AND l."activityId" = r.key
WHERE r.source = 'garmin' AND r.kind = 'activity' AND r.status = 'ok';
