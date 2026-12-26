import { after } from "next/server";

/** Vance, the default/Vance pair. His refresh covers usage, so a refresh aimed at him is not followed by a usage ping. */
export const VANCE_BOT_ID = "crew-vance";

const inflight = new Set<Promise<void>>();

export function usageCommandBody(): {
  source: "outpost-control";
  command: "usage";
  targetBotId: string;
  botId: string;
} {
  return {
    source: "outpost-control",
    command: "usage",
    targetBotId: VANCE_BOT_ID,
    botId: VANCE_BOT_ID,
  };
}

/**
 * Whether this /api/send call should fire one usage ping at the default webhook.
 * True only after at least one refresh was sent, the default pair is configured,
 * and none of those refreshes targeted Vance (that post already covers usage).
 * The caller sends the ping once. Requests and chat never call this.
 */
export function shouldSendUsagePing(refreshedBotIds: readonly string[], defaultConfigured: boolean): boolean {
  if (!defaultConfigured) return false;
  if (refreshedBotIds.length === 0) return false;
  if (refreshedBotIds.includes(VANCE_BOT_ID)) return false;
  return true;
}

export function usagePingSettled(): Promise<void> {
  return Promise.allSettled(Array.from(inflight)).then(() => undefined);
}

/** Run a usage ping after the response. Never throws and does not delay the caller. */
export function scheduleUsagePing(task: () => Promise<unknown>): void {
  const run = () => {
    const job = (async () => {
      try {
        await task();
      } catch {
        // Best-effort. Fetch errors can contain the webhook URL, so do not log them.
      }
    })();
    inflight.add(job);
    void job.finally(() => inflight.delete(job));
    return job;
  };
  try {
    after(run);
  } catch {
    void run();
  }
}
