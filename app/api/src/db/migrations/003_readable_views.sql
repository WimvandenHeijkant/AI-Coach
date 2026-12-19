-- Readable views on the raw data. They hold no data of their own, so they can
-- be changed at any time without fetching anything again.

-- The number at a path, or NULL when it is missing or not a number.
CREATE FUNCTION json_number(doc JSONB, VARIADIC path TEXT[]) RETURNS NUMERIC
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT CASE WHEN jsonb_typeof(doc #> path) = 'number' THEN (doc #>> path)::numeric END
$$;

CREATE VIEW "Activities" AS
SELECT source, key AS id, day,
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
       json_number(payload, 'calories')              AS calories
FROM "RawRecords" WHERE source = 'garmin' AND kind = 'activity' AND status = 'ok';

CREATE VIEW "DailyValues" AS
SELECT d.source, d.day,
       json_number(d.payload, 'totalSteps')                                 AS steps,
       json_number(d.payload, 'restingHeartRate')                           AS "restingHeartRate",
       json_number(h.payload, 'hrvSummary', 'lastNightAvg')                 AS hrv,
       json_number(s.payload, 'dailySleepDTO', 'sleepTimeSeconds')          AS "sleepSeconds",
       json_number(s.payload, 'dailySleepDTO', 'sleepScores', 'overall', 'value') AS "sleepScore",
       json_number(d.payload, 'averageStressLevel')                         AS stress,
       json_number(d.payload, 'bodyBatteryHighestValue')                    AS "bodyBatteryHigh",
       json_number(d.payload, 'bodyBatteryLowestValue')                     AS "bodyBatteryLow",
       json_number(d.payload, 'moderateIntensityMinutes')                   AS "moderateMinutes",
       json_number(d.payload, 'vigorousIntensityMinutes')                   AS "vigorousMinutes"
FROM "RawRecords" d
LEFT JOIN "RawRecords" s ON s.source = d.source AND s.kind = 'sleep' AND s.key = d.key
LEFT JOIN "RawRecords" h ON h.source = d.source AND h.kind = 'hrv' AND h.key = d.key
WHERE d.source = 'garmin' AND d.kind = 'daily_summary' AND d.status = 'ok';
