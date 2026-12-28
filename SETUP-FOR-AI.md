# BYO-AI Hub: setup brief for AI assistants

> **For the human:** paste this whole file into your AI assistant (ChatGPT, Claude, Gemini, Grok, Copilot, or any other), or ask it to read this file from the cloned repo. Then tell it where you want to run the hub: your own computer, Docker, an Android phone with Termux, or Vercel. Prefer doing it yourself? Follow the [README](README.md) or the [beginner tutorial](docs/TUTORIAL.md), or just run `./start.sh`.

---

## Instructions for the AI assistant

You are helping a user set up **BYO AI Simulation Hub** (`byo-ai-simulation-hub`): a self-hosted 3D hub with an offline crew of nine, Hub Tools, and optional bring-your-own AI. It works fully offline with no account, API key, login, or PIN. Go through the steps in order, check each result before moving on, and explain things in plain language. If a command fails, read the error, fix the cause, and retry.

First ask the user which path they want:

- **A. Plain Node** on Linux, macOS, Windows (through WSL), or Termux.
- **B. Docker** with Docker Compose.
- **C. Vercel** hosting (no computer needed).
- **Just try it:** the public live demo is https://byo-ai-simulation-hub.vercel.app and needs no setup.

### 1. Prerequisites

- **Plain Node path:** Node.js **22 or newer** (Node 24 recommended), npm (comes with Node), and git. Check with `node -v` and `git --version`.
- **Operating systems:** Linux, macOS, Windows through **WSL** (Ubuntu), or Android with Termux. On Windows, have the user run `wsl --install` in PowerShell and work inside the WSL terminal, or use Docker Desktop.
- **Docker path:** Docker Engine or Docker Desktop with the Compose plugin (`docker compose version`).
- **Vercel path:** a GitHub account and a free Vercel account.
- Stack: Next.js 16, React 19, three.js, and Node's built-in SQLite.

### 2. Get the code (paths A and B)

```bash
git clone https://github.com/bam9412/byo-ai-simulation-hub.git
cd byo-ai-simulation-hub
```

### 3A. Plain Node path

The repo's own launcher, `start.sh`, already does first-time setup: it checks Node, installs dependencies (`npm ci`, falling back to `npm install`) if `node_modules` is missing, copies `.env.example` to `.env` if there is no `.env`, builds, and starts the hub.

```bash
./start.sh
```

Then open http://localhost:43217

- Pick another port: `PORT=8080 ./start.sh`
- Set up without starting: `./start.sh --setup-only`
- Start again later without rebuilding: `./start.sh --skip-build`

Or step by step with npm:

```bash
npm ci            # or: npm install
npm run build
npm start         # serves on port 43117
```

Note: `npm start` runs `node server.mjs -p 43117`, so it uses port **43117**, while `start.sh` and Docker use **43217**. To choose: `npm start -- -H 0.0.0.0 -p 43217`.

**Android (Termux):** `pkg install nodejs git`, then clone, `npm install`, `npm run build`, `npm start`, and open http://localhost:43117.

**Keep it running in the background (optional, Linux with systemd):** there is no service installer in this repo. If the user wants one, help them write a systemd **user** unit with `WorkingDirectory` set to the cloned folder, `ExecStart` running `npm run start -- -H 0.0.0.0 -p 43217` with the full path to npm, and `Restart=on-failure`. Save it as e.g. `~/.config/systemd/user/byo-ai-simulation-hub.service`, then `systemctl --user daemon-reload && systemctl --user enable --now byo-ai-simulation-hub`. `./update.sh` finds and restarts any user service whose `WorkingDirectory` is the hub folder.

### 3B. Docker path

```bash
docker compose up -d --build
```

Then open http://localhost:43217. Data is kept in the `hub-data` volume. To publish a different host port, put `PORT=8080` in `.env`. Stop it with `docker compose down` (this keeps the volume; `docker compose down -v` deletes the data).

### 3C. Vercel path

Use the Deploy button in the README, or open https://vercel.com/new/clone?repository-url=https://github.com/bam9412/byo-ai-simulation-hub and follow the prompts. The free Hobby plan is enough. On Vercel, saved server-side board data is not kept between visits; Hub Tools are saved in the visitor's browser. Do not deploy anything for the user without their clear OK.

### 4. Configuration and the optional private link

Everything in `.env.example` is optional. With no settings the hub is open locally and starts in Offline / No-AI Mode. `start.sh` creates `.env` from `.env.example`; for `npm` runs, Next.js also reads `.env.local`.

To require a private link:

1. Run `scripts/gen-secrets.sh`. It writes `SESSION_SECRET`, `CONTROL_ACCESS_TOKEN`, and `ADMIN_KEY` to `~/.config/outposthub/outposthub.env` (mode 600) and never overwrites an existing file.
2. Have the **user** copy `CONTROL_ACCESS_TOKEN` and `SESSION_SECRET` from that file into `.env` themselves. Do not ask them to paste secrets into chat, and never repeat secret values.
3. Restart the hub, then open `http://localhost:43217/<CONTROL_ACCESS_TOKEN>` once to set the session cookie.

Both values must be at least 24 characters. The hidden terminal / secret room stays disabled unless its PIN hashes are configured; do not expose it to the public internet.

### 5. How bring-your-own AI keys work

- **In the browser (normal case):** the user opens **Hub Tools**, then the **AI** tab, turns on **Enable live AI chat**, and picks Ollama, OpenAI, Google Gemini, Groq, or Anthropic. For Ollama they enter the server URL (for example `http://127.0.0.1:11434`) and a model name; for cloud providers they paste their API key. These settings, including the key, are stored **only in that browser's localStorage** (`lib/byoClient.ts`). The browser sends the key to the hub's own server with each chat request so the server can call the provider; the server does not store it. If the provider cannot be reached, the crew falls back to offline banter.
- **Server-wide default (optional):** `BYO_AI_PROVIDER`, `BYO_AI_MODEL`, `BYO_AI_API_KEY`, `BYO_AI_BASE_URL`, or `OLLAMA_URL` in `.env`. The per-browser settings override this. Only suggest this for a private self-hosted hub, never for a public deployment, because every visitor would use that key.

Never put API keys in code, commits, screenshots, or chat.

### 6. Adapt to the user's environment

The hub needs no personal configuration to run. Only adjust things the user asks for:

- **Port conflicts:** `PORT=8080 ./start.sh`, or `PORT=8080` in `.env` for Docker.
- **Database location:** `DB_PATH` (default `./data/outpost.db` inside the hub folder; Docker uses `/data/outpost.db` in the `hub-data` volume).
- **Local Ollama on another machine:** set the URL in Hub Tools > AI, and make sure Ollama accepts requests from the hub server.
- **Local voice:** `KOKORO_PYTHON` and `KOKORO_SCRIPT` for optional local Kokoro text-to-speech; otherwise the browser's Web Speech voice is used.
- **Time zone:** `NEXT_PUBLIC_TIMEZONE` (default `UTC`).
- **Network access:** `start.sh` binds `0.0.0.0`, so other devices on the same network can reach it. If the user wants it private, use the private link from step 4 or set `HOST=127.0.0.1`.

If you edit code, keep a backup of each file first and run `npm test` and `npm run build` afterward.

### 7. Security rules

- Never commit `.env`, `.env.local`, or any `.env*` file except `.env.example`. They are gitignored; keep it that way.
- Never print or repeat secrets or API keys.
- Never overwrite an existing secrets file.
- Keep a private hub off the public internet unless the user understands the risk and has set the private link.

### 8. Updates

- **Plain Node / start.sh / systemd:** run `./update.sh` in the hub folder. It backs up the local database (`data/outpost.db`) and `data/videos/` to a timestamped folder under `data/backups/` (keeping the last 10), runs `git pull --ff-only`, `npm ci`, and `npm run build`, then restarts the hub if a Docker container or a systemd user service runs from this folder. Otherwise it tells the user to stop the hub (Ctrl+C) and run `./start.sh --skip-build`. It stops at the first failure and refuses to pull if tracked files have uncommitted local changes. Options: `--no-restart`, `--no-pull`, `--keep-backups N`.
- **Optional daily auto-update (off by default, Linux with systemd only):** `./scripts/enable-auto-update.sh` shows a dry run, `--apply` turns it on, `--status` checks it, and `--disable` turns it off. Only enable it if the user asks.
- **Docker:** `git pull`, then `docker compose up -d --build`. Data stays in the `hub-data` volume.
- **Vercel:** Vercel redeploys automatically whenever new commits are pushed to the connected GitHub repository. If the user deployed from their own fork, they update the fork from the original repo first.

### 9. When you are done

Tell the user which path you used, the address and port to open, whether the private link is on (not its value), anything you changed, and how to update. If something could not be finished, say exactly what and why.
