# Working on the code

## Run and test

```bash
tools/demo/start.sh                          # try a change with demo data
cd app/api && npm ci && node --test          # API, Node 24
```

```bash
cd tools/crawlers/garmin                     # the same in tools/crawlers/withings
python3 -m venv .venv && .venv/bin/pip install -r requirements.txt pytest
.venv/bin/python -m pytest tests
```

Never put real data in a test, a screenshot or an issue. `data/` and `.env` are not in git; keep it that way.

## Add a kind of Garmin data

1. Add a line in `tools/crawlers/garmin/garmin_crawler/kinds.py`.
2. Name it in a group in `crawler.json`, so it can be turned on and off.

It is stored and available to AI assistants from the next sync on. Does it hold a place or something personal? Then add it to `app/api/src/mcp/private.js`.

## Change the database

Add a file with the next number in `app/api/src/db/migrations/`. It runs once, when `web` starts. Never change a migration that is already in use.

## Add a source

Copy the shape of `tools/crawlers/withings`: a manifest (`crawler.json`), and a worker that registers, asks for work and sends records to the API. The GUI builds its settings page from the manifest.

## The portable version

```bash
tools/portable/build.sh linux                # or windows, or mac; the result is in dist/
dist/ai-coach-linux/runtime/node/node tools/portable/test.mjs dist/ai-coach-linux
```

On GitHub, a tag such as `v1.0.0` builds all three, tests each on its own system and puts them in a release. The versions of Node.js and
Python are at the top of `build.sh`, with their checksums. PGlite stays at one exact version: a newer PostgreSQL in it cannot read existing data.

## This documentation

The pages are in `docs/`. To see them as a website: `pip install -r docs/requirements.txt && mkdocs serve`. Take screenshots from the demo.
