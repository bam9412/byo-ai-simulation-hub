// 2D Classic board (components/Canyon.tsx): where the overview / third-person camera goes
// when leaving the Doom first-person view.
//
// Leaving Doom used to restore the overview camera exactly as it was BEFORE entering Doom
// (or a bot-focus pose saved while in Doom). If the player walked somewhere else in
// first person, or had focused a Blue Base bot, the camera flew back to that stale spot
// (e.g. Blue Base) while the player avatar stayed where they actually were. If that saved
// camera had been captured mid-switch it could even be an eye-level first-person view,
// so the board looked stuck in first person.
//
// Now leaving Doom keeps the saved overview's angle, distance and zoom, but re-centres it
// on the player's CURRENT position, and rejects saved cameras that are not a real
// overhead overview (too low / too close), falling back to the default overview.

export type XYZ = { x: number; y: number; z: number };
export type CameraPose = { pos: XYZ; target: XYZ };

/** Smallest camera height above its target for a pose to count as an overhead overview. */
export const MIN_OVERVIEW_RISE = 4;
/** Smallest camera distance from its target for a pose to count as an overview. */
export const MIN_OVERVIEW_DISTANCE = 6;
/** Height of the overview look-at point above the player's feet. */
export const PLAYER_TARGET_HEIGHT = 1.0;

export function isOverheadOverview(pose: CameraPose | null | undefined): boolean {
  if (!pose) return false;
  const dx = pose.pos.x - pose.target.x;
  const dy = pose.pos.y - pose.target.y;
  const dz = pose.pos.z - pose.target.z;
  if (![dx, dy, dz].every(Number.isFinite)) return false;
  return dy >= MIN_OVERVIEW_RISE && Math.hypot(dx, dy, dz) >= MIN_OVERVIEW_DISTANCE;
}

/**
 * Overview camera framed on the player. Keeps the saved overview offset (orbit angle and
 * zoom) when that saved pose is a real overhead overview; otherwise uses the default
 * overview offset. The result always looks at the player's current position.
 */
export function overviewAroundPlayer(
  player: XYZ,
  saved: CameraPose | null | undefined,
  fallback: CameraPose,
): CameraPose & { usedSaved: boolean } {
  const useSaved = isOverheadOverview(saved);
  const source = useSaved ? (saved as CameraPose) : fallback;
  const ox = source.pos.x - source.target.x;
  const oy = source.pos.y - source.target.y;
  const oz = source.pos.z - source.target.z;
  const target = { x: player.x, y: player.y + PLAYER_TARGET_HEIGHT, z: player.z };
  return {
    pos: { x: target.x + ox, y: target.y + oy, z: target.z + oz },
    target,
    usedSaved: useSaved,
  };
}
