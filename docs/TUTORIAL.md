# BYO-AI Hub: Beginner Tutorial

This guide gets the hub running on your own computer and shows what you can do without connecting any AI.

## Before you start

- A computer with Node.js 22 or newer, or Docker.
- A modern browser (Chrome, Edge, Firefox, or Safari).

## 1. Install and run

```bash
git clone https://github.com/bam9412/byo-ai-simulation-hub.git
cd byo-ai-simulation-hub
./start.sh
```

Open http://localhost:43217. There is no login screen.

With Docker:

```bash
docker compose up -d --build
```

## 2. Look around

- The 3D canyon outpost opens first. Move with WASD or the arrow keys, look with the mouse, and use the on-screen joystick on phones.
- Walk up to a crew member and use Talk to chat.
- Find the rover and hop in to drive.
- Switch worlds to visit the orbital station and walk up the dropship ramp.
- Use the view switch to open the 2D Classic board or the Doom-style first-person view.

## 3. Use Hub Tools

Click **Hub Tools** near the lower-right corner.

- **Notes:** a scratchpad that saves automatically.
- **Checklist:** add tasks, check them off, and clear completed ones.
- **Timer:** pick 5, 15, 25, or 45 minutes, or set your own. It chimes with a spoken notice when it finishes.
- **Links:** save bookmarks that open in a new tab.
- **Crew:** pick a crew member and trigger a greeting, idle line, working line, done line, or taunt.
- **AI:** optional model settings.

Everything in Hub Tools is stored in your browser, so it works with no internet connection.

## 4. Offline crew banter

Talk to a crew member in crew-banter mode. With no AI configured, they answer with original pre-written lines based on what you say, such as greetings, thanks, help, status, jokes, and goodbyes. Lines are spoken by your browser's voice unless pre-rendered clips are installed.

## 5. Connect your own AI (optional)

1. Open **Hub Tools**, then **AI**.
2. Enable **live AI chat**.
3. Choose Ollama, OpenAI, Gemini, Groq, or Anthropic.
4. For Ollama, enter the server URL (default `http://127.0.0.1:11434`) and model. For cloud providers, paste your API key.
5. Save, then talk to the crew again.

Turn the toggle off to return to Offline mode instantly.

If Ollama runs on another machine, it must allow requests from the hub server. Browser CORS rules do not apply because the hub server makes the request.

## 6. Optional private link

For a hub only you can open, generate secrets with `scripts/gen-secrets.sh`, put `CONTROL_ACCESS_TOKEN` and `SESSION_SECRET` in `.env`, and restart. Then visit `/<CONTROL_ACCESS_TOKEN>` once.

## Troubleshooting

- **Port already in use:** run `PORT=8080 ./start.sh`.
- **Blank page after an update:** rebuild with `npm run build` and restart.
- **No voice:** check that the browser allows sound and that the hub is not muted. Some browsers need one click before speech can play.
- **AI replies are offline lines:** the provider could not be reached or the key was rejected. The crew falls back to offline banter.
