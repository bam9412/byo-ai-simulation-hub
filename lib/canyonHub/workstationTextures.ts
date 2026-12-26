// Procedural canvas textures for the 3D Hub workstation monitors (Red & Blue Base).
//  - left side monitor:  tactical radar (sweep grid, range rings, blips, status readout)
//  - right side monitor: Outpost Hub canyon mini-map (bases, valley/creek/ridge, caves, bot blips)
//  - centre monitor:     tactical command console / terminal (default screen; custom uploads still override)
// Pure 2D drawing: no three.js import, so it can be unit-tested with a mock 2D context.
// 3D-only module: the 2D Classic board does not use it.

export type Team = "red" | "blue";
export type ScreenDot = { x: number; z: number; color: string; kind: "bot" | "player" | "remote" };
export type ScreenLandmark = { x: number; z: number; label: string; kind: "red" | "blue" | "cave" | "rover" };
export type MapBounds = { minX: number; maxX: number; minZ: number; maxZ: number };
export type ConsoleInfo = { contacts?: number; units?: number; clock?: string };

export type TeamPalette = {
  accent: string;
  accentSoft: string;
  accentDim: string;
  accentFaint: string;
  bg: string;
  bgGlow: string;
  label: string;
};

export function teamPalette(team: Team): TeamPalette {
  if (team === "red") {
    return {
      accent: "#ff5a48",
      accentSoft: "rgba(255, 90, 72, 0.55)",
      accentDim: "rgba(255, 90, 72, 0.22)",
      accentFaint: "rgba(255, 90, 72, 0.10)",
      bg: "#140605",
      bgGlow: "#2a0b08",
      label: "RED BASE",
    };
  }
  return {
    accent: "#4a96ff",
    accentSoft: "rgba(74, 150, 255, 0.55)",
    accentDim: "rgba(74, 150, 255, 0.22)",
    accentFaint: "rgba(74, 150, 255, 0.10)",
    bg: "#050a14",
    bgGlow: "#0a1730",
    label: "BLUE BASE",
  };
}

const TAU = Math.PI * 2;
const MONO = "monospace";

function scanlines(ctx: CanvasRenderingContext2D, w: number, h: number, alpha = 0.14) {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = "#000";
  for (let y = 0; y < h; y += 4) ctx.fillRect(0, y, w, 1.5);
  ctx.restore();
}

function vignette(ctx: CanvasRenderingContext2D, w: number, h: number, strength = 0.55) {
  const g = ctx.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.3, w / 2, h / 2, Math.max(w, h) * 0.72);
  g.addColorStop(0, "rgba(0,0,0,0)");
  g.addColorStop(1, "rgba(0,0,0," + strength + ")");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
}

function frame(ctx: CanvasRenderingContext2D, w: number, h: number, color: string, inset = 5, bracket = 26) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = 3;
  ctx.strokeRect(inset, inset, w - inset * 2, h - inset * 2);
  ctx.lineWidth = 6;
  const a = inset, b = inset + bracket, c = w - inset, d = w - inset - bracket;
  const e = h - inset, f = h - inset - bracket;
  ctx.beginPath();
  ctx.moveTo(a, b); ctx.lineTo(a, a); ctx.lineTo(b, a);
  ctx.moveTo(d, a); ctx.lineTo(c, a); ctx.lineTo(c, b);
  ctx.moveTo(c, f); ctx.lineTo(c, e); ctx.lineTo(d, e);
  ctx.moveTo(b, e); ctx.lineTo(a, e); ctx.lineTo(a, f);
  ctx.stroke();
  ctx.restore();
}

function pad2(n: number) { return String(n).padStart(2, "0"); }

/** Left side monitor: tactical radar. */
export function drawRadarTexture(
  ctx: CanvasRenderingContext2D, w: number, h: number, time: number,
  dots: ScreenDot[], origin: { x: number; z: number }, range: number, team: Team,
): void {
  const p = teamPalette(team);
  const s = Math.min(w, h) / 512; // scale strokes/fonts with canvas size
  const cx = w / 2, cy = h * 0.53, R = Math.min(w, h) * 0.40;

  // background with soft centre glow
  ctx.fillStyle = p.bg;
  ctx.fillRect(0, 0, w, h);
  const glow = ctx.createRadialGradient(cx, cy, R * 0.05, cx, cy, R * 1.1);
  glow.addColorStop(0, p.bgGlow);
  glow.addColorStop(1, p.bg);
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, w, h);

  // faint square sweep grid
  ctx.strokeStyle = p.accentFaint;
  ctx.lineWidth = 1 * s;
  const step = 32 * s;
  for (let x = 0; x <= w; x += step) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke(); }
  for (let y = 0; y <= h; y += step) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke(); }

  // range rings (fit inside R) with range labels
  ctx.lineWidth = 2 * s;
  for (const f of [0.25, 0.5, 0.75]) {
    ctx.strokeStyle = p.accentDim;
    ctx.beginPath(); ctx.arc(cx, cy, R * f, 0, TAU); ctx.stroke();
  }
  ctx.strokeStyle = p.accentSoft;
  ctx.lineWidth = 3 * s;
  ctx.beginPath(); ctx.arc(cx, cy, R, 0, TAU); ctx.stroke();
  ctx.font = Math.round(12 * s) + "px " + MONO;
  ctx.fillStyle = p.accentSoft;
  ctx.textAlign = "left";
  for (const f of [0.25, 0.5, 0.75]) ctx.fillText(String(Math.round(range * f)), cx + 4 * s, cy - R * f - 4 * s);

  // crosshair spanning only the circle
  ctx.strokeStyle = p.accentDim;
  ctx.lineWidth = 1.5 * s;
  ctx.beginPath();
  ctx.moveTo(cx - R, cy); ctx.lineTo(cx + R, cy);
  ctx.moveTo(cx, cy - R); ctx.lineTo(cx, cy + R);
  ctx.stroke();

  // short degree ticks just outside the outer ring (longer every 30deg, longest every 90deg) + labels
  ctx.save();
  ctx.translate(cx, cy);
  for (let i = 0; i < 72; i++) {
    const a = (i / 72) * TAU;
    const len = (i % 18 === 0 ? 16 : i % 6 === 0 ? 11 : 6) * s;
    ctx.strokeStyle = i % 6 === 0 ? p.accentSoft : p.accentDim;
    ctx.lineWidth = (i % 18 === 0 ? 3 : 1.5) * s;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * (R + 3 * s), Math.sin(a) * (R + 3 * s));
    ctx.lineTo(Math.cos(a) * (R + 3 * s + len), Math.sin(a) * (R + 3 * s + len));
    ctx.stroke();
  }
  ctx.restore();
  ctx.font = "bold " + Math.round(14 * s) + "px " + MONO;
  ctx.fillStyle = p.accent;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  for (let deg = 0; deg < 360; deg += 30) {
    const a = ((deg - 90) * Math.PI) / 180; // 000 at top, clockwise
    const rr = R + 30 * s;
    ctx.fillText(String(deg).padStart(3, "0"), cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
  }
  ctx.textBaseline = "alphabetic";

  // sweep trail: thin wedges behind the sweep, fading out
  const sweep = (time * 1.35) % TAU;
  ctx.save();
  ctx.beginPath(); ctx.arc(cx, cy, R, 0, TAU); ctx.clip();
  const trail = 1.2, steps = 24;
  for (let i = 0; i < steps; i++) {
    const a1 = sweep - (trail * i) / steps, a0 = sweep - (trail * (i + 1)) / steps;
    ctx.globalAlpha = 0.38 * (1 - i / steps);
    ctx.fillStyle = p.accent;
    ctx.beginPath(); ctx.moveTo(cx, cy); ctx.arc(cx, cy, R, a0, a1); ctx.closePath(); ctx.fill();
  }
  ctx.globalAlpha = 1;
  ctx.strokeStyle = "#ffffff";
  ctx.globalAlpha = 0.9;
  ctx.lineWidth = 2.5 * s;
  ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.cos(sweep) * R, cy + Math.sin(sweep) * R); ctx.stroke();
  ctx.restore();

  // blips (north-up), brighter right after the sweep passes
  let contacts = 0;
  for (const d of dots) {
    const dx = (d.x - origin.x) / range, dz = (d.z - origin.z) / range;
    if (dx * dx + dz * dz > 1) continue;
    contacts++;
    const bx = cx + dx * R, by = cy + dz * R;
    let delta = (sweep - Math.atan2(dz, dx)) % TAU; if (delta < 0) delta += TAU;
    const glowAmt = Math.max(0, 1 - delta / 1.6);
    ctx.save();
    ctx.globalAlpha = 0.4 + 0.6 * glowAmt;
    ctx.fillStyle = d.color;
    ctx.shadowColor = d.color;
    ctx.shadowBlur = (12 * glowAmt + 2) * s;
    ctx.beginPath();
    if (d.kind === "bot") ctx.arc(bx, by, 6 * s, 0, TAU);
    else { ctx.moveTo(bx, by - 8 * s); ctx.lineTo(bx + 7 * s, by + 6 * s); ctx.lineTo(bx - 7 * s, by + 6 * s); ctx.closePath(); }
    ctx.fill();
    if (d.kind !== "bot") {
      ctx.globalAlpha = 0.5 + 0.5 * glowAmt;
      ctx.strokeStyle = d.color;
      ctx.lineWidth = 2 * s;
      ctx.beginPath(); ctx.arc(bx, by, (11 + 3 * Math.sin(time * 5)) * s, 0, TAU); ctx.stroke();
    }
    ctx.restore();
  }

  // centre marker = this workstation
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(cx - 3 * s, cy - 3 * s, 6 * s, 6 * s);

  // status readout
  ctx.textAlign = "left";
  ctx.font = "bold " + Math.round(20 * s) + "px " + MONO;
  ctx.fillStyle = p.accent;
  ctx.fillText("TAC-RADAR // " + p.label, 16 * s, 30 * s);
  ctx.textAlign = "right";
  ctx.fillText("RNG " + Math.round(range) + "m", w - 16 * s, 30 * s);
  ctx.textAlign = "left";
  ctx.font = Math.round(16 * s) + "px " + MONO;
  ctx.fillStyle = p.accentSoft;
  ctx.fillText("CONTACTS " + pad2(contacts), 16 * s, h - 16 * s);
  ctx.textAlign = "center";
  ctx.fillText("MODE SEARCH", w / 2, h - 16 * s);
  ctx.textAlign = "right";
  const sweepDeg = Math.floor(((sweep * 180) / Math.PI) % 360);
  ctx.fillText("SWP " + String(sweepDeg).padStart(3, "0") + "\u00b0", w - 16 * s, h - 16 * s);
  ctx.textAlign = "left";

  scanlines(ctx, w, h);
  vignette(ctx, w, h);
  frame(ctx, w, h, p.accentSoft);
}

/** Right side monitor: top-down Outpost Hub canyon mini-map. */
export function drawMinimapTexture(
  ctx: CanvasRenderingContext2D, w: number, h: number, time: number,
  dots: ScreenDot[], landmarks: ScreenLandmark[], bounds: MapBounds, team: Team,
): void {
  const p = teamPalette(team);
  const s = Math.min(w, h) / 512;
  const padX = 30 * s, padTop = 46 * s, padBottom = 40 * s;
  const spanX = Math.max(1e-6, bounds.maxX - bounds.minX), spanZ = Math.max(1e-6, bounds.maxZ - bounds.minZ);
  // fit bounds with padding, keep aspect ratio, centred
  const sc = Math.min((w - padX * 2) / spanX, (h - padTop - padBottom) / spanZ);
  const ox = w / 2 - ((bounds.minX + bounds.maxX) / 2) * sc;
  const oz = padTop + (h - padTop - padBottom) / 2 - ((bounds.minZ + bounds.maxZ) / 2) * sc;
  const X = (x: number) => ox + x * sc, Z = (z: number) => oz + z * sc;

  // desert floor gradient
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, "#5a3a20"); g.addColorStop(0.5, "#8a5a30"); g.addColorStop(1, "#553620");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);

  // canyon wall bands top & bottom (north/south rims) with contour strokes
  const wallN = Z(-40), wallS = Z(40);
  ctx.fillStyle = "rgba(58, 34, 18, 0.72)";
  ctx.fillRect(0, 0, w, Math.max(0, wallN));
  ctx.fillRect(0, wallS, w, Math.max(0, h - wallS));
  ctx.lineWidth = 1.5 * s;
  for (let k = 0; k < 3; k++) {
    ctx.strokeStyle = "rgba(230, 180, 120, " + (0.28 - k * 0.07).toFixed(2) + ")";
    const offN = (10 + k * 12) * s, offS = (10 + k * 12) * s;
    ctx.beginPath();
    ctx.moveTo(0, wallN - offN);
    ctx.bezierCurveTo(w * 0.3, wallN - offN - 8 * s, w * 0.6, wallN - offN + 7 * s, w, wallN - offN - 3 * s);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, wallS + offS);
    ctx.bezierCurveTo(w * 0.35, wallS + offS + 8 * s, w * 0.65, wallS + offS - 6 * s, w, wallS + offS + 2 * s);
    ctx.stroke();
  }
  // ridge lines along the wall tops
  ctx.strokeStyle = "rgba(255, 214, 150, 0.35)";
  ctx.lineWidth = 2 * s;
  ctx.beginPath(); ctx.moveTo(0, wallN); ctx.bezierCurveTo(w * 0.3, wallN - 6 * s, w * 0.7, wallN + 5 * s, w, wallN); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(0, wallS); ctx.bezierCurveTo(w * 0.3, wallS + 6 * s, w * 0.7, wallS - 5 * s, w, wallS); ctx.stroke();

  // lighter sandy valley band
  ctx.fillStyle = "rgba(214, 168, 104, 0.42)";
  ctx.beginPath();
  ctx.moveTo(X(-95), Z(-32)); ctx.bezierCurveTo(X(-40), Z(-44), X(30), Z(-28), X(95), Z(-38));
  ctx.lineTo(X(95), Z(38)); ctx.bezierCurveTo(X(30), Z(46), X(-40), Z(32), X(-95), Z(40));
  ctx.closePath(); ctx.fill();

  // winding creek
  ctx.strokeStyle = "rgba(80, 160, 200, 0.85)";
  ctx.lineWidth = 6 * s;
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(X(-92), Z(2));
  ctx.bezierCurveTo(X(-50), Z(-10), X(-20), Z(12), X(10), Z(2));
  ctx.bezierCurveTo(X(40), Z(-8), X(65), Z(8), X(92), Z(-2));
  ctx.stroke();
  ctx.strokeStyle = "rgba(190, 230, 250, 0.45)";
  ctx.lineWidth = 2 * s;
  ctx.stroke();
  ctx.lineCap = "butt";

  // faint grid
  ctx.strokeStyle = "rgba(255, 225, 170, 0.14)";
  ctx.lineWidth = 1 * s;
  for (let x = Math.ceil(bounds.minX / 16) * 16; x <= bounds.maxX; x += 16) { ctx.beginPath(); ctx.moveTo(X(x), Z(bounds.minZ)); ctx.lineTo(X(x), Z(bounds.maxZ)); ctx.stroke(); }
  for (let z = Math.ceil(bounds.minZ / 16) * 16; z <= bounds.maxZ; z += 16) { ctx.beginPath(); ctx.moveTo(X(bounds.minX), Z(z)); ctx.lineTo(X(bounds.maxX), Z(z)); ctx.stroke(); }

  // landmarks
  ctx.textAlign = "center";
  for (const lm of landmarks) {
    const x = X(lm.x), z = Z(lm.z);
    ctx.font = "bold " + Math.round(15 * s) + "px " + MONO;
    if (lm.kind === "red" || lm.kind === "blue") {
      const col = lm.kind === "red" ? "#d8342f" : "#2f6fe0";
      ctx.fillStyle = col;
      ctx.strokeStyle = "#f4e6c8"; ctx.lineWidth = 2.5 * s;
      ctx.fillRect(x - 15 * s, z - 11 * s, 30 * s, 22 * s);
      ctx.strokeRect(x - 15 * s, z - 11 * s, 30 * s, 22 * s);
      // base roof cross detail
      ctx.strokeStyle = "rgba(255,255,255,0.55)"; ctx.lineWidth = 1.5 * s;
      ctx.beginPath(); ctx.moveTo(x - 15 * s, z); ctx.lineTo(x + 15 * s, z); ctx.stroke();
      ctx.fillStyle = "#fff4dc";
      ctx.fillText(lm.label || (lm.kind === "red" ? "RED BASE" : "BLUE BASE"), x, z - 17 * s);
    } else if (lm.kind === "cave") {
      ctx.fillStyle = "#140b06";
      ctx.beginPath(); ctx.arc(x, z, 9 * s, Math.PI, 0); ctx.lineTo(x + 9 * s, z + 4 * s); ctx.lineTo(x - 9 * s, z + 4 * s); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = "rgba(240, 216, 168, 0.6)"; ctx.lineWidth = 1.5 * s; ctx.stroke();
      ctx.fillStyle = "#f0d8a8";
      ctx.fillText(lm.label, x, z + 20 * s);
    } else {
      // rover: small outlined rectangle with wheels
      ctx.strokeStyle = "#d8e0b0"; ctx.lineWidth = 2 * s;
      ctx.strokeRect(x - 9 * s, z - 5 * s, 18 * s, 10 * s);
      ctx.fillStyle = "#2a3018";
      for (const wx of [-7, 7]) for (const wz of [-6, 6]) ctx.fillRect(x + (wx - 2) * s, z + (wz - 1.5) * s, 4 * s, 3 * s);
      ctx.fillStyle = "#e8f0c0";
      ctx.fillText(lm.label, x, z + 20 * s);
    }
  }

  // live dots
  for (const d of dots) {
    const x = X(d.x), z = Z(d.z);
    ctx.save();
    if (d.kind !== "bot") {
      const pulse = (9 + 4 * (0.5 + 0.5 * Math.sin(time * 5))) * s;
      ctx.strokeStyle = d.color; ctx.lineWidth = 2 * s; ctx.globalAlpha = 0.85;
      ctx.beginPath(); ctx.arc(x, z, pulse, 0, TAU); ctx.stroke();
      ctx.globalAlpha = 1;
    }
    ctx.fillStyle = d.color;
    ctx.strokeStyle = "#0a0604"; ctx.lineWidth = 1.5 * s;
    ctx.beginPath(); ctx.arc(x, z, (d.kind === "bot" ? 5 : 6) * s, 0, TAU); ctx.fill(); ctx.stroke();
    ctx.restore();
  }

  // compass rose with N
  const ccx = w - 40 * s, ccy = 62 * s, cr = 18 * s;
  ctx.strokeStyle = "rgba(255,235,190,0.8)"; ctx.lineWidth = 2 * s;
  ctx.beginPath(); ctx.arc(ccx, ccy, cr, 0, TAU); ctx.stroke();
  ctx.beginPath(); ctx.arc(ccx, ccy, cr * 0.45, 0, TAU); ctx.stroke();
  ctx.fillStyle = "#ff5a4a"; ctx.beginPath(); ctx.moveTo(ccx, ccy - cr + 2 * s); ctx.lineTo(ccx + 5 * s, ccy); ctx.lineTo(ccx - 5 * s, ccy); ctx.closePath(); ctx.fill();
  ctx.fillStyle = "#f4e6c8"; ctx.beginPath(); ctx.moveTo(ccx, ccy + cr - 2 * s); ctx.lineTo(ccx + 5 * s, ccy); ctx.lineTo(ccx - 5 * s, ccy); ctx.closePath(); ctx.fill();
  ctx.font = "bold " + Math.round(13 * s) + "px " + MONO;
  ctx.fillStyle = "#fff4dc"; ctx.textAlign = "center";
  ctx.fillText("N", ccx, ccy - cr - 4 * s);

  // header / footer
  ctx.textAlign = "left";
  ctx.font = "bold " + Math.round(20 * s) + "px " + MONO;
  ctx.fillStyle = "rgba(255,226,170,0.95)";
  ctx.fillText("OUTPOST HUB // TAC MAP", 16 * s, 30 * s);
  ctx.textAlign = "right";
  ctx.fillStyle = p.accent;
  ctx.fillText(p.label, w - 16 * s, 30 * s);
  ctx.textAlign = "left";
  ctx.font = Math.round(15 * s) + "px " + MONO;
  ctx.fillStyle = "rgba(255,226,170,0.8)";
  ctx.fillText("UNITS " + pad2(dots.length), 16 * s, h - 16 * s);
  ctx.textAlign = "right";
  ctx.fillText("GRID 16m", w - 16 * s, h - 16 * s);
  ctx.textAlign = "left";

  scanlines(ctx, w, h, 0.11);
  vignette(ctx, w, h, 0.5);
  frame(ctx, w, h, p.accent);
}

const CONSOLE_LOG = [
  "SYS BOOT OK",
  "UPLINK SECURE",
  "GRID SYNC 100%",
  "SHIELDS NOMINAL",
  "MOTION TRACK OK",
];

/** Centre monitor: crisp tactical command console / terminal. */
export function drawConsoleTexture(
  ctx: CanvasRenderingContext2D, w: number, h: number, time: number, team: Team, info?: ConsoleInfo,
): void {
  const p = teamPalette(team);
  const s = Math.min(w / 768, h / 408);
  ctx.fillStyle = p.bg;
  ctx.fillRect(0, 0, w, h);
  const glow = ctx.createRadialGradient(w / 2, h / 2, h * 0.1, w / 2, h / 2, w * 0.6);
  glow.addColorStop(0, p.bgGlow);
  glow.addColorStop(1, p.bg);
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, w, h);

  // faint background grid
  ctx.strokeStyle = p.accentFaint;
  ctx.lineWidth = 1;
  for (let x = 0; x < w; x += 24 * s) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke(); }
  for (let y = 0; y < h; y += 24 * s) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke(); }

  // header bar
  const headH = 52 * s;
  ctx.fillStyle = p.accentDim;
  ctx.fillRect(14 * s, 14 * s, w - 28 * s, headH);
  ctx.fillStyle = p.accent;
  ctx.fillRect(14 * s, 14 * s + headH, w - 28 * s, 3 * s);
  ctx.textBaseline = "middle";
  ctx.textAlign = "left";
  ctx.font = "bold " + Math.round(26 * s) + "px " + MONO;
  ctx.fillStyle = "#ffffff";
  ctx.fillText(p.label + " // COMMAND CONSOLE", 28 * s, 14 * s + headH / 2);
  // blinking status dot + ONLINE at top right (kept clear of the title)
  const blink = Math.floor(time * 2) % 2 === 0;
  const hy = 14 * s + headH / 2;
  ctx.font = "bold " + Math.round(18 * s) + "px " + MONO;
  ctx.textAlign = "right";
  ctx.fillStyle = p.accent;
  ctx.fillText("ONLINE", w - 28 * s, hy);
  ctx.globalAlpha = blink ? 1 : 0.35;
  ctx.fillStyle = "#5dff7a";
  ctx.beginPath(); ctx.arc(w - 112 * s, hy, 7 * s, 0, TAU); ctx.fill();
  ctx.globalAlpha = 1;

  const top = 14 * s + headH + 16 * s;
  const stripH = 44 * s;
  const bottom = h - 14 * s - stripH - 12 * s;
  const split = w * 0.56;

  // left log panel
  ctx.strokeStyle = p.accentDim; ctx.lineWidth = 2 * s;
  ctx.strokeRect(14 * s, top, split - 26 * s, bottom - top);
  ctx.font = "bold " + Math.round(14 * s) + "px " + MONO;
  ctx.fillStyle = p.accentSoft;
  ctx.textAlign = "left";
  ctx.fillText("SYSTEM LOG", 26 * s, top + 16 * s);
  const lineH = (bottom - top - 34 * s) / (CONSOLE_LOG.length + 1);
  ctx.font = Math.round(19 * s) + "px " + MONO;
  // reveal log lines one by one on a loop for a live-terminal feel
  const shown = Math.min(CONSOLE_LOG.length, Math.floor((time % 12) / 0.6) + 1);
  for (let i = 0; i < shown; i++) {
    ctx.fillStyle = i === shown - 1 ? "#ffffff" : "rgba(255,255,255,0.78)";
    ctx.fillText("> " + CONSOLE_LOG[i], 28 * s, top + 34 * s + lineH * (i + 0.5));
  }
  if (blink) {
    const cyTxt = top + 34 * s + lineH * (shown + 0.5);
    ctx.fillStyle = p.accent;
    ctx.fillRect(30 * s, cyTxt - 9 * s, 11 * s, 18 * s);
    ctx.fillStyle = p.accentSoft;
    ctx.fillText(">", 28 * s, cyTxt);
  }

  // right panel: signal bars + circle gauge
  const rx = split + 2 * s, rw = w - 14 * s - rx;
  ctx.strokeStyle = p.accentDim; ctx.lineWidth = 2 * s;
  ctx.strokeRect(rx, top, rw, bottom - top);
  ctx.font = "bold " + Math.round(14 * s) + "px " + MONO;
  ctx.fillStyle = p.accentSoft;
  ctx.fillText("SIGNAL", rx + 12 * s, top + 16 * s);
  ctx.textAlign = "right";
  ctx.fillText("PWR", rx + rw - 12 * s, top + 16 * s);
  ctx.textAlign = "left";
  const bars = 9;
  const bw = (rw * 0.52) / bars;
  const baseY = bottom - 16 * s;
  const maxH = bottom - top - 48 * s;
  for (let i = 0; i < bars; i++) {
    const v = 0.35 + 0.3 * Math.sin(time * 2.1 + i * 0.9) + 0.25 * Math.sin(time * 3.7 + i * 1.7 + 1);
    const bh = Math.max(6 * s, Math.min(1, Math.max(0.12, v)) * maxH);
    const x = rx + 12 * s + i * bw;
    ctx.fillStyle = p.accentFaint;
    ctx.fillRect(x, baseY - maxH, bw * 0.7, maxH);
    ctx.fillStyle = i > bars - 3 ? "#ffd166" : p.accent;
    ctx.globalAlpha = 0.9;
    ctx.fillRect(x, baseY - bh, bw * 0.7, bh);
    ctx.globalAlpha = 1;
  }
  // circle gauge
  const gx = rx + rw * 0.76, gy = top + (bottom - top) / 2 + 8 * s, gr = Math.min(rw * 0.2, (bottom - top) * 0.3);
  ctx.strokeStyle = p.accentDim; ctx.lineWidth = 7 * s;
  ctx.beginPath(); ctx.arc(gx, gy, gr, 0, TAU); ctx.stroke();
  const level = 0.62 + 0.18 * Math.sin(time * 0.8);
  ctx.strokeStyle = p.accent; ctx.lineWidth = 7 * s;
  ctx.beginPath(); ctx.arc(gx, gy, gr, -Math.PI / 2, -Math.PI / 2 + TAU * level); ctx.stroke();
  // gauge ticks
  ctx.strokeStyle = p.accentSoft; ctx.lineWidth = 1.5 * s;
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * TAU;
    ctx.beginPath(); ctx.moveTo(gx + Math.cos(a) * (gr + 6 * s), gy + Math.sin(a) * (gr + 6 * s)); ctx.lineTo(gx + Math.cos(a) * (gr + 11 * s), gy + Math.sin(a) * (gr + 11 * s)); ctx.stroke();
  }
  const needle = -Math.PI / 2 + TAU * level;
  ctx.strokeStyle = "#ffffff"; ctx.lineWidth = 2 * s;
  ctx.beginPath(); ctx.moveTo(gx, gy); ctx.lineTo(gx + Math.cos(needle) * gr * 0.85, gy + Math.sin(needle) * gr * 0.85); ctx.stroke();
  ctx.font = "bold " + Math.round(15 * s) + "px " + MONO;
  ctx.fillStyle = "#ffffff"; ctx.textAlign = "center";
  ctx.fillText(Math.round(level * 100) + "%", gx, gy + gr + 22 * s > bottom - 6 * s ? gy : gy + gr * 0.55);
  ctx.textAlign = "left";

  // bottom status strip
  const sy = h - 14 * s - stripH;
  ctx.fillStyle = p.accentDim;
  ctx.fillRect(14 * s, sy, w - 28 * s, stripH);
  ctx.fillStyle = p.accent;
  ctx.fillRect(14 * s, sy - 3 * s, w - 28 * s, 2 * s);
  ctx.font = "bold " + Math.round(18 * s) + "px " + MONO;
  ctx.fillStyle = "#ffffff";
  const my = sy + stripH / 2;
  ctx.fillText("CONTACTS " + pad2(info?.contacts ?? 0), 28 * s, my);
  ctx.textAlign = "center";
  ctx.fillText("UNITS " + pad2(info?.units ?? 0), w / 2, my);
  ctx.textAlign = "right";
  ctx.fillText(info?.clock ?? "00:00", w - 28 * s, my);
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  // divider lines between strip fields
  ctx.strokeStyle = p.accentSoft; ctx.lineWidth = 1.5 * s;
  ctx.beginPath();
  ctx.moveTo(w * 0.34, sy + 8 * s); ctx.lineTo(w * 0.34, sy + stripH - 8 * s);
  ctx.moveTo(w * 0.66, sy + 8 * s); ctx.lineTo(w * 0.66, sy + stripH - 8 * s);
  ctx.stroke();

  scanlines(ctx, w, h, 0.12);
  vignette(ctx, w, h, 0.5);
  frame(ctx, w, h, p.accent, 5 * s, 30 * s);
}
