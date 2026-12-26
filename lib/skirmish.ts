/** Shared clock so the volley, the impact voices, and the pose stay together. */
export const FIGHT_CLOCK = {
  exchangeMs: 3500,
  teamMs: 2500,
  impactMs: 400,
  returnFireMs: 1580,
  returnImpactMs: 1760,
  firstShot: 0.22,
  shotGap: 0.16,
  burst: 4,
  travel: 0.18,
  returnShot: 1.58,
  knock: 3.5,
};

export type SkirmishKind = "exchange" | "teamkill";

export type SkirmishCue = {
  token: number;
  attackerId: string;
  targetId: string;
  kind: SkirmishKind;
};

export type VoiceRef = { slug: string; line: string };

export type ShotVoices = {
  shooter: VoiceRef;
  target: VoiceRef;
  follow?: VoiceRef;
};

type Rule = {
  shooter?: string;
  target?: string;
  shooterLine?: string;
  targetLine?: string;
  follow?: VoiceRef;
};

// Wildcards first. Later rules overwrite the side they set.
const RULES: Rule[] = [
  { shooter: "orin", shooterLine: "pair-any" },
  { target: "nova", targetLine: "pair-hit", follow: { slug: "vance", line: "pair-nova" } },
  { shooter: "vance", target: "sol", targetLine: "pair-vance" },
  { shooter: "vance", target: "jax", shooterLine: "pair-jax" },
  { shooter: "jax", target: "vance", shooterLine: "pair-vance" },
  { shooter: "vance", target: "mira", targetLine: "pair-vance" },
  { shooter: "rhee", target: "kael", shooterLine: "pair-kael", targetLine: "pair-rhee" },
];

export function resolveShot(attacker: string, target: string, sameTeam: boolean): ShotVoices {
  let shooterLine = sameTeam ? "teamkill" : "taunt";
  let targetLine = sameTeam ? "teamhit" : "hit";
  let follow: VoiceRef | undefined;
  for (const rule of RULES) {
    if (rule.shooter && rule.shooter !== attacker) continue;
    if (rule.target && rule.target !== target) continue;
    if (rule.shooterLine) shooterLine = rule.shooterLine;
    if (rule.targetLine) targetLine = rule.targetLine;
    if (rule.follow) follow = rule.follow;
  }
  if (follow && (follow.slug === attacker || follow.slug === target)) follow = undefined;
  return {
    shooter: { slug: attacker, line: shooterLine },
    target: { slug: target, line: targetLine },
    ...(follow ? { follow } : {}),
  };
}

/** Idle skirmishes open with the idle quip when the shot would have been a plain taunt. */
export function openerLine(shot: ShotVoices, idle: boolean): string {
  if (idle && shot.shooter.line === "taunt") return "idle";
  return shot.shooter.line;
}
