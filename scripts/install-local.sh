#!/bin/sh
set -eu

script_dir=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
project_dir=$(dirname -- "$script_dir")
cd "$project_dir"

command -v node >/dev/null 2>&1 || { echo "Falta Node.js 24+." >&2; exit 1; }
command -v pnpm >/dev/null 2>&1 || { echo "Falta pnpm 9." >&2; exit 1; }
command -v docker >/dev/null 2>&1 || { echo "Falta Docker con Compose v2." >&2; exit 1; }
docker compose version >/dev/null

node -e 'if (Number(process.versions.node.split(".")[0]) < 24) process.exit(1)'
pnpm install --frozen-lockfile
if [ ! -f .env.local ]; then pnpm local:init; fi
pnpm local:doctor
docker compose --env-file .env.local up -d --build

echo "Aplicacion disponible localmente. Revisa pnpm dev:logs si algun servicio no inicia."
