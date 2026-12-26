import crypto from "node:crypto";
import { getDb } from "./db";
import { storageMode } from "./persist";
import { rosterById } from "./roster";

export const CHAT_TEXT_MAX = 4000;
export const CHAT_HISTORY_MAX = 100;
export const CHAT_REPLY_TO_MAX = 80;

export type ChatRole = "user" | "bot";

export type ChatMessage = {
  id: string;
  botId: string;
  role: ChatRole;
  text: string;
  at: string;
  inReplyTo?: string;
  videoId?: string;
};

type MessageRow = {
  id: string;
  bot_id: string;
  role: string;
  text: string;
  at: string;
  in_reply_to: string | null;
  video_id: string | null;
};

export function clipThread(existing: ChatMessage[], next: ChatMessage): ChatMessage[] {
  return [...existing, next].slice(-CHAT_HISTORY_MAX);
}

function toChatMessage(row: MessageRow, botId: string): ChatMessage | null {
  if (row.bot_id !== botId || (row.role !== "user" && row.role !== "bot")) return null;
  if (typeof row.text !== "string" || typeof row.id !== "string") return null;
  const msg: ChatMessage = {
    id: row.id,
    botId,
    role: row.role,
    text: row.text.slice(0, CHAT_TEXT_MAX),
    at: typeof row.at === "string" ? row.at : "",
  };
  if (typeof row.in_reply_to === "string" && row.in_reply_to) {
    msg.inReplyTo = row.in_reply_to.slice(0, CHAT_REPLY_TO_MAX);
  }
  if (typeof row.video_id === "string" && row.video_id) {
    msg.videoId = row.video_id;
  }
  return msg;
}

export async function readThread(id: string): Promise<ChatMessage[] | null> {
  const spot = rosterById(id);
  if (!spot) return null;
  if (storageMode() === "none") return [];
  try {
    const rows = getDb()
      .prepare(
        `SELECT id, bot_id, role, text, at, in_reply_to, video_id
         FROM (
           SELECT seq, id, bot_id, role, text, at, in_reply_to, video_id
           FROM messages
           WHERE bot_id = ?
           ORDER BY at DESC, seq DESC
           LIMIT ?
         )
         ORDER BY at ASC, seq ASC`,
      )
      .all(spot.id, CHAT_HISTORY_MAX) as MessageRow[];
    const out: ChatMessage[] = [];
    for (const row of rows) {
      const msg = toChatMessage(row, spot.id);
      if (msg) out.push(msg);
    }
    return out;
  } catch {
    return [];
  }
}

export async function appendThread(
  message: ChatMessage,
): Promise<{ ok: true; message: ChatMessage } | { ok: false; status: number; error: string }> {
  const spot = rosterById(message.botId);
  if (!spot) return { ok: false, status: 400, error: "Unknown bot id" };
  if (typeof message.text !== "string" || message.text.length === 0 || message.text.length > CHAT_TEXT_MAX) {
    return { ok: false, status: 400, error: "Reply text must be 1 to 4000 characters" };
  }
  if (storageMode() === "none") {
    return { ok: false, status: 503, error: "Storage is not connected" };
  }
  const stored: ChatMessage = {
    id: message.id,
    botId: spot.id,
    role: message.role,
    text: message.text,
    at: message.at,
  };
  if (message.inReplyTo) stored.inReplyTo = message.inReplyTo.slice(0, CHAT_REPLY_TO_MAX);
  if (message.videoId) stored.videoId = message.videoId;
  try {
    getDb()
      .prepare(
        `INSERT INTO messages (id, bot_id, role, text, at, in_reply_to, video_id)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        stored.id,
        stored.botId,
        stored.role,
        stored.text,
        stored.at,
        stored.inReplyTo ?? null,
        stored.videoId ?? null,
      );
  } catch {
    return { ok: false, status: 503, error: "Storage is not connected" };
  }
  return { ok: true, message: stored };
}

/** Idempotently import messages for one allowlisted bot, preserving chronological order. */
export async function importThread(
  botId: string,
  messages: readonly ChatMessage[],
): Promise<{ ok: true; inserted: number; skipped: number } | { ok: false; error: string }> {
  const spot = rosterById(botId);
  if (!spot) return { ok: false, error: "Unknown bot id" };
  if (storageMode() === "none") return { ok: false, error: "Storage is not connected" };

  const valid = messages
    .filter(
      (m): m is ChatMessage =>
        !!m &&
        typeof m === "object" &&
        typeof m.id === "string" &&
        m.id.length > 0 &&
        (m.role === "user" || m.role === "bot") &&
        typeof m.text === "string" &&
        m.text.length > 0,
    )
    .map((m) => ({
      id: m.id,
      botId: spot.id,
      role: m.role,
      text: m.text.slice(0, CHAT_TEXT_MAX),
      at: typeof m.at === "string" ? m.at : "",
      inReplyTo: typeof m.inReplyTo === "string" && m.inReplyTo ? m.inReplyTo.slice(0, CHAT_REPLY_TO_MAX) : null,
      videoId: typeof m.videoId === "string" && m.videoId ? m.videoId : null,
    }))
    .sort((a, b) => a.at.localeCompare(b.at));

  const db = getDb();
  const stmt = db.prepare(
    `INSERT OR IGNORE INTO messages (id, bot_id, role, text, at, in_reply_to, video_id)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  );

  let inserted = 0;
  let skipped = 0;
  db.exec("BEGIN");
  try {
    for (const m of valid) {
      const res = stmt.run(m.id, m.botId, m.role, m.text, m.at, m.inReplyTo, m.videoId);
      if (Number(res.changes) > 0) inserted++;
      else skipped++;
    }
    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }

  return { ok: true, inserted, skipped };
}

export function newChatMessage(botId: string, role: ChatRole, text: string, inReplyTo?: string, videoId?: string): ChatMessage {
  return {
    id: crypto.randomBytes(8).toString("hex"),
    botId,
    role,
    text,
    at: new Date().toISOString(),
    ...(inReplyTo ? { inReplyTo: inReplyTo.slice(0, CHAT_REPLY_TO_MAX) } : {}),
    ...(videoId && /^[a-zA-Z0-9_-]{1,80}$/.test(videoId) ? { videoId } : {}),
  };
}
