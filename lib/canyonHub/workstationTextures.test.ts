import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  teamPalette,
  drawRadarTexture,
  drawMinimapTexture,
  drawConsoleTexture,
  type ScreenDot,
  type ScreenLandmark,
  type Team,
} from "./workstationTextures";

type Call = { name: string; args: unknown[] };

/** Records every 2D call; gradient factories return a recorder; unknown methods are no-ops. */
class MockCtx {
  calls: Call[] = [];
  private props: Record<string, unknown> = {};
  constructor() {
    return new Proxy(this, {
      get: (target, prop) => {
        if (prop in target || typeof prop === "symbol") return (target as unknown as Record<string | symbol, unknown>)[prop];
        const name = String(prop);
        return (...args: unknown[]) => {
          target.calls.push({ name, args });
          if (name === "createLinearGradient" || name === "createRadialGradient") {
            return { addColorStop: (o: number, c: string) => { target.calls.push({ name: "addColorStop", args: [o, c] }); } };
          }
          if (name === "measureText") return { width: 10 } as TextMetrics;
          return undefined;
        };
      },
      set: (target, prop, value) => {
        target.props[String(prop)] = value;
        target.calls.push({ name: "set:" + String(prop), args: [value] });
        return true;
      },
    });
  }
  texts() { return this.calls.filter(c => c.name === "fillText").map(c => String(c.args[0])); }
  styles() { return this.calls.filter(c => c.name.startsWith("set:")).map(c => String(c.args[0])); }
  count(name: string) { return this.calls.filter(c => c.name === name).length; }
}

const mock = () => new MockCtx();
const plain = (_k: string, v: unknown) => (typeof v === "object" && v !== null && !Array.isArray(v) ? "<gradient>" : v);
const as2d = (m: MockCtx) => m as unknown as CanvasRenderingContext2D;

const dots: ScreenDot[] = [
  { x: 10, z: -5, color: "#ff4a3d", kind: "bot" },
  { x: -20, z: 8, color: "#3f8cff", kind: "bot" },
  { x: 0, z: 0, color: "#7dffa8", kind: "player" },
  { x: 500, z: 500, color: "#ffe066", kind: "remote" }, // out of radar range
];
const landmarks: ScreenLandmark[] = [
  { x: -60, z: -20, label: "RED BASE", kind: "red" },
  { x: 60, z: 20, label: "BLUE BASE", kind: "blue" },
  { x: 30, z: -40, label: "CAVE", kind: "cave" },
  { x: 10, z: 14, label: "ROVER", kind: "rover" },
];
const bounds = { minX: -92, maxX: 92, minZ: -66, maxZ: 66 };

describe("workstationTextures", () => {
  it("team palettes are distinct and labelled", () => {
    assert.equal(teamPalette("red").label, "RED BASE");
    assert.equal(teamPalette("blue").label, "BLUE BASE");
    assert.notEqual(teamPalette("red").accent, teamPalette("blue").accent);
    assert.notEqual(teamPalette("red").bg, teamPalette("blue").bg);
  });

  for (const team of ["red", "blue"] as Team[]) {
    it("radar draws rings, sweep trail, blips and readout (" + team + ")", () => {
      const m = mock();
      assert.doesNotThrow(() => drawRadarTexture(as2d(m), 512, 512, 3.2, dots, { x: 0, z: 0 }, 95, team));
      const texts = m.texts();
      assert.ok(texts.includes("TAC-RADAR // " + teamPalette(team).label));
      assert.ok(texts.includes("RNG 95m"));
      assert.ok(texts.includes("CONTACTS 03"), "counts only dots within range: " + texts.join("|"));
      assert.ok(texts.some(t => /^SWP \d{3}\u00b0$/.test(t)), "sweep readout modulo 360");
      assert.ok(m.count("arc") >= 4, "range rings");
      assert.ok(m.count("clip") >= 1, "sweep trail clipped to circle");
      assert.ok(m.styles().includes("#ff4a3d") && m.styles().includes("#3f8cff"), "blips use dot.color");
      assert.ok(m.styles().includes(teamPalette(team).bg), "team tinted background");
    });

    it("mini-map draws bases, landmarks, creek and dots (" + team + ")", () => {
      const m = mock();
      assert.doesNotThrow(() => drawMinimapTexture(as2d(m), 512, 512, 1.5, dots, landmarks, bounds, team));
      const texts = m.texts();
      assert.ok(texts.includes("OUTPOST HUB // TAC MAP"));
      assert.ok(texts.includes("RED BASE") && texts.includes("BLUE BASE"));
      assert.ok(texts.includes("CAVE") && texts.includes("ROVER"));
      assert.ok(texts.includes("N"));
      assert.ok(texts.includes("UNITS 04"));
      assert.ok(m.styles().includes("#d8342f") && m.styles().includes("#2f6fe0"), "base squares keep team colours");
      assert.ok(m.styles().includes("#7dffa8"), "dots use dot.color");
      assert.ok(m.count("bezierCurveTo") >= 3, "winding creek + valley curves");
    });

    it("console draws header, log, status strip (" + team + ")", () => {
      const m = mock();
      assert.doesNotThrow(() => drawConsoleTexture(as2d(m), 768, 408, 4, team, { contacts: 3, units: 4, clock: "03:45" }));
      const texts = m.texts();
      assert.ok(texts.includes(teamPalette(team).label + " // COMMAND CONSOLE"));
      assert.ok(texts.includes("ONLINE"));
      assert.ok(texts.some(t => t.startsWith("> ")), "log lines prefixed with >");
      assert.ok(texts.includes("CONTACTS 03"));
      assert.ok(texts.includes("UNITS 04"));
      assert.ok(texts.includes("03:45"));
    });
  }

  it("drawing is deterministic for a given time", () => {
    const a = mock(), b = mock();
    drawRadarTexture(as2d(a), 512, 512, 7.7, dots, { x: 0, z: 0 }, 95, "red");
    drawRadarTexture(as2d(b), 512, 512, 7.7, dots, { x: 0, z: 0 }, 95, "red");
    assert.equal(JSON.stringify(a.calls, plain), JSON.stringify(b.calls, plain));
    const c = mock(), d = mock();
    drawConsoleTexture(as2d(c), 768, 408, 2.5, "blue");
    drawConsoleTexture(as2d(d), 768, 408, 2.5, "blue");
    assert.equal(JSON.stringify(c.calls, plain), JSON.stringify(d.calls, plain));
  });

  it("handles empty dots and degenerate bounds", () => {
    const m = mock();
    assert.doesNotThrow(() => drawRadarTexture(as2d(m), 256, 256, 0, [], { x: 0, z: 0 }, 95, "blue"));
    assert.doesNotThrow(() => drawMinimapTexture(as2d(m), 256, 256, 0, [], [], { minX: 0, maxX: 0, minZ: 0, maxZ: 0 }, "red"));
    assert.doesNotThrow(() => drawConsoleTexture(as2d(m), 320, 170, 0, "red"));
  });
});
