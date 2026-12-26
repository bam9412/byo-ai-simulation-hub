import { COOKIE, cookieSecure, notFound404, validToken } from "../../../../../lib/auth";
import { backupReadOnlyResponse, isBackupMode } from "../../../../../lib/backup";
import { secretRoomConfigured } from "../../../../../lib/canyonHub/hubToggle";
import { SECRET_COOKIE, validUnlockToken, verifyPin } from "../../../../../lib/canyonHub/secretPin";
import { isPrivateShellRequest } from "../../../../../lib/canyonHub/shellAccess";
import {
  SHELL_COOKIE,
  SHELL_IDLE_TIMEOUT_MS,
  SHELL_UNLOCK_MINUTES,
  killShellSessionsFor,
  makeShellUnlockToken,
  recordShellFailure,
  recordShellSuccess,
  shellClientKey,
  shellPinConfigured,
  shellRateLimitState,
  validShellUnlockToken,
} from "../../../../../lib/canyonHub/shellPin";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const headers = { "Cache-Control": "no-store" };

function cookieValue(req: Request, name: string): string | undefined {
  return req.headers
    .get("cookie")
    ?.split(";")
    .map((p) => p.trim())
    .find((p) => p.startsWith(name + "="))
    ?.slice(name.length + 1);
}

function sessionKey(req: Request): string {
  const session = cookieValue(req, COOKIE) || "";
  return session.slice(-24) || "anon";
}

function gateShellRequest(req: Request): Response | null {
  if (!secretRoomConfigured() || !validToken(cookieValue(req, COOKIE))) {
    return notFound404();
  }
  if (isBackupMode()) {
    return backupReadOnlyResponse();
  }
  const priv = isPrivateShellRequest(req.headers);
  if (!priv.allowed) {
    return Response.json(
      { ok: false, allowed: false, error: "Terminal is only available on the private tailnet (:7020)." },
      { status: 403, headers },
    );
  }
  if (!validUnlockToken(cookieValue(req, SECRET_COOKIE))) {
    return notFound404();
  }
  return null;
}

export async function GET(req: Request) {
  const blocked = gateShellRequest(req);
  if (blocked) return blocked;
  const configured = shellPinConfigured();
  const unlocked = configured && validShellUnlockToken(cookieValue(req, SHELL_COOKIE));
  return Response.json(
    {
      ok: true,
      allowed: true,
      configured,
      unlocked,
      idleTimeoutMs: SHELL_IDLE_TIMEOUT_MS,
    },
    { headers },
  );
}

export async function POST(req: Request) {
  const blocked = gateShellRequest(req);
  if (blocked) return blocked;

  if (!shellPinConfigured()) {
    return Response.json(
      {
        ok: false,
        configured: false,
        error: "Shell PIN is not configured. Run .//scripts/set-shell-pin.sh on the main server.",
      },
      { status: 503, headers },
    );
  }

  const key = shellClientKey(req.headers);
  const limit = shellRateLimitState(key);
  if (limit.locked) {
    return Response.json(
      { ok: false, error: "Too many tries. Try again later." },
      { status: 429, headers: { ...headers, "Retry-After": String(limit.retryAfterSec) } },
    );
  }

  let pin = "";
  try {
    const body = await req.json();
    pin = typeof body?.pin === "string" ? body.pin : "";
  } catch {
    return Response.json({ ok: false, error: "Expected JSON" }, { status: 400, headers });
  }

  if (!verifyPin(pin, process.env.CANYON_SHELL_PIN_HASH)) {
    recordShellFailure(key);
    await new Promise((r) => setTimeout(r, 400));
    return Response.json({ ok: false, error: "Wrong shell PIN" }, { status: 403, headers });
  }

  recordShellSuccess(key);
  const flags = [
    SHELL_COOKIE + "=" + makeShellUnlockToken(),
    "Path=/",
    "Max-Age=" + String(SHELL_UNLOCK_MINUTES * 60),
    "HttpOnly",
    "SameSite=Strict",
  ];
  if (cookieSecure(req)) flags.push("Secure");
  return Response.json(
    { ok: true, unlocked: true, idleTimeoutMs: SHELL_IDLE_TIMEOUT_MS },
    { headers: { ...headers, "Set-Cookie": flags.join("; ") } },
  );
}

export async function DELETE(req: Request) {
  const blocked = gateShellRequest(req);
  if (blocked) return blocked;
  killShellSessionsFor(sessionKey(req), "manual");
  return Response.json(
    { ok: true, unlocked: false },
    {
      headers: {
        ...headers,
        "Set-Cookie": SHELL_COOKIE + "=; Path=/; Max-Age=0; HttpOnly; SameSite=Strict",
      },
    },
  );
}
