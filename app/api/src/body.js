// Weight and body composition, for the GUI and the MCP server.
import * as db from './db/connection.js';

// One weigh-in per day: the first, because mornings compare best.
export const weighIns = async (from, to) => (await db.query(
  `SELECT DISTINCT ON (b.day) b.day::text AS day, "weightKg"::float, "fatPercent"::float, "muscleMassKg"::float
   FROM "BodyMeasurements" b WHERE "weightKg" IS NOT NULL AND b.day BETWEEN $1 AND $2 ORDER BY b.day, "measuredAt"`, [from, to])).rows;

export const bodyMeasurements = async (from, to, limit) => (await db.query(
  `SELECT b.day::text AS day, "measuredAt", "weightKg"::float, "fatPercent"::float, "fatMassKg"::float, "fatFreeMassKg"::float, "muscleMassKg"::float,
          "waterKg"::float, "boneMassKg"::float, "visceralFat"::float, "heartRate"::float AS "heartRateBpm", systolic::float, diastolic::float
   FROM "BodyMeasurements" b WHERE b.day BETWEEN $1 AND $2 ORDER BY "measuredAt" DESC LIMIT $3`, [from, to, limit])).rows;
