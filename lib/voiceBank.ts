import catalog from "./voice-catalog.json";

type Row = { text: string; en?: string };
const LINES = catalog as Record<string, Record<string, Row>>;

/** Trigger categories. A clip id is either the category itself (the original clip) or "<category>-<n>". */
export const VOICE_CATEGORIES = ["greeting", "idle", "working", "done", "taunt", "hit", "teamkill", "teamhit", "respawn"] as const;

export function categoryOf(line: string): string {
  const m = /^([a-z]+)(?:-\d+)?$/.exec(line);
  if (m && (VOICE_CATEGORIES as readonly string[]).includes(m[1])) return m[1];
  return line;
}

/** Every clip id that can answer this trigger for this bot (original first, then variants). */
export function voicePool(slug: string, line: string): string[] {
  const book = LINES[slug];
  if (!book) return [];
  const cat = categoryOf(line);
  const keys = Object.keys(book).filter((key) => key === cat || (key.startsWith(cat + "-") && /^\d+$/.test(key.slice(cat.length + 1))));
  if (keys.length) return keys;
  return book[line] ? [line] : [];
}

const lastPick = new Map<string, string>();

/** Random pick from the pool that avoids the clip played last time for the same bot + trigger. */
export function pickVoiceLine(slug: string, line: string, random: () => number = Math.random): string {
  const pool = voicePool(slug, line);
  if (pool.length === 0) return line;
  if (pool.length === 1) return pool[0];
  const key = `${slug}|${categoryOf(line)}`;
  const last = lastPick.get(key);
  const choices = last ? pool.filter((id) => id !== last) : pool;
  const pick = choices[Math.min(choices.length - 1, Math.floor(random() * choices.length))];
  lastPick.set(key, pick);
  return pick;
}

export function voiceRow(slug: string, id: string): Row | undefined {
  return LINES[slug]?.[id];
}

export function voiceCaptionText(slug: string, id: string): string {
  const row = voiceRow(slug, id);
  if (!row) return id;
  return row.en ? `${row.text} — ${row.en}` : row.text;
}
