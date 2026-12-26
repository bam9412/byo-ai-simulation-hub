import { getDb } from "./db";
import { storageMode } from "./persist";
import { getConfig, readBotWebhook, type WebhookConfig } from "./config";
import { rosterById, type SpotDef } from "./roster";

// Two-way board/chat context sync. Mirrors the sensitive-content filter in
// .//scripts/board-context-sync.py. Lines that look like secrets,
// PINs, adult/private content, or bank/money/deposit/inventory figures are dropped;
// contact details and money amounts inside otherwise safe lines are masked.

export const SYNC_LAST = 10;
export const SYNC_SCAN = 60;
const REDACTED = "[redacted]";

export type SyncAction = "pull_from_chat" | "send_to_chat";

export type SyncMessage = { role: "user" | "bot"; text: string; at: string };

const DROP_PATTERNS: RegExp[] = [
  /\b(password|passwd|pwd|passcode|pin code|secret|api[_ -]?key|token|bearer|authorization|auth[_ -]?key|private[_ -]?key|ssh-rsa|BEGIN [A-Z ]*PRIVATE KEY|otp|2fa|verification code|recovery code|seed phrase|webhook)\b/i,
  /\b(sk|pk|ghp|gho|ghu|xox[abp]|AIza)[-_A-Za-z0-9]{10,}\b/,
  /\b[A-Za-z0-9_-]{32,}\b/,
  /\b(nsfw|adult|porn\w*|xxx|onlyfans|nude\w*|sex\w*|explicit|hentai|fetish|erotic\w*|private chat|private)\b/i,
  /\bpins?\b/i,
  /\b(bank|money|deposit\w*|withdraw\w*|balance|routing|iban|paycheck|inventorys?)\b[^\n]*\d/i,
  /\d[^\n]*\b(bank|deposit\w*|withdraw\w*|balance|routing|iban|inventorys?)\b/i,
];

const MASK_PATTERNS: RegExp[] = [
  /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g,
  /(?<!\w)(\+?1[\s.-]?)?\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}(?!\w)/g,
  /(\$|usd\s?)\s?\d[\d,]*(\.\d{1,2})?\b/gi,
  /\b\d[\d,]*(\.\d{1,2})?\s?(dollars|usd|bucks)\b/gi,
  /\b(balance|deposit\w*|withdraw\w*|account|routing|acct|iban|card)\b[^\n]{0,20}?\d[\d\s-]{3,}/gi,
  /\b\d{8,17}\b/g,
];

export function isSensitiveLine(line: string): boolean {
  return DROP_PATTERNS.some((p) => {
    p.lastIndex = 0;
    return p.test(line);
  });
}

export function maskSensitive(line: string): string {
  let out = line;
  for (const p of MASK_PATTERNS) out = out.replace(p, REDACTED);
  return out;
}

/** Filter messages; returns the clean list plus dropped/masked counts. */
export function filterSyncMessages(messages: SyncMessage[]): { clean: SyncMessage[]; dropped: number; masked: number } {
  const clean: SyncMessage[] = [];
  let dropped = 0;
  let masked = 0;
  for (const m of messages) {
    const text = String(m.text ?? "");
    if (isSensitiveLine(text)) {
      dropped += 1;
      continue;
    }
    const next = maskSensitive(text);
    if (next !== text) masked += 1;
    clean.push({ role: m.role, text: next, at: m.at });
  }
  return { clean, dropped, masked };
}

/** Last "limit" non-sensitive messages of one bot thread, oldest first. */
export function lastCleanThreadMessages(botId: string, limit = SYNC_LAST): { messages: SyncMessage[]; dropped: number; masked: number } {
  if (storageMode() === "none") return { messages: [], dropped: 0, masked: 0 };
  const rows = getDb()
    .prepare("SELECT role, text, at FROM messages WHERE bot_id = ? ORDER BY at DESC, seq DESC LIMIT ?")
    .all(botId, SYNC_SCAN) as { role: string; text: string; at: string }[];
  rows.reverse();
  const msgs: SyncMessage[] = rows
    .filter((r) => r.role === "user" || r.role === "bot")
    .map((r) => ({ role: r.role as "user" | "bot", text: String(r.text ?? ""), at: String(r.at ?? "") }));
  const { clean, dropped, masked } = filterSyncMessages(msgs);
  return { messages: clean.slice(-limit), dropped, masked };
}

/**
 * The webhook that wakes this bot. Uses the bot's own webhook; Vance (lead) falls back to the
 * default pair, which is Vance's. Other bots never fall back, so a sync can't wake the wrong bot.
 * Sol (poll inbox) has no webhook.
 */
export async function syncWebhookFor(spot: SpotDef): Promise<WebhookConfig | null> {
  if (spot.inbox === "poll") return null;
  const own = await readBotWebhook(spot.id);
  if (own?.url && own?.key) return own;
  if (spot.lead) {
    const fallback = await getConfig();
    if (fallback.url && fallback.key) return fallback;
  }
  return null;
}

export function buildPullPayload(spot: SpotDef) {
  return {
    source: "outpost-control",
    command: "context_sync",
    sync_request: "pull_from_chat" as const,
    botId: spot.id,
    targetBotId: spot.id,
    botSlug: spot.slug,
    botName: spot.name,
    limit: SYNC_LAST,
    reply: { method: "POST", path: "/api/admin/chat", botId: spot.id },
    text:
      "Two-way context sync (Pull from chat) for " + spot.name + ": please post your last " + SYNC_LAST + " non-sensitive messages " +
      "from your private app chat with you (or a concise summary) into your Outpost Hub board thread via POST /api/admin/chat " +
      "with botId " + spot.id + ". Leave out passwords, keys, tokens, PINs, money/bank/deposit/inventory numbers, and adult or private details.",
  };
}

export function buildSendPayload(spot: SpotDef, messages: SyncMessage[], dropped: number) {
  const lines = messages.map((m, i) => (i + 1) + ". [" + (m.role === "user" ? "you" : spot.name) + "] " + m.text);
  return {
    source: "outpost-control",
    command: "context_sync",
    sync_request: "send_to_chat" as const,
    botId: spot.id,
    targetBotId: spot.id,
    botSlug: spot.slug,
    botName: spot.name,
    limit: SYNC_LAST,
    messages,
    filtered: { dropped },
    text:
      "Two-way context sync (Send to chat) for " + spot.name + ": here are the last " + messages.length + " non-sensitive message(s) " +
      "from your Outpost Hub board thread. Please share them with you in your private app chat as board context." +
      (lines.length ? "\n" + lines.join("\n") : "\n(The board thread has no recent non-sensitive messages.)"),
  };
}

export async function postSyncWebhook(config: WebhookConfig, payload: object): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (config.header.toLowerCase() === "authorization") headers.Authorization = "Bearer " + config.key;
  else headers[config.header] = config.key;
  try {
    const response = await fetch(config.url, {
      method: "POST",
      headers,
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(8000),
      cache: "no-store",
    });
    if (!response.ok) {
      return {
        ok: false,
        status: 502,
        error: response.status === 401 || response.status === 403 ? "Webhook key rejected" : "Webhook error " + response.status,
      };
    }
    return { ok: true };
  } catch (error: any) {
    return { ok: false, status: 502, error: error?.name === "TimeoutError" ? "The bot did not answer in time" : "Could not reach the bot" };
  }
}
