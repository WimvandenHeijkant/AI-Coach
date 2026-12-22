# How it works

```mermaid
flowchart LR
  garmin[Garmin Connect] --> gw[garmin-worker]
  withings[Withings] --> ww[withings-worker]
  tp[TrainingPeaks calendar] --> tw[trainingpeaks-worker]
  osm[brouter.de maps] --> maps
  subgraph server [Your server]
    gw -->|API key| web[web: API, GUI, MCP server]
    ww -->|API key| web
    tw -->|API key| web
    maps -->|API key| web
    web --> db[(postgres)]
    web --> files[data/files]
    web -->|routing network| brouter
    maps --> mapdata[(map_data)]
    mapdata --> brouter
  end
  browser[Browser] -->|sign-in| web
  assistant[ChatGPT or Claude] -->|MCP, own token| web
  web -->|coach, PDFs| claude[Claude API]
```

| Container | What it does |
|---|---|
| `postgres` | The database |
| `web` | Node.js API and React GUI. Owns the database and runs the migrations. Also the MCP server and the coach |
| `garmin-worker` | Python. Reads Garmin Connect |
| `withings-worker` | Python. Reads the Withings API |
| `trainingpeaks-worker` | Python. Reads the calendar feed of TrainingPeaks |
| `brouter` | [BRouter](https://github.com/abrensch/brouter), the route planner. On the `routing` network only, without internet |
| `maps` | Python. Downloads the map squares of BRouter that `web` asks for, into the `map_data` volume |

The [portable version](../portable.md) is the same code without containers. `app/portable/main.js` starts `web` and the three crawlers from one
folder, with [PGlite](https://pglite.dev) (PostgreSQL inside the Node.js process) as the database.

## Choices behind it

- **Raw first.** Every answer of a source is stored unchanged. Tables and views for reading are derived from it, so a new idea never needs a new download.
- **Crawlers have no access to the database.** They only know the API, which makes it easy to add one.
- **An empty or failed answer never replaces data** that is already there.
- **Measured data is never changed.** Your label, a plan change or a power correction is laid over it, and can be undone.
- **Garmin is read, with three exceptions, all after the user agreed.** A workout that an assistant made goes to the Garmin calendar through the crawler; only those can be removed again (`coachWorkouts.js`). A planned workout can be moved to another day there (`garminMoves.js`). And a planned route becomes a course (`maps/store.js`). The crawler picks them up as chores.
- **Proposals, not decisions.** Training or movement, values from a PDF, a correction: the app proposes, you decide.
- **One filter for every AI.** The coach reads through the same tools as an outside assistant, so what is private is left out in one place.

## Where to find what

```text
app/api/src/
  auth/          sign-in and sessions
  crawlers/      settings and sign-in of the crawlers
  db/migrations/ the database, in numbered steps
  mcp/           tools for AI assistants; private.js decides what is left out
  routes/        the addresses of the API
  coach.js       what the coach is told, and when it writes
  planning.js    matches planned with done
  coachWorkouts.js  workouts made by an assistant, for the Garmin calendar
  garminMoves.js    moving a planned workout in Garmin
  trainingPeaks.js  the TrainingPeaks calendar laid over the plan
  maps/          roads of activities (analyze.js), BRouter (brouter.js), stretches and routes (store.js)
  execution.js   compares the steps of a workout with the laps
  classify.js    training or movement
  power.js       power meters and their correction
app/ui/src/      the GUI
app/portable/    starts it all without Docker
tools/portable/  builds and tests the portable version
tools/crawlers/  garmin, withings and trainingpeaks
tools/brouter/   the route planner and its profiles
tools/maps/      downloads the map squares
tools/demo/      the made-up athlete
```
