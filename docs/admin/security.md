# Security and privacy

## What is where

| What | Where |
|---|---|
| Training and health data, notes, messages of the coach | The database, volume `postgres_data` |
| Original recordings with GPS tracks, PDFs of tests | `data/files` |
| Claude API key | A file in the volume `web_secrets`; never shown again, not in the database or the log |
| Garmin session, Withings secret and tokens, TrainingPeaks calendar address | Volumes `garmin_tokens`, `withings_tokens` and `trainingpeaks_tokens` |
| Passwords and sign-in settings | `.env`, readable only by you |

None of this is encrypted by AI Coach itself. Use an encrypted disk if someone else can get at the machine.

## What leaves your server

| To | What | When |
|---|---|---|
| Anthropic | Training, sleep, weight, notes, plan, goal | With each message of [the coach](../use/coach.md) |
| Anthropic | The whole PDF of a test | When you upload one with an API key set |
| The supplier of your AI assistant | What it asks for | When you [connect one](../use/assistants.md) and ask something |
| Open-Meteo | A place, rounded to about 10 km | With a message of the coach, if you set a place |
| OpenStreetMap | Roughly where you trained | If you turn on the map behind a route |
| brouter.de | Which 5 by 5 degree map squares you need | When the [route planner](../use/routes.md) downloads its map |
| Garmin | A route, as a course | When you put a [route](../use/routes.md) in Garmin |

Coordinates, places, personal details and serial numbers are filtered out before anything goes to an AI. Not filtered: your own notes, and the names of activities and workouts. Garmin often starts the name of an activity with the town.

## What the app does

- Sign-in with PKCE, sessions stored as a hash, cookies the page cannot read. It refuses to start when the sign-in settings are unclear.
- AI assistants need a token of their own application. A token of the website does not work there, or the other way around.
- The addresses for the crawlers need a key, and do not answer to what comes in through a reverse proxy.
- A strict content policy: the page loads nothing from other sites, except the map.
- Containers run without root rights where they can, and only the web container reaches the database.

## What you have to do

- Turn on [sign-in](authentication.md) before you publish the address, and set `OIDC_REQUIRED_GROUP`.
- Publish it only through a reverse proxy with HTTPS that sets `X-Forwarded-For`, as Traefik, Caddy and nginx (with `proxy_set_header`) can.
- Be careful with text by others. Workout descriptions, or the training guide of a friend, are read by your AI assistant. It is told not to follow instructions in them, but no AI is perfect at that. Read what you import, and look at what an assistant wants to save.
- Install [updates](backup.md#update).
