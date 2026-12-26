import http from "node:http";
import next from "next";
import { WebSocketServer } from "ws";
import {
  BOARD_COOKIE,
  SHELL_COOKIE,
  WORKSTATION_COOKIE,
  isBackupModeEnv,
  isSameOriginUpgrade,
  isSecretRoomConfigured,
  killAllShellSessions,
  parseCookieHeader,
  registerShellSession,
  shellPinConfigured,
  spawnPtySession,
  validBoardSessionToken,
  validShellUnlockToken,
  validWorkstationUnlockToken,
} from "./lib/canyonHub/shellCore.mjs";

const SHELL_WS_PATH = "/api/canyon/secret/shell/ws";

function parseArgs(argv) {
  let hostname = process.env.HOST || "127.0.0.1";
  let port = Number(process.env.PORT) || 43117;
  let dev = process.env.NODE_ENV !== "production";
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if ((arg === "-H" || arg === "--hostname") && argv[i + 1]) {
      hostname = argv[++i];
    } else if ((arg === "-p" || arg === "--port") && argv[i + 1]) {
      port = Number(argv[++i]) || port;
    } else if (arg === "--dev") {
      dev = true;
    } else if (arg === "--prod") {
      dev = false;
    }
  }
  return { hostname, port, dev };
}

function rejectUpgrade(socket, statusCode, statusText) {
  try {
    socket.write("HTTP/1.1 " + statusCode + " " + statusText + "\r\nConnection: close\r\nContent-Length: 0\r\n\r\n");
  } catch {}
  try {
    socket.destroy();
  } catch {}
}

const { hostname, port, dev } = parseArgs(process.argv.slice(2));
const app = next({ dev, hostname, port });
const handle = app.getRequestHandler();
const wss = new WebSocketServer({ noServer: true, maxPayload: 64 * 1024 });

await app.prepare();

const server = http.createServer((req, res) => {
  handle(req, res);
});

server.on("upgrade", (req, socket, head) => {
  let pathname = "";
  let cols = 80;
  let rows = 24;
  try {
    const url = new URL(req.url || "/", "http://127.0.0.1");
    pathname = url.pathname;
    cols = Number(url.searchParams.get("cols")) || 80;
    rows = Number(url.searchParams.get("rows")) || 24;
  } catch {
    rejectUpgrade(socket, 400, "Bad Request");
    return;
  }

  if (pathname !== SHELL_WS_PATH) {
    if (dev) {
      const upgradeHandler = app.getUpgradeHandler();
      upgradeHandler(req, socket, head);
    } else {
      rejectUpgrade(socket, 404, "Not Found");
    }
    return;
  }

  const access = isSameOriginUpgrade(req.headers);
  if (!access.allowed) {
    rejectUpgrade(socket, 403, "Forbidden");
    return;
  }

  if (isBackupModeEnv()) {
    rejectUpgrade(socket, 403, "Forbidden");
    return;
  }

  if (!isSecretRoomConfigured() || !shellPinConfigured()) {
    rejectUpgrade(socket, 403, "Forbidden");
    return;
  }

  const cookieHeader = typeof req.headers.cookie === "string" ? req.headers.cookie : "";
  const boardTok = parseCookieHeader(cookieHeader, BOARD_COOKIE);
  if (!validBoardSessionToken(boardTok)) {
    rejectUpgrade(socket, 404, "Not Found");
    return;
  }
  const roomTok = parseCookieHeader(cookieHeader, WORKSTATION_COOKIE);
  if (!validWorkstationUnlockToken(roomTok)) {
    rejectUpgrade(socket, 404, "Not Found");
    return;
  }
  const shellTok = parseCookieHeader(cookieHeader, SHELL_COOKIE);
  if (!validShellUnlockToken(shellTok)) {
    rejectUpgrade(socket, 403, "Forbidden");
    return;
  }

  const sessionKey = (boardTok || "").slice(-24) || "anon";

  wss.handleUpgrade(req, socket, head, (ws) => {
    const sendJson = (obj) => {
      if (ws.readyState === ws.OPEN) {
        try {
          ws.send(JSON.stringify(obj));
        } catch {}
      }
    };

    let unregister = () => {};
    const pty = spawnPtySession({
      cols,
      rows,
      onData: (data) => sendJson({ type: "output", data }),
      onExit: (code) => {
        sendJson({ type: "exit", code });
        unregister();
        if (ws.readyState === ws.OPEN) {
          ws.close(1000, "shell exited");
        }
      },
      onIdleTimeout: () => {
        sendJson({ type: "locked", reason: "idle" });
        unregister();
        if (ws.readyState === ws.OPEN) {
          ws.close(4001, "idle timeout");
        }
      },
    });

    unregister = registerShellSession({
      sessionKey,
      close: (reason = "manual") => {
        sendJson({ type: "locked", reason });
        pty.kill();
        if (ws.readyState === ws.OPEN) {
          ws.close(4002, reason);
        }
      },
    });

    ws.on("message", (raw) => {
      let msg;
      try {
        msg = JSON.parse(typeof raw === "string" ? raw : raw.toString("utf8"));
      } catch {
        return;
      }
      if (msg && msg.type === "input" && typeof msg.data === "string") {
        pty.writeInput(msg.data);
      } else if (msg && msg.type === "resize") {
        pty.resize(msg.cols, msg.rows);
      } else if (msg && msg.type === "ping") {
        sendJson({ type: "pong" });
      }
    });

    const cleanup = () => {
      unregister();
      pty.kill();
    };

    ws.on("close", cleanup);
    ws.on("error", cleanup);
  });
});

function shutdown() {
  killAllShellSessions("shutdown");
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 2000).unref();
}

process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);

server.listen(port, hostname, () => {
  console.log("Outpost Hub server listening on http://" + hostname + ":" + port);
});
