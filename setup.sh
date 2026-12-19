#!/usr/bin/env bash
# Creates .env with generated secrets and the data folder. Safe to run again.
set -euo pipefail
cd "$(dirname "$0")"
mkdir -p data/files
if [ ! -f .env ]; then
  umask 077
  printf 'POSTGRES_PASSWORD=%s\nCRAWLER_API_KEY=%s\n' "$(openssl rand -hex 24)" "$(openssl rand -hex 32)" > .env
  echo "Created .env"
else
  echo ".env already exists, left unchanged"
fi
