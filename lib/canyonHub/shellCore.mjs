import crypto from "node:crypto";
import path from "node:path";
import { spawn } from "node:child_process";
import { StringDecoder } from "node:string_decoder";

export const BOARD_COOKIE = "outpost_session";
export const WORKSTATION_COOKIE = "outpost_secret_room";
export const SHELL_COOKIE = "outpost_secret_shell";

export const SHELL_UNLOCK_MINUTES = 15;
export const SHELL_IDLE_TIMEOUT_MS = 10 * 60 * 1000;
export const SHELL_MAX_FAILURES = 5;
export const SHELL_LOCKOUT_MS = 10 * 60 * 1000;

const DEFAULT_PRIVATE_TAILNET_HOST = "hub.example.test:7020";
const SCRYPT_KEYLEN = 32;

function getHeader(headers, name) {
  if (!headers) return "";
  const lower = name.toLowerCase();
  if (typeof headers.get === "function") {
    return (headers.get(lower) || "").trim();
  }
  const direct = headers[lower] ?? headers[name];
  if (Array.isArray(direct)) return (direct[0] || "").trim();
  return typeof direct === "string" ? direct.trim() : "";
}

function firstForwarded(value) {
  return value.split(",")[0].trim().toLowerCase();
}

function allowedPrivateTailnetHosts(env = process.env) {
  const raw = (env.CANYON_SHELL_ALLOWED_HOSTS || "").trim();
  if (!raw) return [DEFAULT_PRIVATE_TAILNET_HOST];
  return raw.split(",").map((h) => h.trim().toLowerCase()).filter(Boolean);
}

const DEFAULT_INTERNAL_BACKEND_PORT = "43217";

function internalBackendPorts(env = process.env) {
  const ports = [DEFAULT_INTERNAL_BACKEND_PORT];
  const p = String((env && env.PORT) || "").trim();
  if (/^\d{1,5}$/.test(p)) ports.push(p);
  return ports;
}

function isLocalLoopbackHost(host) {
  return /^(127\.0\.0\.1|localhost)(:\d{1,5})?$/.test(host);
}

function isPublicTsNetHost(host, allowedTailnet) {
  if (!host) return false;
  if (allowedTailnet.includes(host)) return false;
  return /\.ts\.net(:\d{1,5})?$/.test(host);
}

export function isPrivateShellRequest(headers, env = process.env) {
  const funnelHeader = getHeader(headers, "tailscale-funnel-request");
  if (funnelHeader) {
    return { allowed: false, reason: "funnel_header" };
  }

  // Next.js rewrites X-Forwarded-Port on API route requests to the internal
  // listen port of this server (e.g. 43217), not the port the browser used.
  // Tailscale Serve itself never sends X-Forwarded-Port. So the internal
  // backend port says nothing about which listener was used and must not be
  // treated as "not :7020"; the Host / X-Forwarded-Host checks below (which
  // keep the :7020 suffix on private tailnet requests) and the
  // Tailscale-Funnel-Request check decide instead.
  const xForwardedPort = firstForwarded(getHeader(headers, "x-forwarded-port"));
  if (xForwardedPort && xForwardedPort !== "7020" && !internalBackendPorts(env).includes(xForwardedPort)) {
    return { allowed: false, reason: "forwarded_port_blocked" };
  }

  const allowedTailnet = allowedPrivateTailnetHosts(env);
  const host = firstForwarded(getHeader(headers, "host"));
  const xForwardedHost = firstForwarded(getHeader(headers, "x-forwarded-host"));

  if (!host && !xForwardedHost) {
    return { allowed: false, reason: "missing_host" };
  }

  if (xForwardedHost) {
    if (isPublicTsNetHost(xForwardedHost, allowedTailnet)) {
      return { allowed: false, reason: "public_forwarded_host" };
    }
    if (!allowedTailnet.includes(xForwardedHost) && !isLocalLoopbackHost(xForwardedHost)) {
      return { allowed: false, reason: "disallowed_forwarded_host" };
    }
  }

  if (host) {
    if (isPublicTsNetHost(host, allowedTailnet)) {
      return { allowed: false, reason: "public_host" };
    }
    if (!allowedTailnet.includes(host) && !isLocalLoopbackHost(host)) {
      return { allowed: false, reason: "disallowed_host" };
    }
  }

  return { allowed: true, reason: "private_ok" };
}

export function isSameOriginUpgrade(headers, env = process.env) {
  const priv = isPrivateShellRequest(headers, env);
  if (!priv.allowed) return priv;

  const originRaw = getHeader(headers, "origin");
  if (!originRaw) {
    return { allowed: false, reason: "missing_origin" };
  }

  let originHost = "";
  try {
    originHost = new URL(originRaw).host.toLowerCase();
  } catch {
    return { allowed: false, reason: "invalid_origin" };
  }

  const xForwardedHost = firstForwarded(getHeader(headers, "x-forwarded-host"));
  const host = firstForwarded(getHeader(headers, "host"));
  const expectedHost = xForwardedHost || host;

  if (!expectedHost || originHost !== expectedHost) {
    return { allowed: false, reason: "origin_mismatch" };
  }

  return { allowed: true, reason: "origin_ok" };
}

export function parseCookieHeader(cookieHeader, name) {
  if (!cookieHeader || typeof cookieHeader !== "string") return undefined;
  const parts = cookieHeader.split(";");
  for (const part of parts) {
    const trimmed = part.trim();
    if (trimmed.startsWith(name + "=")) {
      return trimmed.slice(name.length + 1);
    }
  }
  return undefined;
}

export function isBackupModeEnv(env = process.env) {
  return (env.BACKUP_MODE || "").trim() === "1";
}

export function isSecretRoomConfigured(env = process.env) {
  const canyon = env.CANYON === "1" || env.NEXT_PUBLIC_CANYON === "1";
  return canyon && env.CANYON_HUB === "1" && Boolean((env.CANYON_SECRET_PIN_HASH || "").trim());
}

export function shellPinConfigured(env = process.env) {
  return Boolean((env.CANYON_SHELL_PIN_HASH || "").trim());
}

export function verifyPinHash(pin, stored) {
  if (!stored || typeof pin !== "string" || pin.length < 4 || pin.length > 64) return false;
  const [kind, saltB64, hashB64] = stored.trim().split("$");
  if (kind !== "scrypt" || !saltB64 || !hashB64) return false;
  try {
    const salt = Buffer.from(saltB64, "base64url");
    const want = Buffer.from(hashB64, "base64url");
    if (want.length !== SCRYPT_KEYLEN) return false;
    const got = crypto.scryptSync(pin, salt, SCRYPT_KEYLEN);
    return crypto.timingSafeEqual(got, want);
  } catch {
    return false;
  }
}

export function validBoardSessionToken(tok, env = process.env, nowMs = Date.now()) {
  const secret = (env.SESSION_SECRET || "").trim();
  const accessToken = (env.CONTROL_ACCESS_TOKEN || "").trim();
  if (!tok || !secret || !accessToken) return false;
  const [v, exp, mac] = tok.split(".");
  if (v !== "v1" || !exp || !mac || Number(exp) * 1000 < nowMs) return false;
  const tag = crypto.createHash("sha256").update(accessToken).digest("hex").slice(0, 16);
  const want = crypto.createHmac("sha256", secret).update(exp + "." + tag).digest("base64url");
  const got = Buffer.from(mac);
  const need = Buffer.from(want);
  return got.length === need.length && crypto.timingSafeEqual(got, need);
}

export function validWorkstationUnlockToken(tok, env = process.env, nowMs = Date.now()) {
  const secret = (env.SESSION_SECRET || "").trim();
  const pinHash = (env.CANYON_SECRET_PIN_HASH || "").trim();
  if (!tok || !secret || !pinHash) return false;
  const [v, exp, sig] = tok.split(".");
  if (v !== "sr1" || !exp || !sig || !/^\d+$/.test(exp)) return false;
  if (Number(exp) * 1000 < nowMs) return false;
  const fp = crypto.createHash("sha256").update(pinHash).digest("hex").slice(0, 12);
  const want = crypto
    .createHmac("sha256", secret)
    .update("canyon-secret-room." + exp + "." + fp)
    .digest("base64url");
  const got = Buffer.from(sig);
  const need = Buffer.from(want);
  return got.length === need.length && crypto.timingSafeEqual(got, need);
}

function shellMac(payload, env = process.env) {
  const secret = (env.SESSION_SECRET || "").trim();
  const pinHash = (env.CANYON_SHELL_PIN_HASH || "").trim();
  const fp = crypto.createHash("sha256").update(pinHash).digest("hex").slice(0, 12);
  return crypto
    .createHmac("sha256", secret)
    .update("canyon-secret-shell." + payload + "." + fp)
    .digest("base64url");
}

export function makeShellUnlockToken(nowMs = Date.now(), env = process.env) {
  const exp = Math.floor(nowMs / 1000) + SHELL_UNLOCK_MINUTES * 60;
  return "sh1." + exp + "." + shellMac(String(exp), env);
}

export function validShellUnlockToken(tok, nowMs = Date.now(), env = process.env) {
  const secret = (env.SESSION_SECRET || "").trim();
  const pinHash = (env.CANYON_SHELL_PIN_HASH || "").trim();
  if (!tok || !secret || !pinHash) return false;
  const [v, exp, sig] = tok.split(".");
  if (v !== "sh1" || !exp || !sig || !/^\d+$/.test(exp)) return false;
  if (Number(exp) * 1000 < nowMs) return false;
  const want = shellMac(exp, env);
  const got = Buffer.from(sig);
  const need = Buffer.from(want);
  return got.length === need.length && crypto.timingSafeEqual(got, need);
}

const shellAttempts = new Map();

export function shellRateLimitState(key, nowMs = Date.now()) {
  const a = shellAttempts.get(key);
  if (a && a.lockedUntil > nowMs) {
    return { locked: true, retryAfterSec: Math.ceil((a.lockedUntil - nowMs) / 1000) };
  }
  return { locked: false, retryAfterSec: 0 };
}

export function recordShellFailure(key, nowMs = Date.now()) {
  const a = shellAttempts.get(key) ?? { failures: 0, lockedUntil: 0 };
  if (a.lockedUntil && a.lockedUntil <= nowMs) {
    a.failures = 0;
    a.lockedUntil = 0;
  }
  a.failures += 1;
  if (a.failures >= SHELL_MAX_FAILURES) a.lockedUntil = nowMs + SHELL_LOCKOUT_MS;
  shellAttempts.set(key, a);
}

export function recordShellSuccess(key) {
  shellAttempts.delete(key);
}

export function resetShellRateLimits() {
  shellAttempts.clear();
}

export function shellClientKey(headers) {
  const cookieHeader = getHeader(headers, "cookie");
  const session = parseCookieHeader(cookieHeader, BOARD_COOKIE) || "";
  const fwd = firstForwarded(getHeader(headers, "x-forwarded-for"));
  const ip = fwd || "local";
  return (session.slice(-24) || "anon") + ":" + ip;
}

function getRegistry() {
  if (!globalThis.__outposthubShellSessions) {
    globalThis.__outposthubShellSessions = new Set();
  }
  return globalThis.__outposthubShellSessions;
}

export function registerShellSession(entry) {
  const reg = getRegistry();
  reg.add(entry);
  return () => {
    reg.delete(entry);
  };
}

export function killShellSessionsFor(sessionKey, reason = "manual") {
  const reg = getRegistry();
  let killed = 0;
  for (const entry of Array.from(reg)) {
    if (!sessionKey || entry.sessionKey === sessionKey) {
      killed += 1;
      try {
        entry.close(reason);
      } catch {}
      reg.delete(entry);
    }
  }
  return killed;
}

export function killAllShellSessions(reason = "shutdown") {
  return killShellSessionsFor("", reason);
}

export function activeShellSessionCount() {
  return getRegistry().size;
}

export function spawnPtySession(options = {}) {
  const cols = Math.max(10, Math.min(500, Number(options.cols) || 80));
  const rows = Math.max(4, Math.min(200, Number(options.rows) || 24));
  const idleTimeoutMs = Number.isFinite(options.idleTimeoutMs)
    ? options.idleTimeoutMs
    : SHELL_IDLE_TIMEOUT_MS;
  const bridgeScript =
    options.bridgeScript || path.join(process.cwd(), "scripts", "pty-bridge.py");
  const shellBin = options.shellBin || "/bin/bash";

  const child = spawn("python3", [bridgeScript, String(cols), String(rows), shellBin], {
    stdio: ["pipe", "pipe", "pipe"],
    env: { ...process.env },
  });

  const decoder = new StringDecoder("utf8");
  let closed = false;
  let idleTimer = null;

  const clearIdle = () => {
    if (idleTimer) {
      clearTimeout(idleTimer);
      idleTimer = null;
    }
  };

  const resetIdle = () => {
    clearIdle();
    if (closed || idleTimeoutMs <= 0) return;
    idleTimer = setTimeout(() => {
      if (closed) return;
      if (typeof options.onIdleTimeout === "function") {
        options.onIdleTimeout();
      }
      kill();
    }, idleTimeoutMs);
    if (typeof idleTimer.unref === "function") idleTimer.unref();
  };

  child.stdout.on("data", (buf) => {
    const text = decoder.write(buf);
    if (text && typeof options.onData === "function") {
      options.onData(text);
    }
  });

  child.on("exit", (code) => {
    if (closed) return;
    closed = true;
    clearIdle();
    const tail = decoder.end();
    if (tail && typeof options.onData === "function") {
      options.onData(tail);
    }
    if (typeof options.onExit === "function") {
      options.onExit(typeof code === "number" ? code : 0);
    }
  });

  child.on("error", () => {
    if (closed) return;
    closed = true;
    clearIdle();
    if (typeof options.onExit === "function") {
      options.onExit(1);
    }
  });

  function writeInput(data) {
    if (closed || !child.stdin.writable || typeof data !== "string") return;
    resetIdle();
    const payload = JSON.stringify({
      type: "input",
      data: Buffer.from(data, "utf8").toString("base64"),
    });
    try {
      child.stdin.write(payload + "\n");
    } catch {}
  }

  function resize(newCols, newRows) {
    if (closed || !child.stdin.writable) return;
    const c = Math.max(10, Math.min(500, Math.floor(Number(newCols) || 80)));
    const r = Math.max(4, Math.min(200, Math.floor(Number(newRows) || 24)));
    try {
      child.stdin.write(JSON.stringify({ type: "resize", cols: c, rows: r }) + "\n");
    } catch {}
  }

  function kill() {
    if (closed) return;
    closed = true;
    clearIdle();
    try {
      child.stdin.end();
    } catch {}
    try {
      child.kill("SIGTERM");
    } catch {}
    const forceTimer = setTimeout(() => {
      try {
        if (!child.killed) child.kill("SIGKILL");
      } catch {}
    }, 1500);
    if (typeof forceTimer.unref === "function") forceTimer.unref();
  }

  resetIdle();

  return {
    pid: child.pid,
    writeInput,
    resize,
    kill,
    isClosed: () => closed,
  };
}
