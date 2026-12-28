#!/usr/bin/env bash
# enable-auto-update.sh - OPTIONAL daily auto-update for a self-hosted BYO-AI Hub (systemd user timer).
# OFF by default. Dry run unless --apply is given. Not needed for Docker or Vercel (see README "Updating").
#
#   ./scripts/enable-auto-update.sh             dry run: show what would be installed
#   ./scripts/enable-auto-update.sh --apply     install + enable the daily byo-ai-hub-update.timer
#   ./scripts/enable-auto-update.sh --disable   turn auto-update off (stop + disable the timer, remove the units)
#   ./scripts/enable-auto-update.sh --status    show whether auto-update is on
#   --app-dir DIR                               hub folder (default: the repo this script lives in)
#
# Auto-update pulls the latest code and rebuilds unattended, so a bad upstream change can break the
# hub until you fix it. Local data is backed up before every update.
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
say() { echo "auto-update: $*"; }
die() { echo "auto-update: error: $*" >&2; exit 1; }
usage() { sed -n '2,11p' "$0" | sed 's/^# \{0,1\}//'; }

mode=dry; app_dir="$here"
while [ $# -gt 0 ]; do
  case "$1" in
    --apply) mode=apply ;;
    --disable) mode=disable ;;
    --status) mode=status ;;
    --app-dir) [ $# -ge 2 ] || die "--app-dir needs a value"; app_dir=$2; shift ;;
    -h|--help) usage; exit 0 ;;
    *) echo "auto-update: unknown option: $1" >&2; usage >&2; exit 2 ;;
  esac
  shift
done

unit_dir="${XDG_CONFIG_HOME:-$HOME/.config}/systemd/user"
svc="$unit_dir/byo-ai-hub-update.service"
tmr="$unit_dir/byo-ai-hub-update.timer"

if [ "$mode" = status ]; then
  if command -v systemctl >/dev/null 2>&1 && systemctl --user is-enabled byo-ai-hub-update.timer >/dev/null 2>&1; then
    say "auto-update is ON"
    systemctl --user list-timers byo-ai-hub-update.timer --no-pager || true
  else
    say "auto-update is OFF"
  fi
  exit 0
fi

if [ "$mode" = disable ]; then
  command -v systemctl >/dev/null 2>&1 || die "systemctl not found"
  systemctl --user disable --now byo-ai-hub-update.timer 2>/dev/null || true
  rm -f "$svc" "$tmr"
  systemctl --user daemon-reload
  say "auto-update is OFF (timer disabled and unit files removed). Manual updates still work: ./update.sh"
  exit 0
fi

app_dir="$(cd "$app_dir" 2>/dev/null && pwd -P)" || die "app dir not found"
[ -f "$app_dir/update.sh" ] || die "$app_dir/update.sh not found"
case "$app_dir" in *[[:space:]@]*) die "paths with spaces or @ are not supported: $app_dir" ;; esac

render() { sed -e "s|@APP_DIR@|$app_dir|g" "$here/$1"; }

if [ "$mode" = dry ]; then
  say "dry run: nothing will be written. Auto-update is optional and off unless you run --apply."
  echo "--- $svc"; render byo-ai-hub-update.service
  echo "--- $tmr"; cat "$here/byo-ai-hub-update.timer"
  say "to turn it on:  ./scripts/enable-auto-update.sh --apply"
  say "to turn it off: ./scripts/enable-auto-update.sh --disable"
  exit 0
fi

[ "$(uname -s)" = Linux ] || die "auto-update uses systemd user timers, which need Linux (or WSL with systemd). Otherwise run ./update.sh yourself."
command -v systemctl >/dev/null 2>&1 || die "systemctl not found"

if [ -f "$svc" ]; then
  old_wd="$(sed -n 's/^WorkingDirectory=//p' "$svc" | head -n1)"
  if [ -n "$old_wd" ] && [ "$old_wd" != "$app_dir" ]; then
    die "$svc already updates a different folder ($old_wd). Disable that one first."
  fi
fi

mkdir -p "$unit_dir"
render byo-ai-hub-update.service > "$svc"
cp "$here/byo-ai-hub-update.timer" "$tmr"
systemctl --user daemon-reload
systemctl --user enable --now byo-ai-hub-update.timer
say "auto-update is ON (daily, with up to 30 min random delay). Logs: journalctl --user -u byo-ai-hub-update"
say "turn it off with: ./scripts/enable-auto-update.sh --disable"
