import { after } from "next/server";

export const NOTIFY_TEXT_MAX = 100;
export const NOTIFY_TIMEOUT_MS = 2000;

const inflight = new Set<Promise<void>>();
const NOTIFY_WEBHOOK_ENV = "NOTIFY_WEBHOOK_URL";

function notifyWebhookUrl(): string {
  // Dynamic lookup so the value is read at runtime and not inlined into the build.
  return (process.env[NOTIFY_WEBHOOK_ENV] || "").trim();
}

/** Query string appended to NOTIFY_WEBHOOK_URL. `bot` then `text`, both encodeURIComponent'd. */
export function notifyQuery(botName: string, replyText: string): string {
  const text = replyText.slice(0, NOTIFY_TEXT_MAX);
  return `bot=${encodeURIComponent(botName)}&text=${encodeURIComponent(text)}`;
}

/** Append `bot` and `text` to a base URL. Existing query params and a hash are preserved. */
export function appendNotifyQuery(webhookUrl: string, botName: string, replyText: string): string {
  const base = webhookUrl.trim();
  const query = notifyQuery(botName, replyText);
  const hashAt = base.indexOf("#");
  const hash = hashAt >= 0 ? base.slice(hashAt) : "";
  const withoutHash = hashAt >= 0 ? base.slice(0, hashAt) : base;
  const joiner = withoutHash.includes("?") ? (withoutHash.endsWith("?") || withoutHash.endsWith("&") ? "" : "&") : "?";
  return `${withoutHash}${joiner}${query}${hash}`;
}

export function notifySettled(): Promise<void> {
  return Promise.allSettled(Array.from(inflight)).then(() => undefined);
}

export async function pingNotifyWebhook(botName: string, replyText: string, fetchImpl: typeof fetch = fetch): Promise<void> {
  const job = (async () => {
    try {
      const base = notifyWebhookUrl();
      if (!base) return;
      const url = appendNotifyQuery(base, botName, replyText);
      const response = await fetchImpl(url, {
        method: "GET",
        cache: "no-store",
        signal: AbortSignal.timeout(NOTIFY_TIMEOUT_MS),
      });
      await response.body?.cancel();
    } catch {
      // Best-effort. Fetch errors can contain the webhook URL, so do not log them.
    }
  })();
  inflight.add(job);
  void job.finally(() => inflight.delete(job));
  return job;
}

/** Fire the notify ping after the reply response. Never throws and does not delay the caller. */
export function scheduleBotReplyNotify(botName: string, replyText: string): void {
  if (!notifyWebhookUrl()) return;
  const run = () => pingNotifyWebhook(botName, replyText);
  try {
    after(run);
  } catch {
    void run();
  }
}
