-- One measurement from a Withings group: value 72400 with unit -3 is 72.4.
CREATE FUNCTION withings_measure(doc JSONB, wanted INT) RETURNS NUMERIC
LANGUAGE sql IMMUTABLE PARALLEL SAFE AS $$
  SELECT round((m->>'value')::numeric * power(10::numeric, (m->>'unit')::int), 3)
  FROM jsonb_array_elements(CASE WHEN jsonb_typeof(doc->'measures') = 'array' THEN doc->'measures' ELSE '[]' END) m
  WHERE (m->>'type')::int = wanted LIMIT 1
$$;

-- Weigh-ins and blood pressure. Left out: targets (category 2), what may be somebody else on the
-- same scale (attrib 1), and what was typed in when the account was made (attrib 4).
CREATE VIEW "BodyMeasurements" AS
SELECT source, key AS id, day, to_timestamp(json_number(payload, 'date')::float8) AS "measuredAt",
       withings_measure(payload, 1)   AS "weightKg",
       withings_measure(payload, 6)   AS "fatPercent",
       withings_measure(payload, 8)   AS "fatMassKg",
       withings_measure(payload, 5)   AS "fatFreeMassKg",
       withings_measure(payload, 76)  AS "muscleMassKg",
       withings_measure(payload, 77)  AS "waterKg",
       withings_measure(payload, 88)  AS "boneMassKg",
       withings_measure(payload, 170) AS "visceralFat",
       withings_measure(payload, 11)  AS "heartRate",
       withings_measure(payload, 10)  AS "systolic",
       withings_measure(payload, 9)   AS "diastolic"
FROM "RawRecords"
WHERE source = 'withings' AND kind = 'measurement' AND status = 'ok'
  AND payload->>'category' IS DISTINCT FROM '2' AND COALESCE(payload->>'attrib', '0') NOT IN ('1', '4');
