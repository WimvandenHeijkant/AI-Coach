# Backup and updates

## What to keep

| What | If you lose it |
|---|---|
| The database | Garmin can be synced again. Notes, goal, plan changes, tests and earlier plans are gone |
| `data/files` | Recordings can be synced again, PDFs of tests are gone |
| `.env` | You set up passwords and sign-in again |

The volumes with the Claude key and the Garmin and Withings sessions do not need a backup: you can sign in again.

## Make a backup

```bash
docker compose exec -T postgres pg_dump -U ai_coach -Fc ai_coach > ai-coach.dump
tar czf ai-coach-files.tgz data/files .env
```

Keep both on another machine. They hold your health data and passwords, so keep them somewhere safe.

## Put it back

This replaces everything in the current database.

```bash
tar xzf ai-coach-files.tgz
docker compose up -d postgres
docker compose stop web garmin-worker withings-worker
docker compose exec -T postgres dropdb -U ai_coach --force --if-exists --maintenance-db postgres ai_coach
docker compose exec -T postgres createdb -U ai_coach --maintenance-db postgres ai_coach
docker compose exec -T postgres pg_restore -U ai_coach -d ai_coach < ai-coach.dump
docker compose up -d
```

## Update

Make a backup first. Then:

```bash
git pull
docker compose up -d --build
```

The database is changed by itself when the new version starts. There is no way back to an older version without the backup.
