import { ROSTER, rosterById } from "./roster";
import type { BotSection, UsageMeta } from "./types";

// Generic sample board content for the public build. No personal data.
const RESET = "Mon 00:00 UTC";

const WORK: Record<string, string> = {
  vance: "Reviewing the crew's overnight reports and planning today's patrol routes.",
  jax: "Scouting the north ridge and mapping a new cave entrance.",
  mira: "Running diagnostics on the outpost sensor array.",
  orin: "Finishing preflight checks on the dropship at the orbital station.",
  rhee: "Sorting supply crates and updating the inventory checklist.",
  kael: "Tuning the rover suspension in the workshop.",
  nova: "Restocking the med bay and checking crew vitals.",
  echo: "Monitoring outpost telemetry from the patrol route.",
  sol: "Analyzing the overnight logs. Local chat only.",
};

function section(id: string): BotSection {
  const spot = rosterById(id);
  if (!spot) throw new Error("sample bot missing " + id);
  return {
    id: spot.id,
    name: spot.name,
    base: spot.base,
    role: spot.role,
    status: "active",
    work: WORK[spot.slug] || "On duty at the outpost.",
    next: "Waiting for your next instruction.",
    lines: ["On duty", spot.role, "Sample data"],
    pending: [],
    usagePct: 0,
    usageReset: RESET,
    goal: { label: "Patrols completed", current: 2, target: 5, due: "" },
    activity: [
      { time: "Today 08:00", text: spot.name + " checked in at the outpost." },
      { time: "Today 07:30", text: "Morning systems check complete." },
    ],
    tasks: [
      { text: "Morning outpost check", state: "done", owner: spot.name },
      { text: "Update the crew checklist", state: "doing", owner: spot.name },
    ],
    routines: [],
    revision: 1,
    writeId: "sample-" + spot.slug,
    sample: true,
    updatedAt: "2026-12-01T08:00:00Z",
  };
}

const BOTS: BotSection[] = ROSTER.map((spot) => section(spot.id));
const byId = new Map(BOTS.map((bot) => [bot.id, bot]));

export function sampleBot(id: string): BotSection | null {
  const bot = byId.get(id);
  return bot ? structuredClone(bot) : null;
}

export function sampleUsageMeta(): UsageMeta {
  return { reset: RESET, onDemandPct: 0, period: "" };
}

export function assertSampleRoster(): void {
  if (BOTS.length !== ROSTER.length) throw new Error("sample roster mismatch");
  for (const spot of ROSTER) {
    if (!byId.has(spot.id)) throw new Error("missing sample for " + spot.name);
  }
}
