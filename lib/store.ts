import crypto from "node:crypto";
import { readJson, writeJson } from "./persist";
import { isFailure } from "./result";
import { ROSTER, rosterById } from "./roster";
import { emptySection, emptyUsage, mergeBot, mergeUsage } from "./rules";
import { assertSampleRoster, sampleBot, sampleUsageMeta } from "./sample";
import { TZ } from "./tz";
import type { BotSection, BotView, Dashboard, UsageMeta } from "./types";

assertSampleRoster();

const USAGE_PATH = "outpost/usage.json";

function botPath(id: string): string | null {
  const spot = rosterById(id);
  return spot ? `outpost/bots/${spot.id}.json` : null;
}

function refreshPath(id: string): string | null {
  const spot = rosterById(id);
  return spot ? `outpost/refresh/${spot.id}.json` : null;
}

function inboxPath(id: string): string | null {
  const spot = rosterById(id);
  return spot ? `outpost/inbox/${spot.id}.json` : null;
}

function asSection(value: unknown, id: string): BotSection | null {
  if (!value || typeof value !== "object") return null;
  const row = value as BotSection;
  if (row.id !== id) return null;
  return row;
}

export async function readStoredBot(id: string): Promise<BotSection | null> {
  const rel = botPath(id);
  if (!rel) return null;
  return asSection(await readJson(rel), rosterById(id)!.id);
}

export async function adminBotView(id: string): Promise<{ stored: boolean; bot: BotSection } | null> {
  const spot = rosterById(id);
  if (!spot) return null;
  const stored = await readStoredBot(spot.id);
  if (!stored) return { stored: false, bot: emptySection(spot) };
  return { stored: true, bot: stored };
}

async function readUsageMeta(): Promise<UsageMeta> {
  const value = await readJson(USAGE_PATH);
  const base = sampleUsageMeta();
  if (!value || typeof value !== "object") return base;
  const merged = mergeUsage(emptyUsage(), value);
  if ("error" in merged) return base;
  return {
    reset: merged.reset || base.reset,
    onDemandPct: merged.onDemandPct,
    period: merged.period || base.period,
    ...(merged.weeklyLimitPct === undefined ? {} : { weeklyLimitPct: merged.weeklyLimitPct }),
  };
}

/** Read-only. Does not mark a refresh and does not call the webhook. */
export async function readDashboard(): Promise<Dashboard> {
  const bots: BotView[] = [];
  for (const spot of ROSTER) {
    const stored = await readStoredBot(spot.id);
    if (stored) bots.push({ ...stored, stored: true });
    else {
      const sample = sampleBot(spot.id);
      if (!sample) throw new Error(`missing sample for ${spot.name}`);
      bots.push({ ...sample, stored: false });
    }
  }
  const meta = await readUsageMeta();
  // Per-bot percentages describe independent bot quotas and cannot be added to
  // derive account-wide weekly usage. Only publish a weekly number when the
  // account-level usage record supplies it.
  const weekly = meta.weeklyLimitPct ?? 0;
  const sample = bots.some((bot) => bot.sample || !bot.stored);
  const newest = bots.reduce((max, bot) => Math.max(max, Date.parse(bot.updatedAt) || 0), 0);
  return {
    sample,
    updatedAt: newest ? new Date(newest).toISOString() : "",
    timezone: TZ,
    usage: {
      weeklyPct: weekly,
      weeklySource: meta.weeklyLimitPct === undefined ? "unavailable" : "account-limit",
      reset: meta.reset,
      onDemandPct: meta.onDemandPct,
      period: meta.period,
      note: sample
        ? `Sample snapshot for any spot not stored yet. ${meta.weeklyLimitPct === undefined ? "Account weekly usage is unavailable." : "Account weekly limit usage."}`
        : `${meta.weeklyLimitPct === undefined ? "Account weekly usage is unavailable." : "Account weekly limit usage."} Reading this file does not wake a bot.`,
    },
    bots,
  };
}

export async function writeBot(incoming: unknown): Promise<{ ok: true; bot: BotSection } | { ok: false; status: number; error: string }> {
  const id = incoming && typeof incoming === "object" && typeof (incoming as { id?: unknown }).id === "string"
    ? (incoming as { id: string }).id
    : "";
  const spot = rosterById(id);
  if (!spot) return { ok: false, status: 400, error: "Unknown bot id" };
  const existing = await readStoredBot(spot.id);
  const base = existing ?? emptySection(spot);
  const merged = mergeBot(base, incoming, new Date().toISOString(), Date.now(), crypto.randomBytes(4).toString("hex"));
  if (isFailure(merged)) return { ok: false, status: 400, error: merged.error };
  try {
    await writeJson(botPath(spot.id)!, merged.bot);
  } catch {
    return { ok: false, status: 503, error: "Storage is not connected" };
  }
  return { ok: true, bot: merged.bot };
}

export async function writeUsage(incoming: unknown): Promise<{ ok: true; usage: UsageMeta } | { ok: false; status: number; error: string }> {
  const current = await readUsageMeta();
  const merged = mergeUsage(current, incoming);
  if ("error" in merged) return { ok: false, status: 400, error: merged.error };
  try {
    await writeJson(USAGE_PATH, merged);
  } catch {
    return { ok: false, status: 503, error: "Storage is not connected" };
  }
  return { ok: true, usage: merged };
}

export async function lastRefreshAt(id: string): Promise<number> {
  const rel = refreshPath(id);
  if (!rel) return 0;
  const value = await readJson(rel);
  if (!value || typeof value !== "object") return 0;
  return Number((value as { at?: unknown }).at) || 0;
}

export async function markRefresh(id: string, at: number): Promise<void> {
  const rel = refreshPath(id);
  const spot = rosterById(id);
  if (!rel || !spot) return;
  await writeJson(rel, { at, id: spot.id });
}

export async function readInbox(id: string): Promise<{ refreshRequestedAt: number } | null> {
  const rel = inboxPath(id);
  if (!rel) return null;
  const value = await readJson(rel);
  if (!value || typeof value !== "object") return null;
  const at = Number((value as { refreshRequestedAt?: unknown }).refreshRequestedAt);
  if (!Number.isFinite(at) || at <= 0) return null;
  return { refreshRequestedAt: at };
}

export async function writeInbox(id: string, at: number): Promise<void> {
  const rel = inboxPath(id);
  if (!rel) throw new Error("Unknown bot id");
  await writeJson(rel, { refreshRequestedAt: at });
}
