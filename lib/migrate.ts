import crypto from "node:crypto";
import { importThread, type ChatMessage } from "./chat";
import { writeJson } from "./persist";
import { isFailure } from "./result";
import { rosterById } from "./roster";
import { emptySection, mergeBot } from "./rules";
import { writeUsage } from "./store";

export type ExportBundle = {
  data?: {
    usage?: unknown;
    bots?: unknown[];
  };
  chats?: Record<string, { botId?: string; messages?: unknown[] } | unknown[]>;
};

export type MigrateOptions = {
  includeSample?: boolean;
};

export type MigrateSummary = {
  usageImported: boolean;
  botsImported: number;
  botsSkippedSample: number;
  botsUnknown: number;
  messagesInserted: number;
  messagesSkipped: number;
};

export async function importExportBundle(
  bundle: ExportBundle,
  options: MigrateOptions = {},
): Promise<MigrateSummary> {
  const summary: MigrateSummary = {
    usageImported: false,
    botsImported: 0,
    botsSkippedSample: 0,
    botsUnknown: 0,
    messagesInserted: 0,
    messagesSkipped: 0,
  };

  if (bundle.data?.usage && typeof bundle.data.usage === "object") {
    const res = await writeUsage(bundle.data.usage);
    if (res.ok) summary.usageImported = true;
  }

  if (Array.isArray(bundle.data?.bots)) {
    for (const rawBot of bundle.data.bots) {
      if (!rawBot || typeof rawBot !== "object") continue;
      const botObj = rawBot as Record<string, unknown>;
      const id = typeof botObj.id === "string" ? botObj.id : "";
      const spot = rosterById(id);
      if (!spot) {
        summary.botsUnknown++;
        continue;
      }
      const isSampleOnly =
        botObj.stored === false || (botObj.stored === undefined && botObj.sample === true);
      if (!options.includeSample && isSampleOnly) {
        summary.botsSkippedSample++;
        continue;
      }
      const now =
        typeof botObj.updatedAt === "string" && botObj.updatedAt
          ? botObj.updatedAt
          : new Date().toISOString();
      const revision =
        typeof botObj.revision === "number" && Number.isFinite(botObj.revision)
          ? botObj.revision
          : Date.now();
      const writeId =
        typeof botObj.writeId === "string" && botObj.writeId
          ? botObj.writeId
          : crypto.randomBytes(4).toString("hex");
      const merged = mergeBot(emptySection(spot), botObj, now, revision, writeId);
      if (isFailure(merged)) continue;
      await writeJson(`outpost/bots/${spot.id}.json`, merged.bot);
      summary.botsImported++;
    }
  }

  if (bundle.chats && typeof bundle.chats === "object") {
    for (const [key, value] of Object.entries(bundle.chats)) {
      let botId = key;
      let rawMessages: unknown[] = [];
      if (Array.isArray(value)) {
        rawMessages = value;
      } else if (value && typeof value === "object") {
        const obj = value as { botId?: unknown; messages?: unknown };
        if (typeof obj.botId === "string" && obj.botId) botId = obj.botId;
        if (Array.isArray(obj.messages)) rawMessages = obj.messages;
      }
      const spot = rosterById(botId);
      if (!spot) continue;
      const res = await importThread(spot.id, rawMessages as ChatMessage[]);
      if (res.ok) {
        summary.messagesInserted += res.inserted;
        summary.messagesSkipped += res.skipped;
      }
    }
  }

  return summary;
}
