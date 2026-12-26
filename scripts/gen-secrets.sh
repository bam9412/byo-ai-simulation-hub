#!/usr/bin/env bash
# Create the app secrets on the machine that will run the board. Prints file names, never values.
# The webhook sender key does NOT go here. you pastes it on /setup.
set -euo pipefail
umask 077
CONFIG_DIR="${HOME}/.config/outposthub"
ENV_FILE="${OUTPOST_ENV_FILE:-${CONFIG_DIR}/outposthub.env}"
mkdir -p "$(dirname "$ENV_FILE")"
chmod 700 "$(dirname "$ENV_FILE")"
if [ -e "$ENV_FILE" ]; then
  echo "secrets already exist: $ENV_FILE (not overwritten)"
  exit 0
fi
for name in SESSION_SECRET CONTROL_ACCESS_TOKEN ADMIN_KEY; do
  val="$(node -e "process.stdout.write(require('crypto').randomBytes(32).toString('base64url'))")"
  printf '%s=%s\n' "$name" "$val" >> "$ENV_FILE"
done
chmod 600 "$ENV_FILE"
echo "gen-secrets: wrote $ENV_FILE (SESSION_SECRET, CONTROL_ACCESS_TOKEN, ADMIN_KEY)"
echo "Do not add webhook keys here; paste them on /<CONTROL_ACCESS_TOKEN>?next=setup."
