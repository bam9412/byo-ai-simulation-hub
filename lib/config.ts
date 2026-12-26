import { readJson, storageMode, writeJson } from "./persist";
import { ROSTER, rosterById } from "./roster";

// Webhook settings for /api/send. The default lives in outpost/config.json.
// A bot with its own file at outpost/webhooks/<id>.json is woken directly.
// Project env vars win for the default only, so leave WEBHOOK_URL, WEBHOOK_KEY,
// and WEBHOOK_KEY_HEADER empty and use /setup. Values are never returned to any client.
const CONFIG_PATH = "outpost/config.json";
export type WebhookConfig = { url: string; key: string; header: string };

function botWebhookPath(id: string): string | null {
  const spot = rosterById(id);
  return spot ? `outpost/webhooks/${spot.id}.json` : null;
}

function asWebhook(value: unknown): WebhookConfig | null {
  if (!value || typeof value !== "object") return null;
  const row = value as { url?: unknown; key?: unknown; header?: unknown };
  const url = String(row.url || "").trim();
  const key = String(row.key || "").trim();
  const header = String(row.header || "").trim() || "Authorization";
  if (!url || !key) return null;
  return { url, key, header };
}

export async function getConfig(): Promise<WebhookConfig> {
  let url = (process.env.WEBHOOK_URL || "").trim();
  let key = (process.env.WEBHOOK_KEY || "").trim();
  let header = (process.env.WEBHOOK_KEY_HEADER || "").trim();
  if (!url || !key) {
    try {
      const saved = await readJson(CONFIG_PATH);
      if (saved && typeof saved === "object") {
        const row = saved as { url?: unknown; key?: unknown; header?: unknown };
        url = url || String(row.url || "").trim();
        key = key || String(row.key || "").trim();
        header = header || String(row.header || "").trim();
      }
    } catch {
      /* storage miss is "not configured" */
    }
  }
  return { url, key, header: header || "Authorization" };
}

export async function saveConfig(config: WebhookConfig) {
  if (storageMode() === "none") throw new Error("Storage is not connected");
  await writeJson(CONFIG_PATH, config);
}

export async function readBotWebhook(id: string): Promise<WebhookConfig | null> {
  const rel = botWebhookPath(id);
  if (!rel) return null;
  return asWebhook(await readJson(rel));
}

export async function saveBotWebhook(id: string, config: WebhookConfig) {
  const rel = botWebhookPath(id);
  if (!rel) throw new Error("Unknown bot id");
  if (storageMode() === "none") throw new Error("Storage is not connected");
  await writeJson(rel, config);
}

export async function webhookFor(id: string): Promise<{ config: WebhookConfig; own: boolean }> {
  const own = await readBotWebhook(id);
  if (own) return { config: own, own: true };
  return { config: await getConfig(), own: false };
}

export async function webhookStatus(): Promise<{ configured: boolean; bots: { id: string; configured: boolean }[] }> {
  const fallback = await getConfig();
  const bots = [];
  for (const spot of ROSTER) {
    const own = await readBotWebhook(spot.id);
    bots.push({ id: spot.id, configured: !!(own?.url && own?.key) });
  }
  return { configured: !!(fallback.url && fallback.key), bots };
}

export function parseWebhookInput(body: { url?: unknown; key?: unknown; header?: unknown }): { ok: true; config: WebhookConfig } | { ok: false; error: string } {
  const url = String(body?.url || "").trim();
  const key = String(body?.key || "").trim();
  const header = String(body?.header || "").trim() || "Authorization";
  if (!/^https:\/\/[^\s]+$/.test(url) || url.length > 2000) return { ok: false, error: "The webhook URL must start with https://" };
  if (key.length < 8 || key.length > 4000 || /\s/.test(key)) return { ok: false, error: "The sender key looks wrong" };
  if (!/^[A-Za-z0-9-]{1,64}$/.test(header)) return { ok: false, error: "Bad header name" };
  return { ok: true, config: { url, key, header } };
}
