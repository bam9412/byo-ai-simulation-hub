// Canyon hub sub-toggle. The hub is part of canyon mode, so it is only ever on when
// CANYON=1 (or NEXT_PUBLIC_CANYON=1) AND CANYON_HUB=1. Both are off by default, so the
// classic look and the current canyon redesign are unchanged unless both are set.
// Server-side only (reads process.env at request time, like the existing CANYON toggle).

type Env = Record<string, string | undefined>;

// Public build: the 3D hub is ON by default. Set CANYON=0 to open the 2D Classic board by default.
export function canyonLookEnabled(env: Env = process.env): boolean {
  return !(env.CANYON === "0" || env.NEXT_PUBLIC_CANYON === "0");
}

export function canyonHubEnabled(env: Env = process.env): boolean {
  return canyonLookEnabled(env) && env.CANYON_HUB !== "0";
}

/** Secret room routes answer 404 unless the hub is on AND a PIN hash is configured. */
export function secretRoomConfigured(env: Env = process.env): boolean {
  return canyonHubEnabled(env) && Boolean((env.CANYON_SECRET_PIN_HASH || "").trim());
}
