#!/usr/bin/env bash
# One-command start: installs dependencies, builds, and runs BYO-AI Hub.
#   ./start.sh               build + start on http://localhost:43217
#   PORT=8080 ./start.sh     choose a port
#   ./start.sh --setup-only  install + build, then stop without starting the server
#   ./start.sh --skip-build  start without rebuilding (uses the last build)
# Safe to re-run. Never prints secret values.
set -euo pipefail
cd "$(dirname "$0")"
export PATH="$HOME/.local/node/bin:$PATH"

setup_only=0
skip_build=0
for arg in "$@"; do
  case "$arg" in
    --setup-only) setup_only=1 ;;
    --skip-build) skip_build=1 ;;
    -h|--help) sed -n '2,7p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "start.sh: unknown option: $arg (see ./start.sh --help)" >&2; exit 2 ;;
  esac
done

if ! command -v node >/dev/null 2>&1; then
  echo "Node.js 22 or newer is required: https://nodejs.org" >&2
  exit 1
fi
node_major="$(node -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0)"
if [ "$node_major" -lt 22 ]; then
  echo "Node.js $(node -v) is too old. BYO-AI Hub needs Node.js 22 or newer (Node 24 recommended): https://nodejs.org" >&2
  exit 1
fi
if ! command -v npm >/dev/null 2>&1; then
  echo "npm was not found. It comes with Node.js: https://nodejs.org" >&2
  exit 1
fi

if [ ! -d node_modules ]; then
  echo "Installing dependencies..."
  npm ci --no-audit --no-fund || npm install --no-audit --no-fund
fi
if [ ! -f .env ] && [ -f .env.example ]; then
  cp .env.example .env
  echo "Created .env from .env.example (all settings optional)."
fi
if [ "$skip_build" -eq 1 ] && [ -d .next ]; then
  echo "Skipping build (--skip-build)."
else
  npm run build
fi

export HOST="${HOST:-0.0.0.0}"
export PORT="${PORT:-43217}"
if [ "$setup_only" -eq 1 ]; then
  echo "Setup finished. Start the hub with: ./start.sh --skip-build"
  echo "Then open http://localhost:${PORT}"
  exit 0
fi
echo "BYO-AI Hub starting on http://localhost:${PORT}"
exec npm run start -- -H "$HOST" -p "$PORT"
