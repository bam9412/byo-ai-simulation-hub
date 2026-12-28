# BYO AI Simulation Hub

`byo-ai-simulation-hub`

A self-hosted 3D hub you can explore with or without an AI model. Walk a desert canyon outpost and an orbital station, drive the rover, meet an original crew of nine, and use built-in Hub Tools. It works fully offline out of the box. Connect your own AI later if you want live chat.

## Live Demo

<p align="center">
  <a href="https://github.com/bam9412/byo-ai-simulation-hub/releases/download/demo-media/byo-ai-hub-demo-16x9.mp4">
    <img src="docs/media/demo-preview.gif" alt="Animated preview of the BYO AI Simulation Hub: the 3D Canyon, the Orbital Station theme, the 2D Classic outpost, crew chat, and bring-your-own AI setup" width="100%">
  </a>
</p>

<p align="center"><a href="https://github.com/bam9412/byo-ai-simulation-hub/releases/download/demo-media/byo-ai-hub-demo-16x9.mp4"><strong>&#9654; Watch the full 60fps demo with music</strong></a></p>

The preview above shows the 3D Canyon, a peek at the Orbital Station theme, the 2D Classic outpost, chatting with the crew, and the bring-your-own AI setup. Click it to open the full 60fps video with music.

## Try It Live (Phone or Desktop — No Computer Needed)

**Live demo: https://byo-ai-simulation-hub.vercel.app**

Open that link in any browser, including a phone with no computer. It starts in **Offline / No-AI Mode**: no account, no API key, no login, and nothing to install.

Add it to your home screen so it opens like an app:

- **Android (Chrome or Brave):** open the link, tap the **⋮** menu, then tap **Add to Home screen** (in Brave it may say **Install app** or **Add to Home screen**), then confirm.
- **iPhone (Safari):** open the link in Safari, tap the **Share** button (the square with an arrow), scroll down and tap **Add to Home Screen**, then tap **Add**.

The live demo runs on Vercel's free hosting, so saved server-side board data is not kept between visits. Hub Tools (notes, checklist, timer, links, AI settings) are saved in your own browser.

## Features

- **Offline / No-AI Mode by default.** No account, no API key, no login, and no PIN. The crew patrols, reacts, and answers with original pre-written banter.
- **3D Canyon and Orbital Station.** Walkable terrain, bases, a drivable rover, a hoverbike, weapons and pickups, and a walkable dropship on the station deck.
- **2D Classic and Doom-style view.** Switch between the 3D hub and the 2D board at any time.
- **Controls.** Keyboard and mouse, game controllers, and a mobile touch HUD that sizes itself for browser tabs and installed apps.
- **Hub Tools** (saved in your browser, works offline):
  - Quick notes / scratchpad
  - Checklist / tasks
  - Focus / countdown timer
  - Quick links / bookmarks
  - Crew banter and voice triggers
  - Optional BYO-AI settings
- **Optional bring-your-own AI.** Ollama, OpenAI, Google Gemini, Groq, or Anthropic. Off until you turn it on.
- **Voice.** Pre-rendered clips play when present under `public/voices/`. Otherwise lines are spoken with the browser's Web Speech voice, and captions always show.
- **The crew.** Commander Vance, Tech Mira, Scout Jax, Engineer Kael, Medic Nova, Pilot Orin, Quartermaster Rhee, AI Core Echo, and Analyst Sol.

## Three ways to set up

- **One command:** `./start.sh` installs, builds, and starts the hub (see [Quick start](#quick-start)). With Docker, `docker compose up -d --build` does the same in a container.
- **Manual:** the step-by-step npm commands under [Quick start](#quick-start), or the [beginner tutorial](docs/TUTORIAL.md).
- **With an AI assistant:** paste [SETUP-FOR-AI.md](SETUP-FOR-AI.md) into ChatGPT, Claude, Gemini, Grok, or another assistant, and it walks you through setup on your machine.

## Updating

- **Node / `start.sh`:** run `./update.sh`. It backs up the local database and videos to `data/backups/`, pulls the latest code, reinstalls, rebuilds, and restarts the hub if a systemd service or Docker container runs it from this folder. Otherwise stop the hub (Ctrl+C) and run `./start.sh --skip-build`. It stops safely if something fails or if you have uncommitted local changes.
- **Optional daily auto-update (off by default, Linux with systemd):** `./scripts/enable-auto-update.sh --apply` turns it on, `--status` checks it, and `--disable` turns it off.
- **Docker:** `git pull`, then `docker compose up -d --build`. Your data stays in the `hub-data` volume.
- **Vercel:** your deployment updates automatically when new commits reach the connected GitHub repository.

## Quick start

Requirements: Node.js 22 or newer (Node 24 recommended).

```bash
git clone https://github.com/bam9412/byo-ai-simulation-hub.git
cd byo-ai-simulation-hub
```

```bash
./start.sh
```

Then open http://localhost:43217

Or with npm:

```bash
npm ci
npm run build
npm start
```

### Docker

```bash
docker compose up -d --build
```

Then open http://localhost:43217. Data is kept in the `hub-data` volume. Set `PORT=8080` in `.env` to publish a different host port.

## Self-Host on an Android Phone (Termux)

You can run your own copy on an Android phone with [Termux](https://termux.dev/) (install Termux from F-Droid or GitHub, not the outdated Play Store build).

```bash
pkg install nodejs git
git clone https://github.com/bam9412/byo-ai-simulation-hub.git
cd byo-ai-simulation-hub
npm install
npm run build
npm start
```

Then open http://localhost:43117 in the phone's browser. (`npm start` serves on port 43117.) Keep the Termux session open while you use the hub.

## Deploy Your Own on Vercel

[![Deploy with Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https://github.com/bam9412/byo-ai-simulation-hub)

Or open https://vercel.com/new/clone?repository-url=https://github.com/bam9412/byo-ai-simulation-hub and follow the prompts. The free Hobby plan is enough.

## Optional access lock

The hub is open by default for local self-hosting. To require a private link, set both values in `.env`:

```bash
scripts/gen-secrets.sh
```

Copy `CONTROL_ACCESS_TOKEN` and `SESSION_SECRET` into `.env`, restart, and open `http://localhost:43217/<CONTROL_ACCESS_TOKEN>` once to set the session cookie.

The hidden terminal / secret room stays disabled unless you configure its PIN hashes yourself. Do not expose it to the public internet.

## Connect your own AI

1. Open **Hub Tools** and choose the **AI** tab.
2. Turn on **Enable live AI chat**.
3. Pick a provider:
   - **Ollama:** set the URL, for example `http://127.0.0.1:11434`, and a model name.
   - **OpenAI, Gemini, Groq, Anthropic:** paste your API key and optionally a model name.
4. Save. Talk to a crew member in crew-banter mode to chat live.

Settings are stored only in your browser. The key is sent to your own hub server with each chat request so the server can call the provider, and it is not stored on the server. If the provider is unreachable, the crew falls back to offline banter.

You can also set a server-wide default with `BYO_AI_PROVIDER`, `BYO_AI_MODEL`, `BYO_AI_API_KEY`, and `OLLAMA_URL`. See `.env.example`.

## Voice clips

This release includes pre-rendered clips for the crew under `public/voices/<crew-slug>/`. If a clip is missing, the line is spoken with Web Speech instead. To add local clips later, render original lines with Kokoro (or another TTS) into `public/voices/<crew-slug>/<line-id>.mp3`, matching the ids in `lib/voice-catalog.json`. The hub picks clips up automatically.

## Development

```bash
npm run dev
npx tsc --noEmit
npm test
npm run build
```

## Troubleshooting / FAQ

- **Port already in use:** another program is using the hub's port. Start it on a different one with `PORT=8080 ./start.sh`, or `npm start -- -p 8080`. With Docker, put `PORT=8080` in `.env` and run `docker compose up -d`. If you installed the background service, re-run `./install-service.sh --port 8080`.
- **Node version too old:** the hub needs Node.js 22 or newer (Node 24 recommended). Check with `node -v`, and if it is older, install a current version from https://nodejs.org (or with nvm: `nvm install 24`). `./start.sh` stops with a message when Node is too old.
- **Where do I enter my AI key?** Open **Hub Tools**, then the **AI** tab, turn on **Enable live AI chat**, pick a provider, and paste your key. It is stored only in that browser, not on the server, and the hub works fully offline without any key.
- **How do I run it in the background?** On Linux with systemd, run `./install-service.sh`. It builds if needed, installs a background service (`byo-ai-hub-app.service`) that starts on boot and keeps running after logout, and prints how to check, stop, or remove it. With Docker, `docker compose up -d --build` runs it in the background instead.

## Documentation

- [Beginner tutorial](docs/TUTORIAL.md)

## Changelog

See [CHANGELOG.md](CHANGELOG.md) for what changed. To be notified of updates, open the repository on GitHub, click **Watch**, then **Custom**, and check **Releases**.

## License

MIT. See [LICENSE](LICENSE). The MIT license covers the source code and documentation, not the bundled third-party 3D animations (e.g. Mixamo-derived clips), which will be replaced with CC0 animations in a future pass. Canyon textures are CC0 from Poly Haven; see `public/canyon-assets/ATTRIBUTION.txt`.

## Support

If you find this useful, you can support development on [Ko-fi](https://ko-fi.com/bam9412) or [GitHub Sponsors](https://github.com/sponsors/bam9412).
