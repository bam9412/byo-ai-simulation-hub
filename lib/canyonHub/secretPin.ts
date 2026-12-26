// Server-side PIN check for the canyon hub secret room (Sol's private workstation).
// - The PIN itself is never stored or sent to the browser: only a salted scrypt hash in
//   CANYON_SECRET_PIN_HASH, format "scrypt$<salt base64url>$<hash base64url>" (scripts/hash-pin.ts).
// - A correct PIN earns a short-lived HMAC-signed unlock token in an httpOnly cookie.
// - Wrong PINs are rate limited (per client key, in memory).
import crypto from "node:crypto";

export const SECRET_COOKIE = "outpost_secret_room";
export const UNLOCK_MINUTES = 30;
export const MAX_FAILURES = 5;
export const LOCKOUT_MS = 10 * 60 * 1000;
const SCRYPT_KEYLEN = 32;

export function hashPin(pin: string, salt: Buffer = crypto.randomBytes(16)): string {
  const hash = crypto.scryptSync(pin, salt, SCRYPT_KEYLEN);
  return `scrypt$${salt.toString("base64url")}$${hash.toString("base64url")}`;
}

export function verifyPin(pin: string, stored: string | undefined): boolean {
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

const sessionSecret = () => (process.env.SESSION_SECRET || "").trim();
const pinFingerprint = () =>
  crypto.createHash("sha256").update((process.env.CANYON_SECRET_PIN_HASH || "").trim()).digest("hex").slice(0, 12);

function mac(payload: string): string {
  // Domain-separated from the board session cookie, and bound to the current PIN hash so
  // changing the PIN locks out old unlock cookies.
  return crypto
    .createHmac("sha256", sessionSecret())
    .update(`canyon-secret-room.${payload}.${pinFingerprint()}`)
    .digest("base64url");
}

export function makeUnlockToken(nowMs = Date.now()): string {
  const exp = Math.floor(nowMs / 1000) + UNLOCK_MINUTES * 60;
  return `sr1.${exp}.${mac(String(exp))}`;
}

export function validUnlockToken(tok: string | undefined | null, nowMs = Date.now()): boolean {
  if (!tok || !sessionSecret() || !(process.env.CANYON_SECRET_PIN_HASH || "").trim()) return false;
  const [v, exp, sig] = tok.split(".");
  if (v !== "sr1" || !exp || !sig || !/^\d+$/.test(exp)) return false;
  if (Number(exp) * 1000 < nowMs) return false;
  const got = Buffer.from(sig);
  const want = Buffer.from(mac(exp));
  return got.length === want.length && crypto.timingSafeEqual(got, want);
}

type Attempts = { failures: number; lockedUntil: number };
const attempts = new Map<string, Attempts>();

export function rateLimitState(key: string, nowMs = Date.now()): { locked: boolean; retryAfterSec: number } {
  const a = attempts.get(key);
  if (a && a.lockedUntil > nowMs) return { locked: true, retryAfterSec: Math.ceil((a.lockedUntil - nowMs) / 1000) };
  return { locked: false, retryAfterSec: 0 };
}

export function recordFailure(key: string, nowMs = Date.now()): void {
  const a = attempts.get(key) ?? { failures: 0, lockedUntil: 0 };
  if (a.lockedUntil && a.lockedUntil <= nowMs) {
    a.failures = 0;
    a.lockedUntil = 0;
  }
  a.failures += 1;
  if (a.failures >= MAX_FAILURES) a.lockedUntil = nowMs + LOCKOUT_MS;
  attempts.set(key, a);
}

export function recordSuccess(key: string): void {
  attempts.delete(key);
}

export function resetRateLimits(): void {
  attempts.clear();
}

/** Models the secret room may talk to. Sol's uncensored local models only, unless overridden. */
export const DEFAULT_SECRET_MODELS = ["huihui_ai/qwen3.5-abliterated:9b", "huihui_ai/qwen3-abliterated:14b"];

export function allowedSecretModels(env: Record<string, string | undefined> = process.env): string[] {
  const raw = (env.CANYON_SECRET_MODELS || "").trim();
  if (!raw) return DEFAULT_SECRET_MODELS;
  return raw.split(",").map((s) => s.trim()).filter(Boolean);
}

export function secretOllamaUrl(env: Record<string, string | undefined> = process.env): string {
  return ((env.SOL_OLLAMA_URL || "").trim() || "http://127.0.0.1:11434").replace(/\/+$/, "");
}
