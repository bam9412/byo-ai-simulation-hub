import * as THREE from "three";
import {
  drawRadarTexture,
  drawMinimapTexture,
  drawConsoleTexture,
  type Team,
  type ScreenDot,
  type ScreenLandmark,
} from "./workstationTextures";

/**
 * Animated monitor displays for the Red & Blue Base 3D workstations (workstation-2.glb):
 *  - left side monitor:  tactical radar (sweep grid, range rings, blips, status readout)
 *  - right side monitor: top-down Outpost Hub mini-map (bases, valley/creek/ridge, caves, live dots)
 *  - centre monitor:     tactical command console (used as the default screen; custom uploads override it)
 * Each base gets its own team-tinted set. All are canvas textures redrawn at a throttled ~6 FPS.
 * Drawing lives in ./workstationTextures (Sol draft, hardened). 3D-only: the 2D Classic board is untouched.
 */
export type MapDot = ScreenDot;
export type Landmark = ScreenLandmark;
export type { Team };

export type TeamDisplays = {
  radar: THREE.MeshStandardMaterial;
  minimap: THREE.MeshStandardMaterial;
  console: THREE.MeshStandardMaterial;
};

export type SideDisplays = {
  /** Shared fallback set (kept for callers that don't pick a team). */
  radar: THREE.MeshStandardMaterial;
  minimap: THREE.MeshStandardMaterial;
  forTeam: (team: Team) => TeamDisplays;
  update: (time: number, dots: MapDot[], force?: boolean) => void;
  dispose: () => void;
};

const REDRAW_INTERVAL = 1 / 6; // ~6 FPS
const SIDE_SIZE = 512;
const CONSOLE_W = 768, CONSOLE_H = 408; // matches centre plane aspect 0.705 / 0.375

function makeScreenMaterial(tex: THREE.CanvasTexture): THREE.MeshStandardMaterial {
  return new THREE.MeshStandardMaterial({ map: tex, emissive: "#ffffff", emissiveMap: tex, emissiveIntensity: 0.85, roughness: 0.28, metalness: 0.05 });
}

type Screen = { canvas: HTMLCanvasElement; tex: THREE.CanvasTexture; mat: THREE.MeshStandardMaterial };

function makeScreen(w: number, h: number): Screen {
  const canvas = document.createElement("canvas");
  canvas.width = w; canvas.height = h;
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.anisotropy = 4;
  return { canvas, tex, mat: makeScreenMaterial(tex) };
}

export function createSideDisplays(landmarks: Landmark[]): SideDisplays | null {
  if (typeof document === "undefined") return null;
  const sets = {} as Record<Team, { radar: Screen; minimap: Screen; console: Screen; displays: TeamDisplays }>;
  for (const team of ["red", "blue"] as Team[]) {
    const radar = makeScreen(SIDE_SIZE, SIDE_SIZE);
    const minimap = makeScreen(SIDE_SIZE, SIDE_SIZE);
    const consoleScreen = makeScreen(CONSOLE_W, CONSOLE_H);
    sets[team] = { radar, minimap, console: consoleScreen, displays: { radar: radar.mat, minimap: minimap.mat, console: consoleScreen.mat } };
  }
  const bounds = { minX: -92, maxX: 92, minZ: -66, maxZ: 66 };
  let last = -Infinity;

  const drawTeam = (team: Team, time: number, dots: MapDot[]) => {
    const set = sets[team];
    const rc = set.radar.canvas.getContext("2d");
    if (rc) {
      // Radar centred on the canyon midpoint so both bases share one tactical picture.
      drawRadarTexture(rc, SIDE_SIZE, SIDE_SIZE, time, dots, { x: 0, z: 0 }, 95, team);
      set.radar.tex.needsUpdate = true;
    }
    const mc = set.minimap.canvas.getContext("2d");
    if (mc) {
      drawMinimapTexture(mc, SIDE_SIZE, SIDE_SIZE, time, dots, landmarks, bounds, team);
      set.minimap.tex.needsUpdate = true;
    }
    const cc = set.console.canvas.getContext("2d");
    if (cc) {
      const contacts = dots.filter(d => Math.hypot(d.x, d.z) <= 95).length;
      const now = new Date();
      const clock = String(now.getHours()).padStart(2, "0") + ":" + String(now.getMinutes()).padStart(2, "0");
      drawConsoleTexture(cc, CONSOLE_W, CONSOLE_H, time, team, { contacts, units: dots.length, clock });
      set.console.tex.needsUpdate = true;
    }
  };

  const update = (time: number, dots: MapDot[], force = false) => {
    if (!force && time - last < REDRAW_INTERVAL) return;
    last = time;
    drawTeam("red", time, dots);
    drawTeam("blue", time, dots);
  };
  update(0, [], true);

  return {
    radar: sets.red.displays.radar,
    minimap: sets.red.displays.minimap,
    forTeam: (team: Team) => sets[team].displays,
    update,
    dispose() {
      for (const team of ["red", "blue"] as Team[]) {
        for (const s of [sets[team].radar, sets[team].minimap, sets[team].console]) { s.tex.dispose(); s.mat.dispose(); }
      }
    },
  };
}
