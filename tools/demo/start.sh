#!/usr/bin/env bash
# Starts a separate AI Coach with a made-up athlete, on http://localhost:3010. Your own data is not touched.
#   tools/demo/start.sh          start (and fill it, the first time)
#   tools/demo/start.sh down     stop it and throw the demo data away
set -euo pipefail
cd "$(dirname "$0")/../.."
# Values here go before those in .env, so nothing of a real setup is used.
export COMPOSE_PROJECT_NAME=ai-coach-demo WEB_PORT="${DEMO_PORT:-3010}" POSTGRES_PORT="${DEMO_POSTGRES_PORT:-5434}"
export POSTGRES_PASSWORD=demo CRAWLER_API_KEY=demo-only-on-this-machine FILES_PATH=demo_files
export AUTH_ENABLED=false OIDC_ISSUER= OIDC_CLIENT_ID= OIDC_CLIENT_SECRET= OIDC_REQUIRED_GROUP= PUBLIC_BASE_URL= MCP_OIDC_ISSUER= MCP_OIDC_CLIENT_ID=
export DEMO_URL="http://localhost:$WEB_PORT"
compose=(docker compose -f docker-compose.yml -f tools/demo/compose.yml)
if [ "${1:-}" = down ]; then exec "${compose[@]}" down --volumes; fi
"${compose[@]}" up -d --build --wait postgres web brouter maps
if ! python3 tools/demo/load.py; then echo "Nothing was loaded; see the message above."; fi
echo "Open $DEMO_URL"
