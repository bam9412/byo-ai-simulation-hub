#!/usr/bin/env bash
# One-command start: installs dependencies, builds, and runs BYO-AI Hub.
#   ./start.sh            build + start on http://localhost:43217
#   PORT=8080 ./start.sh  choose a port
set -euo pipefail
cd "$(dirname "$0")"
export PATH="$HOME/.local/node/bin:$PATH"
if ! command -v node >/dev/null 2>&1; then
  echo "Node.js 22 or newer is required: https://nodejs.org" >&2
  exit 1
fi
if [ ! -d node_modules ]; then
  npm ci --no-audit --no-fund || npm install --no-audit --no-fund
fi
if [ ! -f .env ] && [ -f .env.example ]; then
  cp .env.example .env
fi
npm run build
export HOST="${HOST:-0.0.0.0}"
export PORT="${PORT:-43217}"
echo "BYO-AI Hub starting on http://localhost:${PORT}"
exec npm run start -- -H "$HOST" -p "$PORT"
