# AI Coach

A local copy of your own training and health data, as the base for a custom UI and an MCP server.
Garmin comes first; Withings and personal notes will follow in the same database.

## How it works

Same shape as [Identity Atlas](https://github.com/Fortigi/IdentityAtlas):

| Container | What it does |
|---|---|
| `postgres` | The database |
| `web` | Node.js API. Owns the database and runs the migrations. UI and MCP server will be added here |
| `garmin-worker` | Python crawler. Reads Garmin Connect and stores everything through the API |

Every answer from Garmin is stored unchanged in `RawRecords`. Original activity files, including the
GPS track, are in `data/files/garmin/activity_file/`. Nothing is ever written to Garmin.

## Start

```bash
./setup.sh                                    # once: creates .env and the data folder
docker compose up -d --build
docker compose run --rm garmin-worker login   # once: your password is not stored
```

The worker then syncs every 6 hours. The first sync goes back through your whole history, newest first,
and can take many hours because requests are spaced out. It continues by itself after a restart.

```bash
docker compose run --rm garmin-worker status  # what is stored, and how the syncs are doing
docker compose logs -f garmin-worker
```

## Good to know

- Garmin has no official API for personal use. This uses the unofficial
  [python-garminconnect](https://github.com/cyberjunky/python-garminconnect), which can break when Garmin changes something.
- Not fetched: the food log, golf and menstrual cycle data. Add a line in
  `tools/crawlers/garmin/garmin_crawler/kinds.py` to fetch more.
- The ports only listen on this machine. There is no user sign-in yet, so do not publish them.
- **Back up** the `ai-coach_postgres_data` volume, `data/files` and `.env`. None of them are in git.

## Tests

```bash
cd tools/crawlers/garmin
python3 -m venv .venv && .venv/bin/pip install -r requirements.txt pytest
.venv/bin/python -m pytest tests
```
