# AI Coach

> Your own copy of your training and health data, with a coach that reads it.

AI Coach copies everything from Garmin Connect (weight from Withings, descriptions and comments from TrainingPeaks) to a database of your own. It shows what matters
today, compares what was planned with what you did, and writes a short piece of advice each day. ChatGPT and Claude can read
the same data through an MCP server, so you can simply ask about your training.

It is made for one person: you run it yourself, for yourself.

![The dashboard: advice of the coach, the next workout, training load in its optimal range, training status and the plan of the last days](docs/assets/screenshots/dashboard.png)

*All screenshots show a made-up athlete. The texts of the coach in them are examples.*

## The easy way: portable

No server and no Docker: download one file for Windows, Mac or Linux from the [releases](../../releases), unpack it and start it.
It runs only on that computer, and only while it is open. See [Portable version](docs/portable.md).

## Try it with Docker

You need Docker with Compose, and Python 3 for the demo data. This starts a separate copy with a made-up athlete; no Garmin account needed:

```bash
tools/demo/start.sh          # then open http://localhost:3010
tools/demo/start.sh down     # stop it and remove the demo data
```

## Use it with your own data, on a server

```bash
./setup.sh                   # once: creates .env with passwords, and the data folder
docker compose up -d --build
```

Open <http://localhost:3001> and go to **Crawlers → Garmin Connect → Connect**. The [quick start](docs/quickstart.md) has the details.

> **Sign-in is off until you turn it on.** The ports listen only on the machine itself. Set up [sign-in](docs/admin/authentication.md)
> before you make it reachable from anywhere else: this is your health data.

## What it does

| | |
|---|---|
| **[Dashboard](docs/use/dashboard.md)** | Load, recovery, sleep and plan at a glance, with a page behind every card |
| **[Planned and done](docs/use/planning.md)** | How much of each workout you did, and whether the intervals were as planned, also for the years in your TrainingPeaks export |
| **[The coach](docs/use/coach.md)** | A short message by Claude in the morning, before a workout and after it |
| **[AI assistants](docs/use/assistants.md)** | Ask ChatGPT or Claude about your training, let them save your notes, and make a workout that goes to your watch |
| **[Routes](docs/use/routes.md)** | The roads of each ride and run from OpenStreetMap, and a route that fits a workout, to your watch |
| **[Measurements](docs/use/measurements.md)** | Lactate tests from a PDF, and a correction for a power meter that is off |
| **Your data stays** | Every answer from Garmin is kept unchanged, with the original recordings |

![One activity: advice, route, each planned step against what was done, heart rate and pace](docs/assets/screenshots/activity.png)

## Documentation

- **Start**: [Quick start](docs/quickstart.md) · [Portable version](docs/portable.md)
- **Use**: [Dashboard](docs/use/dashboard.md) · [Planned and done](docs/use/planning.md) · [Routes](docs/use/routes.md) · [The coach](docs/use/coach.md) · [Notes, goal and philosophy](docs/use/notes.md) · [Measurements](docs/use/measurements.md) · [AI assistants](docs/use/assistants.md)
- **Run**: [Garmin, Withings, TrainingPeaks](docs/admin/sources.md) · [Sign-in](docs/admin/authentication.md) · [Settings](docs/admin/settings.md) · [Security and privacy](docs/admin/security.md) · [Backup and updates](docs/admin/backup.md)
- **Develop**: [How it works](docs/develop/architecture.md) · [Data model](docs/develop/data-model.md) · [Working on the code](docs/develop/contributing.md)

## Good to know

- Garmin has no official API for personal use. This uses the unofficial [python-garminconnect](https://github.com/cyberjunky/python-garminconnect),
  which can break when Garmin changes something. AI Coach writes to Garmin only two things, each after you agreed: a workout that
  your AI assistant made, which it can also take away again, and a planned workout moved to another day.
- The coach needs a Claude API key, which costs money per message. Everything else works without it.
- This is no medical device, and its advice is no diagnosis.

MIT licence. The set-up follows [Identity Atlas](https://github.com/Fortigi/IdentityAtlas). Not connected to or endorsed by Garmin, Withings, TrainingPeaks, Anthropic or OpenAI.
