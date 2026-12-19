# AI Coach

A local copy of your own training and health data, as the base for a custom UI and an MCP server.
Garmin and Withings, together with your own notes, in one database.

## How it works

Same shape as [Identity Atlas](https://github.com/Fortigi/IdentityAtlas):

| Container | What it does |
|---|---|
| `postgres` | The database |
| `web` | Node.js API and React GUI. Owns the database and runs the migrations. Also the MCP server |
| `garmin-worker` | Python crawler. Reads Garmin Connect and stores everything through the API |
| `withings-worker` | Python crawler for weight and body composition, with the official Withings API |

Every answer from Garmin is stored unchanged in `RawRecords`. Original activity files, including the
GPS track, are in `data/files/garmin/activity_file/`. Nothing is ever written to Garmin.

## Start

```bash
./setup.sh                    # once: creates .env and the data folder
docker compose up -d --build
```

Open the GUI on port 3001 and go to **Crawlers → Garmin Connect → Connect**. In code-server the address is
`https://<code-server address>/proxy/3001/`, with the slash at the end. Your Garmin password is used once and not stored.

The first sync goes back through your whole history, newest first, and can take many hours because requests are
spaced out. It continues by itself after a restart. Schedule, start of the history and what to fetch are under **Settings**.

## Withings

Withings needs an application of your own, which is free. **Crawlers → Withings → Connect** shows the steps and
asks for its client ID and secret (or set `WITHINGS_CLIENT_ID` and `WITHINGS_CLIENT_SECRET` in `.env`). `PUBLIC_BASE_URL` must be set,
because Withings sends you back there. The secret and the tokens stay in the `withings_tokens` volume. Only measurements, devices and goals are read; activity and sleep come from Garmin.
Withings accounts made after 12 October 2026 may need Withings+ to share data. A weigh-in that you delete at Withings stays here.

## Sign-in

Off by default: whoever can open the GUI can see everything. To use Authentik or another OpenID Connect provider,
follow the steps on the **Authentication** page. The settings are in `.env`, so they cannot be changed from the web:

| Setting | Meaning |
|---|---|
| `AUTH_ENABLED` | `true` to require sign-in |
| `OIDC_ISSUER` | For Authentik `https://<address>/application/o/<slug>/` |
| `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET` | From the provider |
| `PUBLIC_BASE_URL` | The address people open, for example `https://coach.example.com/` |
| `OIDC_REQUIRED_GROUP` | Optional: only let members of this group in |

## Training or movement

Not everything a watch records is training. `app/api/src/classify.js` proposes for each activity whether it was training or
movement (a ride with the children, a walk), from the sport, whether it was started from a workout, the time above heart
rate zone 1 and the load. Statistics keep the two apart. Your own choice, on the page or through an assistant, always wins
and is kept in `"ActivityLabels"`.

## Changes to the plan

The plan comes from TrainingPeaks through Garmin. If you do something else, tell your assistant: it can move or skip a
workout, mark one as done without a recording, or add something of your own, such as a sauna, with a short note. These
changes are laid over the plan (`"PlanChanges"`, `"PlanItems"`) and never sent to Garmin. If Garmin moves the same workout
later, Garmin wins. You can undo them on the dashboard, under Planned and done.

## Optional tabs

**AI assistants** and **Authentication** are hidden. Turn them on in the settings menu at the top right; it is kept per person.

## AI assistants (MCP)

Claude, ChatGPT and other assistants can read the data through an MCP server at `<PUBLIC_BASE_URL>/mcp`. It is off until
both settings below are in `.env`, and it needs sign-in. The **AI assistants** page has the steps and shows every call.

| Setting | Meaning |
|---|---|
| `MCP_OIDC_ISSUER` | The issuer of a second client at your provider, for Authentik `https://<address>/application/o/<slug>/` |
| `MCP_OIDC_CLIENT_ID` | The ID of that client. Not the same one as the GUI uses |

Assistants can read the data, save notes (how you feel, why training went differently, when to ask again) and record changes to the plan. They
cannot change measured data or delete anything. Notes are in the `"Notes"` table. GPS coordinates, personal details and device numbers are left out (`app/api/src/mcp/private.js`); the rest of what
an assistant reads goes to its supplier. `OIDC_REQUIRED_GROUP` applies here too.

## Good to know

- Garmin has no official API for personal use. This uses the unofficial
  [python-garminconnect](https://github.com/cyberjunky/python-garminconnect), which can break when Garmin changes something.
- Not fetched: golf and menstrual cycle data. Add a line in
  `tools/crawlers/garmin/garmin_crawler/kinds.py` to fetch more.
- The ports only listen on this machine. Turn sign-in on before publishing the GUI.
- **Back up** the `ai-coach_postgres_data` volume, `data/files` and `.env`. None of them are in git.

## Tests

```bash
cd tools/crawlers/garmin
python3 -m venv .venv && .venv/bin/pip install -r requirements.txt pytest
.venv/bin/python -m pytest tests   # the same in tools/crawlers/withings
cd ../../../app/api && node --test   # Node 24
```
