import { test } from "node:test";
import assert from "node:assert/strict";
import {
  ECO_STORAGE_KEY, catchUpSteps, loadEcoSetting, minRenderIntervalMs, parseEcoSetting, pixelRatioFor,
  renderState, saveEcoSetting, serializeEcoSetting, shadowMapSizeFor, shouldRender, shouldUpdateShadows,
} from "./renderBudget";

test("render state: hidden wins over focus, blur means unfocused", () => {
  assert.equal(renderState(false, true), "active");
  assert.equal(renderState(false, false), "unfocused");
  assert.equal(renderState(true, true), "hidden");
  assert.equal(renderState(true, false), "hidden");
});

test("pixel ratio caps: 1.5 standard, 1 eco, never above device ratio", () => {
  assert.equal(pixelRatioFor(2, false), 1.5);
  assert.equal(pixelRatioFor(3, false), 1.5);
  assert.equal(pixelRatioFor(1, false), 1);
  assert.equal(pixelRatioFor(1.25, false), 1.25);
  assert.equal(pixelRatioFor(2, true), 1);
  assert.equal(pixelRatioFor(undefined, false), 1);
  assert.equal(pixelRatioFor(0, true), 1);
});

test("hidden never renders, even when forced", () => {
  assert.equal(shouldRender("hidden", false, 10_000, 0), false);
  assert.equal(shouldRender("hidden", false, 10_000, 0, true), false);
  assert.equal(minRenderIntervalMs("hidden", true), Infinity);
});

test("unfocused renders about 2 FPS, force redraws immediately", () => {
  assert.equal(shouldRender("unfocused", false, 1200, 1000), false);
  assert.equal(shouldRender("unfocused", false, 1500, 1000), true);
  assert.equal(shouldRender("unfocused", true, 1100, 1000, true), true);
});

test("focused standard renders every frame; eco caps near 30 FPS", () => {
  assert.equal(shouldRender("active", false, 1001, 1000), true);
  assert.equal(shouldRender("active", true, 1016, 1000), false);
  assert.equal(shouldRender("active", true, 1033, 1000), true);
  assert.equal(shouldRender("active", true, 1005, 1000, true), true);
});

test("shadow settings", () => {
  assert.equal(shadowMapSizeFor(false, false), 2048);
  assert.equal(shadowMapSizeFor(true, false), 1024);
  assert.equal(shadowMapSizeFor(false, true), 1024);
  assert.equal(shadowMapSizeFor(true, true), 512);
  assert.equal(shouldUpdateShadows(false, 3), true);
  assert.equal(shouldUpdateShadows(true, 3), false);
  assert.equal(shouldUpdateShadows(true, 4), true);
});

test("eco setting persists through storage and defaults to off", () => {
  const store = new Map<string, string>();
  const storage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => { store.set(k, v); } };
  assert.equal(loadEcoSetting(storage), false);
  saveEcoSetting(storage, true);
  assert.equal(store.get(ECO_STORAGE_KEY), "1");
  assert.equal(loadEcoSetting(storage), true);
  saveEcoSetting(storage, false);
  assert.equal(loadEcoSetting(storage), false);
  assert.equal(parseEcoSetting("garbage"), false);
  assert.equal(serializeEcoSetting(true), "1");
  assert.equal(loadEcoSetting(null), false);
  const broken = { getItem: () => { throw new Error("denied"); }, setItem: () => { throw new Error("denied"); } };
  assert.equal(loadEcoSetting(broken), false);
  saveEcoSetting(broken, true);
});

test("catch-up splits long gaps into <=50 ms steps and caps total catch-up", () => {
  assert.deepEqual(catchUpSteps(30), []);
  assert.deepEqual(catchUpSteps(50), []);
  assert.deepEqual(catchUpSteps(200), [50, 50, 50]);
  const capped = catchUpSteps(60_000);
  assert.equal(capped.length, 199);
  assert.ok(capped.every(s => s === 50));
});
