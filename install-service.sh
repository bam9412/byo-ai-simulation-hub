#!/usr/bin/env bash
# install-service.sh - run BYO-AI Hub as a background service that starts on boot (Linux with systemd).
#
#   ./install-service.sh                 install, enable, and start the service (default port 43217)
#   ./install-service.sh --port 8080     use another port
#   ./install-service.sh --dry-run       show the service file and steps, change nothing
#   ./install-service.sh --no-build      do not install dependencies or build first
#   ./install-service.sh --status        show service status
#   ./install-service.sh --uninstall     stop and disable the service and remove its service file
#
# Uses a systemd USER service named byo-ai-hub-app.service and turns on lingering so it keeps
# running after logout and starts at boot. Safe to re-run. ./update.sh finds this service by its
# WorkingDirectory and restarts it after an update.
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd -P)"
cd "$here"
export PATH="$HOME/.local/node/bin:$PATH"

say()  { echo "install-service: $*"; }
warn() { echo "install-service: warning: $*" >&2; }
die()  { echo "install-service: error: $*" >&2; exit 1; }
usage() { sed -n '2,12p' "$0" | sed 's/^# \{0,1\}//'; }

unit_name="byo-ai-hub-app.service"
unit_dir="${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user"
unit_file="$unit_dir/$unit_name"
port=43217; dry=0; build=1; mode=install
while [ $# -gt 0 ]; do
  case "$1" in
    --port) [ $# -ge 2 ] || die "--port needs a value"; port=$2; shift ;;
    --dry-run) dry=1 ;;
    --no-build) build=0 ;;
    --status) mode=status ;;
    --uninstall) mode=uninstall ;;
    -h|--help) usage; exit 0 ;;
    *) echo "install-service: unknown option: $1" >&2; usage >&2; exit 2 ;;
  esac
  shift
done
[[ $port =~ ^[0-9]+$ ]] && [ "$port" -ge 1 ] && [ "$port" -le 65535 ] || die "--port must be a number from 1 to 65535"

have_systemd=0
if [ "$(uname -s)" = Linux ] && command -v systemctl >/dev/null 2>&1 && systemctl --user show-environment >/dev/null 2>&1; then
  have_systemd=1
fi

no_systemd_help() {
  cat <<EOF
install-service: systemd user services are not available here.
Background options for this system:
  - Docker:   docker compose up -d --build     (restarts automatically unless stopped)
  - macOS:    run the hub from a launchd agent, or keep a terminal open with ./start.sh
  - Any OS:   nohup ./start.sh > hub.log 2>&1 &   (runs until logout/reboot)
  - Termux:   use Termux:Boot, or keep the Termux session open
EOF
}

if [ "$mode" = status ]; then
  [ "$have_systemd" -eq 1 ] || { no_systemd_help; exit 1; }
  systemctl --user status "$unit_name" --no-pager || true
  exit 0
fi

if [ "$mode" = uninstall ]; then
  [ "$have_systemd" -eq 1 ] || { no_systemd_help; exit 1; }
  systemctl --user disable --now "$unit_name" 2>/dev/null || true
  rm -f "$unit_file"
  systemctl --user daemon-reload
  say "removed $unit_name. Your hub files and data are untouched."
  exit 0
fi

node_bin="$(command -v node || true)"
npm_bin="$(command -v npm || true)"

render_unit() {
  local node_dir
  node_dir="$(dirname "${node_bin:-/usr/bin/node}")"
  cat <<EOF
[Unit]
Description=BYO-AI Hub (self-hosted 3D hub)
After=network-online.target

[Service]
Type=simple
WorkingDirectory=$here
Environment=PATH=$node_dir:/usr/local/bin:/usr/bin:/bin
Environment=NODE_ENV=production
Environment=HOST=0.0.0.0
Environment=PORT=$port
ExecStart=${node_bin:-/usr/bin/node} server.mjs -H 0.0.0.0 -p $port
Restart=on-failure
RestartSec=3

[Install]
WantedBy=default.target
EOF
}

if [ "$dry" -eq 1 ]; then
  say "dry run: nothing will be installed or started"
  echo "--- $unit_file"
  render_unit
  say "would run: ./start.sh --setup-only (unless --no-build), then enable lingering, then:"
  say "  systemctl --user daemon-reload && systemctl --user enable --now $unit_name"
  [ "$have_systemd" -eq 1 ] || no_systemd_help
  exit 0
fi

if [ "$have_systemd" -eq 0 ]; then
  no_systemd_help
  exit 1
fi

[ -n "$node_bin" ] || die "Node.js not found. Install Node.js 22 or newer: https://nodejs.org"
node_major="$(node -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0)"
[ "$node_major" -ge 22 ] || die "Node.js $(node -v) is too old. BYO-AI Hub needs Node.js 22 or newer (Node 24 recommended)."
[ -n "$npm_bin" ] || die "npm not found (it comes with Node.js)."

case "$here" in *[[:space:]]*) die "the hub folder path contains spaces, which systemd service files cannot use here: $here" ;; esac

if [ "$build" -eq 1 ]; then
  if [ ! -d node_modules ] || [ ! -d .next ]; then
    say "installing dependencies and building"
    ./start.sh --setup-only || die "setup failed"
  else
    say "dependencies and build already present (run ./update.sh or npm run build to rebuild)"
  fi
fi
[ -f server.mjs ] || die "server.mjs not found in $here"

mkdir -p "$unit_dir"
new_unit="$(render_unit)"
if [ -f "$unit_file" ] && [ "$(cat "$unit_file")" = "$new_unit" ]; then
  say "$unit_file already up to date"
else
  if [ -f "$unit_file" ]; then
    cp -p "$unit_file" "$unit_file.bak-$(date +%Y%m%d-%H%M%S)"
    say "backed up the previous service file"
  fi
  printf '%s\n' "$new_unit" > "$unit_file"
  say "wrote $unit_file"
fi

# Lingering lets the user service start at boot without anyone logging in.
if command -v loginctl >/dev/null 2>&1; then
  if [ "$(loginctl show-user "$USER" -p Linger 2>/dev/null || true)" = "Linger=yes" ]; then
    say "lingering already enabled"
  elif loginctl enable-linger "$USER" >/dev/null 2>&1; then
    say "enabled lingering for $USER"
  else
    warn "could not enable lingering. To start the hub at boot without logging in, run: sudo loginctl enable-linger $USER"
  fi
fi

systemctl --user daemon-reload
systemctl --user enable "$unit_name" >/dev/null 2>&1 || warn "could not enable $unit_name"
systemctl --user restart "$unit_name" || die "could not start $unit_name; see: journalctl --user -u $unit_name -n 50"
sleep 2
say "status: $(systemctl --user is-active "$unit_name")"
say "open http://localhost:$port"
say "logs:    journalctl --user -u $unit_name -f"
say "stop:    systemctl --user stop $unit_name"
say "disable: ./install-service.sh --uninstall   (stops it and removes the service)"
say "update:  ./update.sh   (rebuilds and restarts this service)"
