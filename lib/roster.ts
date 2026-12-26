export type SpotDef = {
  key: string;
  slug: string;
  id: string;
  name: string;
  base: "red" | "blue";
  role: string;
  lead?: boolean;
  /** World position. Red faces +X, blue faces -X. */
  x: number;
  z: number;
  /** Feet height. Base courtyard, canyon floor, or the top of the middle rock. */
  deck: number;
  /** Yaw for a figure whose visor points along local +Z. PI/2 faces +X. */
  yaw: number;
  accent: string;
  /** Vivid armor color for the 3D Canyon Hub figure and pad ring. */
  color3d?: string;
  /** Body paint when it should not follow the team color. Nova wears tan armor on red team. */
  armor?: string;
  /** Low-poly body. Soldiers are the default. Echo is a tank. */
  vehicle?: "tank";
  /** When false, shootouts and idle skirmishes leave this spot parked. */
  fights?: boolean;
  /** Poll inbox instead of requiring a webhook. Sol only. */
  inbox?: "poll";
  /** Fallback plate position, percent of the viewport, used before WebGL reports a point. */
  fx: number;
  fy: number;
};

export const ROSTER: SpotDef[] = [
  {
    key: "1",
    slug: "vance",
    id: "crew-vance",
    name: "Vance",
    base: "red",
    role: "Commander",
    lead: true,
    x: -10.6,
    z: 0,
    deck: 0.46,
    yaw: Math.PI / 2,
    accent: "#e6c56a",
    color3d: "#e0342b",
    fx: 33,
    fy: 52,
  },
  {
    key: "2",
    slug: "jax",
    id: "crew-jax",
    name: "Jax",
    base: "red",
    role: "Scout",
    x: -0.2,
    z: 6.6,
    deck: 0.02,
    yaw: Math.PI / 2,
    accent: "#f3efe4",
    color3d: "#f08a1e",
    fx: 24,
    fy: 40,
  },
  {
    key: "3",
    slug: "mira",
    id: "crew-mira",
    name: "Mira",
    base: "red",
    role: "Technician",
    x: -11.3,
    z: -11.6,
    deck: 0.46,
    yaw: Math.PI / 2,
    accent: "#d5dbe3",
    color3d: "#8e1f33",
    fx: 23,
    fy: 68,
  },
  {
    key: "4",
    slug: "orin",
    id: "crew-orin",
    name: "Orin",
    base: "red",
    role: "Pilot",
    x: -10.9,
    z: 18,
    deck: 0.46,
    yaw: Math.PI / 2,
    accent: "#f0e2c4",
    color3d: "#f28cc0",
    fx: 40,
    fy: 31,
  },
  {
    key: "5",
    slug: "rhee",
    id: "crew-rhee",
    name: "Rhee",
    base: "blue",
    role: "Quartermaster",
    x: 7.0,
    z: -17.4,
    deck: 1.82,
    yaw: -Math.PI / 2,
    accent: "#d7f6ea",
    color3d: "#2f67cc",
    fx: 78,
    fy: 42,
  },
  {
    key: "6",
    slug: "kael",
    id: "crew-kael",
    name: "Kael",
    base: "blue",
    role: "Engineer",
    x: 10.8,
    z: 0.6,
    deck: 0.46,
    yaw: -Math.PI / 2,
    accent: "#d6e4ff",
    color3d: "#2ccfd6",
    fx: 68,
    fy: 66,
  },
  {
    key: "7",
    slug: "nova",
    id: "crew-nova",
    name: "Nova",
    base: "red",
    role: "Medic",
    x: -11,
    z: 9.6,
    deck: 0.46,
    yaw: Math.PI / 2,
    accent: "#c4453c",
    color3d: "#c9a45c",
    armor: "#c6a15a",
    fx: 34,
    fy: 43,
  },
  {
    key: "8",
    slug: "echo",
    id: "crew-echo",
    name: "Echo",
    base: "red",
    role: "AI Core",
    x: -16.2,
    z: 10.2,
    deck: 0.46,
    yaw: Math.PI / 2,
    accent: "#a3a04a",
    color3d: "#8a9440",
    vehicle: "tank",
    fx: 20,
    fy: 39,
  },
  {
    key: "9",
    slug: "sol",
    id: "sol-local",
    name: "Sol",
    base: "blue",
    role: "Analyst",
    lead: true,
    inbox: "poll",
    x: 11.4,
    z: -9.2,
    deck: 0.46,
    yaw: -Math.PI / 2,
    accent: "#8fd0ea",
    color3d: "#38e8ff",
    fx: 74,
    fy: 55,
  },
];

export function rosterById(id: string): SpotDef | null {
  return ROSTER.find((spot) => spot.id === id) || null;
}
