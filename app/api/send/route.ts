import { backupReadOnlyResponse, isBackupMode } from "../../../lib/backup";
import { isAuthed, notFound404 } from "../../../lib/auth";
import { appendThread, CHAT_TEXT_MAX, newChatMessage } from "../../../lib/chat";
import { getConfig, readBotWebhook, webhookFor, type WebhookConfig } from "../../../lib/config";
import { rosterById } from "../../../lib/roster";
import { isFailure } from "../../../lib/result";
import { commandItemOk, groupItemsByBot, LIMITS, REFRESH_WINDOW_MS, refreshWaitMs } from "../../../lib/rules";
import { lastRefreshAt, markRefresh, writeInbox } from "../../../lib/store";
import { scheduleUsagePing, shouldSendUsagePing, usageCommandBody } from "../../../lib/usagePing";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 20;

let lastCommandAt = 0;

async function postWebhook(config: WebhookConfig, payload: object): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (config.header.toLowerCase() === "authorization") headers.Authorization = `Bearer ${config.key}`;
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
        error: response.status === 401 || response.status === 403 ? "Webhook key rejected" : `Webhook error ${response.status}`,
      };
    }
    return { ok: true };
  } catch (error: any) {
    return {
      ok: false,
      status: 502,
      error: error?.name === "TimeoutError" ? "The bot did not answer in time" : "Could not reach the bot",
    };
  }
}

// Page buttons -> the webhook routine. Nothing in this route edits a bot's section.
export async function POST(req: Request) {
  if (!(await isAuthed())) return notFound404();
  if (isBackupMode()) return backupReadOnlyResponse();
  let body: any = null;
  try {
    body = await req.json();
  } catch {
    body = null;
  }
  const dry = body?.dryRun === true;

  if (body?.kind === "refresh") {
    const spot = rosterById(String(body?.botId || ""));
    if (!spot) return Response.json({ ok: false, error: "That bot is not on the allowlist" }, { status: 400 });
    const prev = await lastRefreshAt(spot.id);
    const waitMs = refreshWaitMs(prev, Date.now());
    if (spot.inbox === "poll") {
      if (dry) return Response.json({ ok: true, dryRun: true, configured: false, fallback: false, botId: spot.id, waitMs });
      if (waitMs > 0) {
        return Response.json(
          { ok: false, limited: true, botId: spot.id, at: prev, waitMs, error: "A refresh for this bot was already sent" },
          { status: 429 },
        );
      }
      const at = Date.now();
      try {
        await writeInbox(spot.id, at);
        await markRefresh(spot.id, at);
      } catch {
        return Response.json({ ok: false, error: "Storage is not connected" }, { status: 503 });
      }
      return Response.json({ ok: true, kind: "refresh", botId: spot.id, at, queued: true, waitMs: REFRESH_WINDOW_MS });
    }
    const hook = await webhookFor(spot.id);
    const ready = !!(hook.config.url && hook.config.key);
    if (dry) return Response.json({ ok: true, dryRun: true, configured: ready, fallback: !hook.own, botId: spot.id, waitMs });
    if (waitMs > 0) {
      return Response.json(
        { ok: false, limited: true, botId: spot.id, at: prev, waitMs, error: "A refresh for this bot was already sent" },
        { status: 429 },
      );
    }
    if (!ready) return Response.json({ ok: false, error: "Webhook not configured" }, { status: 503 });
    const payload = {
      source: "outpost-control",
      command: "refresh",
      botId: spot.id,
      botName: spot.name,
      targetBotId: spot.id,
      text: `Refresh only this bot: ${spot.name} (${spot.id})`,
    };
    const sent = await postWebhook(hook.config, payload);
    if (isFailure(sent)) return Response.json({ ok: false, error: sent.error }, { status: sent.status });
    const at = Date.now();
    try {
      await markRefresh(spot.id, at);
    } catch {
      /* the routine also dedupes; a missed stamp must not look like a failed send */
    }
    await queueUsagePing([spot.id]);
    return Response.json({ ok: true, kind: "refresh", botId: spot.id, at, waitMs: REFRESH_WINDOW_MS });
  }

  if (body?.kind === "chat") {
    const spot = rosterById(String(body?.botId || ""));
    if (!spot) return Response.json({ ok: false, error: "That bot is not on the allowlist" }, { status: 400 });
    const text = typeof body?.text === "string" ? body.text : "";
    if (text.length === 0 || text.length > CHAT_TEXT_MAX) {
      return Response.json({ ok: false, error: "Message must be 1 to 4000 characters" }, { status: 400 });
    }
    const own = spot.inbox === "poll" ? null : await readBotWebhook(spot.id);
    const message = newChatMessage(spot.id, "user", text);
    const payload = {
      source: "outpost-control",
      command: "chat",
      botId: spot.id,
      botName: spot.name,
      targetBotId: spot.id,
      messageId: message.id,
      text,
    };
    if (!own) {
      const saved = await appendThread(message);
      if (isFailure(saved)) return Response.json({ ok: false, error: saved.error }, { status: saved.status });
      return Response.json({ ok: true, kind: "chat", botId: spot.id, messageId: message.id, queued: true });
    }
    const sent = await postWebhook(own, payload);
    if (isFailure(sent)) return Response.json({ ok: false, error: sent.error }, { status: sent.status });
    const saved = await appendThread(message);
    if (isFailure(saved)) return Response.json({ ok: false, error: saved.error, sent: true }, { status: saved.status });
    return Response.json({ ok: true, kind: "chat", botId: spot.id, messageId: message.id });
  }

  if (dry) {
    const fallback = await getConfig();
    return Response.json({ ok: true, dryRun: true, configured: !!(fallback.url && fallback.key), waitMs: 0 });
  }

  const raw = Array.isArray(body?.items) ? body.items : [];
  const items = raw
    .filter((item: unknown) => typeof item === "string")
    .map((item: string) => item.trim().replace(/\s+/g, " ").slice(0, LIMITS.itemChars))
    .filter(Boolean)
    .slice(0, LIMITS.items);
  if (!items.length) return Response.json({ ok: false, error: "Nothing to send" }, { status: 400 });
  if (items.some((item: string) => !commandItemOk(item))) {
    return Response.json({ ok: false, error: "Each request must name exactly one allowlisted bot id" }, { status: 400 });
  }
  const groups = groupItemsByBot(items);
  if (!groups.length) return Response.json({ ok: false, error: "Each request must name exactly one allowlisted bot id" }, { status: 400 });
  const plans = [];
  const queuedIds: string[] = [];
  for (const group of groups) {
    const spot = rosterById(group.id);
    if (spot?.inbox === "poll") {
      queuedIds.push(group.id);
      continue;
    }
    const own = await readBotWebhook(group.id);
    if (!own) return Response.json({ ok: false, error: "Webhook not configured", botId: group.id }, { status: 503 });
    plans.push({ group, config: own });
  }
  const now = Date.now();
  if (now - lastCommandAt < 5000) return Response.json({ ok: false, error: "Too fast, try again in a few seconds" }, { status: 429 });
  lastCommandAt = now;
  const sentIds: string[] = [];
  for (const plan of plans) {
    const spot = rosterById(plan.group.id);
    const payload = {
      source: "outpost-control",
      command: "requests",
      botIds: [plan.group.id],
      targetBotId: plan.group.id,
      botName: spot?.name || "",
      items: plan.group.items,
      text: `${plan.group.items.length} request(s) from the outpost:\n` + plan.group.items.map((item, index) => `${index + 1}. ${item}`).join("\n"),
    };
    const sent = await postWebhook(plan.config, payload);
    if (isFailure(sent)) {
      return Response.json({ ok: false, error: sent.error, botId: plan.group.id, botIds: sentIds }, { status: sent.status });
    }
    sentIds.push(plan.group.id);
  }
  const handled = new Set([...sentIds, ...queuedIds]);
  return Response.json({ ok: true, count: items.length, botIds: groups.map((group) => group.id).filter((id) => handled.has(id)) });
}

// One best-effort usage wake per call, on the default pair only. Vance's refresh covers usage.
// A miss, a timeout, or a missing pair must not change the refresh response.
async function queueUsagePing(botIds: string[]): Promise<void> {
  try {
    const defaults = await getConfig();
    if (!shouldSendUsagePing(botIds, !!(defaults.url && defaults.key))) return;
    const payload = usageCommandBody();
    scheduleUsagePing(() => postWebhook(defaults, payload));
  } catch {
    /* a usage ping must not change the refresh response */
  }
}
