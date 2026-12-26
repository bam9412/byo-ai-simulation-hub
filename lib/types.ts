export type BotStatus = "active" | "partial" | "hold" | "frozen";
export type TaskState = "todo" | "doing" | "done";
export type RoutineState = "on" | "paused" | "unknown";

export type PendingItem = { id: string; what: string; since: string };
export type ActivityItem = { time: string; text: string };
export type TaskItem = { text: string; state: TaskState; owner?: string };
export type RoutineItem = {
  id: string;
  owner: string;
  name: string;
  schedule: string;
  state: RoutineState;
  lastRun?: string;
  lastResult?: "ok" | "fail";
  next?: string;
  perWeek?: number;
  note?: string;
};
export type Goal = { label: string; current: number | null; target: number; due?: string };

/** One bot's section. The server owns id, name, base, role, revision, writeId, and updatedAt. */
export type BotSection = {
  id: string;
  name: string;
  base: "red" | "blue";
  role: string;
  status: BotStatus;
  work: string;
  next: string;
  lines: string[];
  pending: PendingItem[];
  usagePct: number;
  usageReset: string;
  goal?: Goal;
  activity: ActivityItem[];
  tasks: TaskItem[];
  routines: RoutineItem[];
  revision: number;
  writeId: string;
  updatedAt: string;
  sample: boolean;
};

export type BotView = BotSection & { stored: boolean };

export type UsageMeta = {
  reset: string;
  onDemandPct: number;
  period: string;
  weeklyLimitPct?: number;
};

export type UsageView = UsageMeta & {
  weeklyPct: number;
  weeklySource: "account-limit" | "unavailable";
  note: string;
};

export type Dashboard = {
  sample: boolean;
  updatedAt: string;
  timezone: string;
  usage: UsageView;
  bots: BotView[];
};
