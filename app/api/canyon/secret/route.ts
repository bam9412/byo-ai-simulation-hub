import { COOKIE, cookieSecure, notFound404, validToken } from "../../../../lib/auth";
import { secretRoomConfigured } from "../../../../lib/canyonHub/hubToggle";
import {
  SECRET_COOKIE,
  UNLOCK_MINUTES,
  makeUnlockToken,
  rateLimitState,
  recordFailure,
  recordSuccess,
  validUnlockToken,
  verifyPin,
} from "../../../../lib/canyonHub/secretPin";
import { SHELL_COOKIE, killShellSessionsFor } from "../../../../lib/canyonHub/shellPin";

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

function gate(req: Request): boolean {
  return secretRoomConfigured() && validToken(cookieValue(req, COOKIE));
}

function clientKey(req: Request): string {
  const session = cookieValue(req, COOKIE) || "";
  return session.slice(-24) || "anon";
}

export async function GET(req: Request) {
  if (!gate(req)) return notFound404();
  return Response.json({ ok: true, unlocked: validUnlockToken(cookieValue(req, SECRET_COOKIE)) }, { headers });
}

export async function POST(req: Request) {
  if (!gate(req)) return notFound404();
  const key = clientKey(req);
  const limit = rateLimitState(key);
  if (limit.locked) {
    return Response.json({ ok: false, error: "Too many tries. Try again later." }, { status: 429, headers: { ...headers, "Retry-After": String(limit.retryAfterSec) } });
  }
  let pin = "";
  try {
    const body = await req.json();
    pin = typeof body?.pin === "string" ? body.pin : "";
  } catch {
    return Response.json({ ok: false, error: "Expected JSON" }, { status: 400, headers });
  }
  if (!verifyPin(pin, process.env.CANYON_SECRET_PIN_HASH)) {
    recordFailure(key);
    await new Promise((r) => setTimeout(r, 400));
    return Response.json({ ok: false, error: "Wrong PIN" }, { status: 403, headers });
  }
  recordSuccess(key);
  const flags = [
    SECRET_COOKIE + "=" + makeUnlockToken(),
    "Path=/",
    "Max-Age=" + String(UNLOCK_MINUTES * 60),
    "HttpOnly",
    "SameSite=Strict",
  ];
  if (cookieSecure(req)) flags.push("Secure");
  return Response.json({ ok: true, unlocked: true }, { headers: { ...headers, "Set-Cookie": flags.join("; ") } });
}

export async function DELETE(req: Request) {
  if (!gate(req)) return notFound404();
  killShellSessionsFor(clientKey(req), "manual");
  const resHeaders = new Headers(headers);
  resHeaders.append("Set-Cookie", SECRET_COOKIE + "=; Path=/; Max-Age=0; HttpOnly; SameSite=Strict");
  resHeaders.append("Set-Cookie", SHELL_COOKIE + "=; Path=/; Max-Age=0; HttpOnly; SameSite=Strict");
  return Response.json({ ok: true, unlocked: false }, { headers: resHeaders });
}
