// Classic blocky Doom-style first-person rifle viewmodel for the 320x180 PS5 raycaster canvas.
// Drafted by Sol (qwen2.5-coder:14b), then polished: centered rifle, perspective taper,
// outlined glove, correct crosshair ticks, spark draw order, tracer aimed at the crosshair.
// Pure fillRect pixel art: no WebGL, no images.

export type RifleState = { bob: number; moving: boolean; fireT: number; hit: boolean };

export function drawRifle(ctx: CanvasRenderingContext2D, w: number, h: number, s: RifleState): void {
  const u = Math.max(1, Math.round(h / 60)); // 3px on a 180px-tall canvas
  const bobX = s.moving ? Math.round(Math.sin(s.bob) * u) : 0;
  const bobY = s.moving ? Math.round(Math.abs(Math.cos(s.bob)) * u * 0.75) : 0;
  const kick = s.fireT < 0.18 ? Math.round((1 - s.fireT / 0.18) * u * 2) : 0;
  const cx = Math.round(w / 2 + w * 0.03 + bobX); // slightly right of center, Doom style
  const oy = bobY + kick;
  const OUT = "#0d0d0f";

  const rect = (x: number, y: number, ww: number, hh: number, color: string) => {
    ctx.fillStyle = color;
    ctx.fillRect(Math.round(x), Math.round(y), Math.max(1, Math.round(ww)), Math.max(1, Math.round(hh)));
  };
  // outlined block
  const block = (x: number, y: number, ww: number, hh: number, color: string) => {
    rect(x - u * 0.5, y - u * 0.5, ww + u, hh + u, OUT);
    rect(x, y, ww, hh, color);
  };

  const tipY = h * 0.47 + oy;

  // Barrel (narrow, with highlight stripe and front sight)
  block(cx - u, tipY, 2 * u, h * 0.17, "#3a3d42");
  rect(cx - u, tipY + u * 0.5, u * 0.5, h * 0.15, "#6b7078");
  block(cx - u * 0.5, tipY - u, u, u, "#15171a");

  // Handguard
  const hgY = h * 0.63 + oy;
  block(cx - 2.5 * u, hgY, 5 * u, h * 0.12, "#2b2d31");
  rect(cx - 2.5 * u, hgY + u, 5 * u, u * 0.5, "#454950");
  rect(cx - 2.5 * u, hgY + h * 0.06, 5 * u, u * 0.5, "#1a1c1f");

  // Green armored glove gripping the handguard from the left, forearm down to the bottom
  block(cx - 6 * u, hgY + h * 0.02, 3.5 * u, h * 0.1, "#3f6a2c");
  rect(cx - 6 * u, hgY + h * 0.02, 3.5 * u, u * 0.6, "#5a8c3e");
  block(cx - 7.5 * u, hgY + h * 0.1, 5 * u, h, "#345a25");
  rect(cx - 7.5 * u, hgY + h * 0.1, u, h, "#4a7833");

  // Receiver
  const rcY = h * 0.75 + oy;
  block(cx - 3.5 * u, rcY, 7 * u, h * 0.13, "#4a4e55");
  rect(cx - 3.5 * u, rcY + u * 0.5, 7 * u, u * 0.5, "#6b7078");
  rect(cx + 1.5 * u, rcY + h * 0.05, u, u, "#b33a32");
  // magazine
  block(cx - 1.5 * u, rcY + h * 0.12, 3 * u, h * 0.1, "#1f2124");

  // Grip / stock down to the bottom edge
  const gpY = h * 0.87 + oy;
  block(cx - 2 * u, gpY, 5 * u, h - gpY + u, "#5a3a22");
  rect(cx - 2 * u, gpY, u, h - gpY + u, "#7a5232");

  // Muzzle flash
  if (s.fireT < 0.12) {
    const fy = tipY - u;
    rect(cx - 3 * u, fy - u, 6 * u, 2 * u, "#ff6a1a");
    rect(cx - u, fy - 3 * u, 2 * u, 6 * u, "#ff6a1a");
    rect(cx - 2 * u, fy - 2 * u, 4 * u, 4 * u, "#ffb02e");
    rect(cx - u, fy - u, 2 * u, 2 * u, "#fff27a");
    rect(cx - u * 0.5, fy - u * 0.5, u, u, "#ffffff");
  }

  // Tracer from the barrel tip up to the crosshair
  if (s.fireT < 0.14) {
    const tx = w / 2;
    const ty = h / 2;
    const sx = cx;
    const sy = tipY - 2 * u;
    for (let i = 1; i <= 6; i++) {
      const t = i / 7;
      rect(sx + (tx - sx) * t, sy + (ty - sy) * t, u * 0.6, u * 0.6, i % 2 ? "#fff6b0" : "#ffe066");
    }
  }

  // Hit spark at the crosshair (yellow behind, white center on top)
  if (s.hit && s.fireT < 0.16) {
    const g = Math.round(u * (1 + (s.fireT / 0.16) * 1.5));
    const mx = Math.floor(w / 2);
    const my = Math.floor(h / 2);
    rect(mx - g * 2, my - u * 0.25, g * 4, u * 0.5, "#ffe066");
    rect(mx - u * 0.25, my - g * 2, u * 0.5, g * 4, "#ffe066");
    rect(mx - g, my - g, g * 2, g * 2, "#fff27a");
    rect(mx - u * 0.5, my - u * 0.5, u, u, "#ffffff");
  }

  // Crisp crosshair: four short ticks with a gap, dark outline behind white
  const mx = Math.floor(w / 2);
  const my = Math.floor(h / 2);
  const tick = (x: number, y: number, ww: number, hh: number) => {
    rect(x - 1, y - 1, ww + 2, hh + 2, "#000000");
    rect(x, y, ww, hh, "#ffffff");
  };
  tick(mx, my - 6, 1, 4);
  tick(mx, my + 3, 1, 4);
  tick(mx - 6, my, 4, 1);
  tick(mx + 3, my, 4, 1);
}
