import crypto from "node:crypto";
import { cookies } from "next/headers";

// Access model: OPEN by default for local self-hosters (no login, no PIN).
// Optional lock: set CONTROL_ACCESS_TOKEN (24+ chars) and SESSION_SECRET in .env. Then the app opens
// only through the private link /<CONTROL_ACCESS_TOKEN>, which sets a signed httpOnly cookie,
// and without the cookie every route answers 404.
export const COOKIE = "outpost_session";
const DAYS = 60;

const secret = () => (process.env.SESSION_SECRET || "").trim();
const accessToken = () => (process.env.CONTROL_ACCESS_TOKEN || "").trim();
const h = (s: string) => crypto.createHash("sha256").update(s).digest();
const tag = () => h(accessToken()).toString("hex").slice(0, 16);
const sign = (p: string) => crypto.createHmac("sha256", secret()).update(p).digest("base64url");

export function checkAccess(input?: string | null) {
  const token = accessToken();
  if (!token || token.length < 24 || !secret() || !input) return false;
  const a = h(input);
  const b = h(token);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

export function makeToken() {
  const exp = Math.floor(Date.now() / 1000) + DAYS * 86400;
  return `v1.${exp}.${sign(`${exp}.${tag()}`)}`;
}

export function validToken(tok?: string | null) {
  if (!tok || !secret() || !accessToken()) return false;
  const [v, exp, mac] = tok.split(".");
  if (v !== "v1" || !exp || !mac || Number(exp) * 1000 < Date.now()) return false;
  const want = sign(`${exp}.${tag()}`);
  const got = Buffer.from(mac);
  const need = Buffer.from(want);
  return got.length === need.length && crypto.timingSafeEqual(got, need);
}

/** True when the optional private-link lock is configured. */
export function accessLockEnabled() {
  return accessToken().length >= 24;
}

export async function isAuthed() {
  if (!accessLockEnabled()) return true;
  return validToken((await cookies()).get(COOKIE)?.value);
}

export const cookieMaxAge = DAYS * 86400;

export function notFound404() {
  return new Response("Not found", {
    status: 404,
    headers: {
      "Content-Type": "text/plain",
      "X-Robots-Tag": "noindex, nofollow",
      "Cache-Control": "no-store",
    },
  });
}

export function cookieSecure(req: Request): boolean {
  const forwarded = req.headers.get("x-forwarded-proto");
  if (forwarded) return forwarded.split(",")[0].trim() === "https";
  return new URL(req.url).protocol === "https:";
}
