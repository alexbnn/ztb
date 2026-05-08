#!/usr/bin/env bash
# Ensure host files referenced by docker-compose bind mounts exist before `docker compose up`.
set -euo pipefail

cd "$(dirname "$0")/.."

if [[ ! -f .env ]]; then
  if [[ -f .env.example ]]; then
    cp .env.example .env
    echo "Created .env from .env.example — edit it with your tenant details."
  else
    : > .env
    echo "Created empty .env"
  fi
fi

mkdir -p data vlans
[[ -f sites.csv ]] || : > sites.csv

echo "Ready. Run: docker compose up -d --build"
