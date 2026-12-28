# Changelog

All notable changes to BYO AI Simulation Hub are recorded here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

To be notified of new updates, open the repository on GitHub and click **Watch**, then **Custom** (or **All Activity**), and make sure **Releases** is checked.

## [v1.0.0] - 2026-12-27

### Added

- **Three ways to set up:** a "Three ways to set up" section in the README covering the one-command `./start.sh` (or Docker), the manual npm steps, and setup with an AI assistant.
- **Paste-into-AI setup brief:** [`SETUP-FOR-AI.md`](SETUP-FOR-AI.md), a self-contained brief you can paste into ChatGPT, Claude, Gemini, Grok, or another assistant to set up the hub on your machine, with Docker, Termux, and Vercel paths.
- **One-command updates:** [`update.sh`](update.sh) backs up the local database and videos to `data/backups/`, pulls the latest code, reinstalls, rebuilds, and restarts the hub when a systemd service or Docker container runs it from this folder. It stops safely on failure or uncommitted local changes.
- **Optional daily auto-update:** `./scripts/enable-auto-update.sh --apply` turns on a daily systemd user timer (off by default); `--disable` turns it off.
- **Background service installer:** [`install-service.sh`](install-service.sh) runs the hub as a systemd user service (`byo-ai-hub-app.service`) that starts on boot and keeps running after logout. `--status`, `--uninstall`, `--port`, and `--dry-run` are supported.
- **README sections:** "Updating" (update.sh, the optional timer, Docker, and Vercel) and "Troubleshooting / FAQ" (port already in use, Node version too old, where the AI key is entered, and running in the background).

### Changed

- `start.sh` now checks for Node.js 22 or newer and adds `--setup-only`, `--skip-build`, and `--help`.
