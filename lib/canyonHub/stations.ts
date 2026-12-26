// Stations in the canyon hub: one per bot, placed at the bot's existing world position
// from lib/roster.ts, plus a hidden door to Sol's PIN-locked secret room.
import { ROSTER, type SpotDef } from "../roster";
import { BASE_FLOOR_Y, ROOF_Y, terrainHeight } from "./terrain";

export type StationKind = "bot" | "secret-door" | "settings";

export type Station = {
  /** Bot id (same id the existing panels use) or "secret-door". */
  id: string;
  slug: string;
  label: string;
  kind: StationKind;
  base: "red" | "blue" | "none";
  x: number;
  z: number;
  /** Feet height (deck) from the roster, for drawing the station at the right level. */
  deck: number;
  level: "ground" | "roof";
  /** Feet height used by hub drawing and vertical interaction checks. */
  y: number;
  /** Interaction radius in world units. */
  radius: number;
};

export const SECRET_DOOR_ID = "secret-door";

/** Hidden in the canyon wall behind the blue outpost, past Sol. */
export const SECRET_DOOR_POS = { x: 17.5, z: -13.5 };

export function botStation(spot: SpotDef): Station {
  return {
    id: spot.id,
    slug: spot.slug,
    label: spot.name,
    kind: "bot",
    base: spot.base,
    x: spot.x,
    z: spot.z,
    deck: spot.deck,
    level: "ground",
    y: terrainHeight(spot.x, spot.z),
    radius: spot.vehicle === "tank" ? 3.2 : 2.4,
  };
}

export function stationBySlug(stations: Station[], slug: string): Station | undefined {
  return stations.find((station) => station.slug === slug);
}

export function hubStations(options: { includeSecretDoor?: boolean } = {}): Station[] {
  const list = ROSTER.map(botStation);
  const roofs: Record<string, { x: number; z: number }> = {};
  // Expanded 3D Hub ground spots: Red team clustered around expanded Red Base (-32, 7),
  // Blue team around expanded Blue Base (32, -8), all clear of ramps, doorways, and sandbags.
  const ground: Record<string, { x: number; z: number }> = {
    vance: { x: -19, z: 4 },
    jax: { x: -14, z: 10 },
    mira: { x: -24, z: -10 },
    orin: { x: -23, z: 21 },
    nova: { x: -27, z: 20 },
    echo: { x: -22, z: 26 },
    rhee: { x: 21, z: -21 },
    kael: { x: 36, z: 6 },
    sol: { x: 19, z: -11 },
  };
  for (const station of list) {
    if (roofs[station.slug]) {
      const p = roofs[station.slug];
      station.x = p.x; station.z = p.z; station.level = "roof"; station.y = ROOF_Y; station.deck = ROOF_Y;
    } else if (ground[station.slug]) {
      const p = ground[station.slug];
      station.x = p.x; station.z = p.z; station.y = terrainHeight(p.x, p.z);
    }
  }
  if (options.includeSecretDoor !== false) {
    list.push({
      id: SECRET_DOOR_ID,
      slug: SECRET_DOOR_ID,
      label: "???",
      kind: "secret-door",
      base: "none",
      x: 32,
      z: -8,
      deck: BASE_FLOOR_Y,
      level: "ground",
      y: BASE_FLOOR_Y,
      radius: 2.2,
    });
  }
  // The settings station is the red base's indoor workstation, reached from
  // the central ground-floor doorway. Keep the same E/click interaction.
  list.push({ id: "settings", slug: "settings", label: "Settings", kind: "settings", base: "red", x: -32, z: 7, deck: BASE_FLOOR_Y, level: "ground", y: BASE_FLOOR_Y, radius: 2.2 });
  return list;
}

/** Where the player starts: middle of the canyon floor, between the outposts. */
export const PLAYER_SPAWN = { x: 0, z: 0 };
