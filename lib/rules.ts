import { ROSTER, rosterById, type SpotDef } from "./roster";
import type {
  ActivityItem,
  BotSection,
  BotStatus,
  Goal,
  PendingItem,
  RoutineItem,
  RoutineState,
  TaskItem,
  TaskState,
  UsageMeta,
} from "./types";

export const REFRESH_WINDOW_MS = 5 * 60 * 1000;

export const LIMITS = {
  work: 400,
  next: 400,
  line: 160,
  lines: 6,
  what: 500,
  since: 40,
  id: 80,
  activityText: 240,
  activity: 15,
  task: 200,
  tasks: 24,
  routineName: 120,
  routineSchedule: 120,
  routineNote: 240,
  routines: 12,
  pending: 20,
  owner: 60,
  goal: 120,
  due: 40,
  usageReset: 80,
  items: 30,
  itemChars: 1000,
};

const STATUSES = new Set<BotStatus>(["active", "partial", "hold", "frozen"]);
const TASKS = new Set<TaskState>(["todo", "doing", "done"]);
const ROUTINES = new Set<RoutineState>(["on", "paused", "unknown"]);

export function refreshWaitMs(lastAt: number, now: number): number {
  if (!lastAt || lastAt < 0) return 0;
  return Math.max(0, REFRESH_WINDOW_MS - (now - lastAt));
}

export function scrub(input: string): string {
  return input
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, "[email]")
    .replace(/\b(?:\+?\d{1,3}[-.\s]?)?(?:\(?\d{3}\)?[-.\s]?)\d{3}[-.\s]?\d{4}\b/g, "[phone]")
    .replace(/\b(?:sk|pk|key|token|secret|bearer)[-_ :=]+[A-Za-z0-9._~+/=-]{12,}\b/gi, "[secret]")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "");
}

function hasOwn(obj: unknown, key: string): boolean {
  return !!obj && typeof obj === "object" && Object.prototype.hasOwnProperty.call(obj, key);
}

function cleanStr(value: unknown, max: number): string | undefined {
  if (typeof value !== "string") return undefined;
  return scrub(value).replace(/\s+/g, " ").trim().slice(0, max);
}

export function emptySection(spot: SpotDef): BotSection {
  return {
    id: spot.id,
    name: spot.name,
    base: spot.base,
    role: spot.role,
    status: "active",
    work: "",
    next: "",
    lines: [],
    pending: [],
    usagePct: 0,
    usageReset: "",
    activity: [],
    tasks: [],
    routines: [],
    revision: 0,
    writeId: "",
    updatedAt: "",
    sample: true,
  };
}

function parsePending(value: unknown): PendingItem[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const out: PendingItem[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") continue;
    const row = item as Record<string, unknown>;
    const id = cleanStr(row.id, LIMITS.id);
    const what = cleanStr(row.what, LIMITS.what);
    const since = cleanStr(row.since, LIMITS.since) || "";
    if (!id || !what) continue;
    out.push({ id, what, since });
    if (out.length >= LIMITS.pending) break;
  }
  return out;
}

function parseActivity(value: unknown): ActivityItem[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const out: ActivityItem[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") continue;
    const row = item as Record<string, unknown>;
    const time = cleanStr(row.time, LIMITS.since) || "";
    const text = cleanStr(row.text, LIMITS.activityText);
    if (!text) continue;
    out.push({ time, text });
    if (out.length >= LIMITS.activity) break;
  }
  return out;
}

function parseTasks(value: unknown): TaskItem[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const out: TaskItem[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") continue;
    const row = item as Record<string, unknown>;
    const text = cleanStr(row.text, LIMITS.task);
    const state = row.state;
    if (!text || typeof state !== "string" || !TASKS.has(state as TaskState)) continue;
    const owner = cleanStr(row.owner, LIMITS.owner);
    out.push(owner ? { text, state: state as TaskState, owner } : { text, state: state as TaskState });
    if (out.length >= LIMITS.tasks) break;
  }
  return out;
}

function parseRoutines(value: unknown): RoutineItem[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const out: RoutineItem[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") continue;
    const row = item as Record<string, unknown>;
    const id = cleanStr(row.id, LIMITS.id);
    const name = cleanStr(row.name, LIMITS.routineName);
    const schedule = cleanStr(row.schedule, LIMITS.routineSchedule) || "";
    const owner = cleanStr(row.owner, LIMITS.owner) || "";
    const state = row.state;
    if (!id || !name || typeof state !== "string" || !ROUTINES.has(state as RoutineState)) continue;
    const routine: RoutineItem = { id, owner, name, schedule, state: state as RoutineState };
    const lastRun = cleanStr(row.lastRun, LIMITS.since);
    const next = cleanStr(row.next, 40);
    const note = cleanStr(row.note, LIMITS.routineNote);
    if (lastRun) routine.lastRun = lastRun;
    if (row.lastResult === "ok" || row.lastResult === "fail") routine.lastResult = row.lastResult;
    if (next) routine.next = next;
    if (typeof row.perWeek === "number" && Number.isFinite(row.perWeek)) routine.perWeek = Math.max(0, Math.round(row.perWeek));
    if (note) routine.note = note;
    out.push(routine);
    if (out.length >= LIMITS.routines) break;
  }
  return out;
}

function parseLines(value: unknown): string[] | undefined {
  if (!Array.isArray(value)) return undefined;
  const out: string[] = [];
  for (const item of value) {
    const line = cleanStr(item, LIMITS.line);
    if (!line) continue;
    out.push(line);
    if (out.length >= LIMITS.lines) break;
  }
  return out;
}

function parseGoal(value: unknown): Goal | null | undefined {
  if (value == null) return null;
  if (!value || typeof value !== "object") return undefined;
  const row = value as Record<string, unknown>;
  const label = cleanStr(row.label, LIMITS.goal);
  const target = Number(row.target);
  if (!label || !Number.isFinite(target)) return undefined;
  const current = row.current == null ? null : Number(row.current);
  const goal: Goal = {
    label,
    current: current == null || !Number.isFinite(current) ? null : current,
    target,
  };
  const due = cleanStr(row.due, LIMITS.due);
  if (due) goal.due = due;
  return goal;
}

const CONTENT_KEYS = ["work", "next", "lines", "pending", "activity", "tasks", "routines", "goal"];

/**
 * Merge one bot section. Omitted fields stay as they are on `base`.
 * Name, base, and role always come from the allowlist. Revision is supplied by the server.
 */
export function mergeBot(
  base: BotSection,
  incoming: unknown,
  nowIso: string,
  revision: number,
  writeId: string,
): { ok: true; bot: BotSection } | { ok: false; error: string } {
  if (!incoming || typeof incoming !== "object" || Array.isArray(incoming)) {
    return { ok: false, error: "Bot section must be an object" };
  }
  const row = incoming as Record<string, unknown>;
  const id = typeof row.id === "string" ? row.id : "";
  const spot = rosterById(id);
  if (!spot) return { ok: false, error: "Unknown bot id" };
  if (base.id !== spot.id) return { ok: false, error: "Section does not match this bot" };

  const bot: BotSection = {
    ...base,
    id: spot.id,
    name: spot.name,
    base: spot.base,
    role: spot.role,
    pending: base.pending.slice(),
    lines: base.lines.slice(),
    activity: base.activity.slice(),
    tasks: base.tasks.slice(),
    routines: base.routines.slice(),
  };

  if (hasOwn(row, "status") && typeof row.status === "string" && STATUSES.has(row.status as BotStatus)) {
    bot.status = row.status as BotStatus;
  }
  if (hasOwn(row, "work")) {
    const work = cleanStr(row.work, LIMITS.work);
    if (work !== undefined) bot.work = work;
  }
  if (hasOwn(row, "next")) {
    const next = cleanStr(row.next, LIMITS.next);
    if (next !== undefined) bot.next = next;
  }
  if (hasOwn(row, "lines")) {
    const lines = parseLines(row.lines);
    if (lines) bot.lines = lines;
  }
  if (hasOwn(row, "pending")) {
    const pending = parsePending(row.pending);
    if (pending) bot.pending = pending;
  }
  if (hasOwn(row, "activity")) {
    const activity = parseActivity(row.activity);
    if (activity) bot.activity = activity;
  }
  if (hasOwn(row, "tasks")) {
    const tasks = parseTasks(row.tasks);
    if (tasks) bot.tasks = tasks;
  }
  if (hasOwn(row, "routines")) {
    const routines = parseRoutines(row.routines);
    if (routines) bot.routines = routines;
  }
  if (hasOwn(row, "goal")) {
    const goal = parseGoal(row.goal);
    if (goal === null) delete bot.goal;
    else if (goal) bot.goal = goal;
  }
  if (hasOwn(row, "usagePct")) {
    const n = Number(row.usagePct);
    if (Number.isFinite(n)) bot.usagePct = Math.round(Math.max(0, Math.min(100, n)) * 10) / 10;
  }
  if (hasOwn(row, "usageReset")) {
    const usageReset = cleanStr(row.usageReset, LIMITS.usageReset);
    if (usageReset !== undefined) bot.usageReset = usageReset;
  }
  if (hasOwn(row, "sample")) bot.sample = row.sample === true;
  else if (CONTENT_KEYS.some((key) => hasOwn(row, key))) bot.sample = false;

  bot.revision = revision;
  bot.writeId = writeId;
  bot.updatedAt = nowIso;
  return { ok: true, bot };
}

export function emptyUsage(): UsageMeta {
  return { reset: "", onDemandPct: 0, period: "" };
}

export function mergeUsage(current: UsageMeta, incoming: unknown): UsageMeta | { error: string } {
  if (!incoming || typeof incoming !== "object" || Array.isArray(incoming)) return { error: "Usage must be an object" };
  const row = incoming as Record<string, unknown>;
  const next: UsageMeta = { ...current };
  if (hasOwn(row, "reset")) {
    const reset = cleanStr(row.reset, LIMITS.usageReset);
    if (reset !== undefined) next.reset = reset;
  }
  if (hasOwn(row, "period")) {
    const period = cleanStr(row.period, LIMITS.usageReset);
    if (period !== undefined) next.period = period;
  }
  if (hasOwn(row, "onDemandPct")) {
    const n = Number(row.onDemandPct);
    if (Number.isFinite(n)) next.onDemandPct = Math.round(Math.max(0, Math.min(100, n)) * 10) / 10;
  }
  if (hasOwn(row, "weeklyLimitPct")) {
    const n = Number(row.weeklyLimitPct);
    if (Number.isFinite(n)) next.weeklyLimitPct = Math.round(Math.max(0, Math.min(100, n)) * 10) / 10;
  }
  return next;
}

export function botIdsInText(text: string): string[] {
  return ROSTER.filter((spot) => text.includes(spot.id)).map((spot) => spot.id);
}

export function commandItemOk(text: string): boolean {
  if (typeof text !== "string") return false;
  const trimmed = text.trim();
  if (!trimmed || trimmed.length > LIMITS.itemChars) return false;
  return botIdsInText(trimmed).length === 1;
}

/** One group per allowlisted bot, in roster order. Each item names exactly one id. */
export function groupItemsByBot(items: string[]): { id: string; items: string[] }[] {
  const buckets = new Map<string, string[]>();
  for (const item of items) {
    const ids = botIdsInText(item);
    if (ids.length !== 1) continue;
    const list = buckets.get(ids[0]) || [];
    list.push(item);
    buckets.set(ids[0], list);
  }
  return ROSTER.filter((spot) => buckets.has(spot.id)).map((spot) => ({ id: spot.id, items: buckets.get(spot.id) || [] }));
}
