# Data model

## Raw data

`"RawRecords"` has one row per thing that was fetched, with the answer unchanged in `payload`.

| Column | Meaning |
|---|---|
| `source`, `kind`, `key` | Together the identity, such as `garmin`, `sleep`, `2026-12-19` |
| `day` | The local day it belongs to |
| `status` | `ok`, `empty` or `error` |
| `payload` | The answer, as JSON |

Original recordings are files in `data/files/garmin/activity_file/`.

## Views to read from

| View | One row per |
|---|---|
| `"Activities"` | Activity: distance, time, heart rate, power (corrected), load |
| `"DailyValues"` | Day: steps, resting heart rate, HRV, sleep, stress, Body Battery |
| `"BodyMeasurements"` | Weigh-in |

## What you add

| Table | Holds |
|---|---|
| `"Notes"` | Notes, with later answers and the day to ask again |
| `"TrainingGuides"` | Versions of goal and philosophy |
| `"PlanChanges"`, `"PlanItems"` | Changes to the plan, and things you added |
| `"ActivityLabels"` | Your choice between training and movement |
| `"LabTests"`, `"PowerMeters"` | Professional tests, corrections |

The rest is for the app itself: `"Crawlers"`, `"SyncRuns"`, `"Sessions"`, `"Preferences"`, `"CoachSettings"`, `"CoachMessages"`, `"McpCalls"`.

## Look for yourself

```bash
docker compose exec postgres psql -U ai_coach
```

```sql
SELECT date_trunc('month', day)::date AS month, round(sum("distanceKm")) AS km
FROM "Activities" WHERE type = 'running' GROUP BY 1 ORDER BY 1 DESC;
```

Names have capitals, so they need double quotes.
