# Settings

Most settings are in the app. These are in `.env`, next to `docker-compose.yml`. Apply a change with `docker compose up -d`.

| Setting | Default | Meaning |
|---|---|---|
| `POSTGRES_PASSWORD` | made by `setup.sh` | Password of the database. Changing it here later does not change it in the database |
| `CRAWLER_API_KEY` | made by `setup.sh` | The key the crawlers use |
| `AUTH_ENABLED` | off | `true` or `false`; required once one of the four settings below is there |
| `OIDC_ISSUER`, `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET` | | Your [identity provider](authentication.md) |
| `PUBLIC_BASE_URL` | | The address people open, such as `https://coach.example.com/` |
| `OIDC_REQUIRED_GROUP` | | Let only members of this group in |
| `MCP_OIDC_ISSUER`, `MCP_OIDC_CLIENT_ID` | | The second application, for [AI assistants](../use/assistants.md) |
| `WITHINGS_CLIENT_ID`, `WITHINGS_CLIENT_SECRET` | | Usually entered in the app instead |
| `TZ` | `Europe/Amsterdam` | Your time zone. It decides when a day starts |
| `WEB_PORT`, `POSTGRES_PORT` | `3001`, `5432` | Ports on the machine itself |
| `FILES_PATH` | `./data/files` | Where recordings and test PDFs are kept |
| `REQUEST_INTERVAL_SECONDS` | `1.0` | Pause between requests to Garmin. Lower is asking for trouble |

The Claude API key is entered in the app and is not in `.env`.
