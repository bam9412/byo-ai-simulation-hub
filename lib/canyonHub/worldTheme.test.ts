import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_WORLD_THEME,
  loadWorldTheme,
  saveWorldTheme,
  toggleWorldTheme,
  WORLD_THEME_KEY,
  WORLD_THEME_LABELS,
  WORLD_THEME_BACKGROUNDS,
} from "./worldTheme";

function makeMemoryStorage(initial: Record<string, string> = {}) {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    getItem(key: string) {
      return map.has(key) ? map.get(key)! : null;
    },
    setItem(key: string, value: string) {
      map.set(key, value);
    },
    dump() {
      return Object.fromEntries(map.entries());
    },
  };
}

test("world theme defaults and labels match contract", () => {
  assert.equal(WORLD_THEME_KEY, "outposthub.hub3d.worldTheme");
  assert.equal(DEFAULT_WORLD_THEME, "canyon");
  assert.deepEqual(WORLD_THEME_LABELS, {
    canyon: "Outpost Hub Canyon",
    orbital: "Orbital Station",
  });
  assert.equal(WORLD_THEME_BACKGROUNDS.canyon, "#c9a77f");
  assert.equal(WORLD_THEME_BACKGROUNDS.orbital, "#0e1d33");
});

test("loadWorldTheme falls back to canyon when storage and search are empty or invalid", () => {
  assert.equal(loadWorldTheme(null, ""), "canyon");
  assert.equal(loadWorldTheme(undefined, undefined), "canyon");
  assert.equal(loadWorldTheme(makeMemoryStorage({ [WORLD_THEME_KEY]: "mars" }), ""), "canyon");
  assert.equal(loadWorldTheme(makeMemoryStorage(), "?theme=unknown"), "canyon");
});

test("loadWorldTheme prefers URL search parameter over localStorage", () => {
  const storage = makeMemoryStorage({ [WORLD_THEME_KEY]: "canyon" });
  assert.equal(loadWorldTheme(storage, "?theme=orbital"), "orbital");
  assert.equal(loadWorldTheme(storage, "theme=ORBITAL"), "orbital");

  const orbitalStorage = makeMemoryStorage({ [WORLD_THEME_KEY]: "orbital" });
  assert.equal(loadWorldTheme(orbitalStorage, "?theme=canyon"), "canyon");
  assert.equal(loadWorldTheme(orbitalStorage, "?foo=1&theme=invalid"), "orbital");
});

test("loadWorldTheme reads valid persisted theme from storage", () => {
  const storage = makeMemoryStorage({ [WORLD_THEME_KEY]: "orbital" });
  assert.equal(loadWorldTheme(storage, ""), "orbital");
  assert.equal(loadWorldTheme(storage), "orbital");
});

test("saveWorldTheme persists theme and ignores storage errors", () => {
  const storage = makeMemoryStorage();
  saveWorldTheme("orbital", storage);
  assert.equal(storage.getItem(WORLD_THEME_KEY), "orbital");
  saveWorldTheme("canyon", storage);
  assert.equal(storage.getItem(WORLD_THEME_KEY), "canyon");

  assert.doesNotThrow(() => {
    saveWorldTheme("orbital", {
      setItem() {
        throw new Error("quota exceeded");
      },
    });
  });
  assert.equal(
    loadWorldTheme({
      getItem() {
        throw new Error("security error");
      },
    }),
    "canyon",
  );
});

test("toggleWorldTheme alternates between canyon and orbital", () => {
  assert.equal(toggleWorldTheme("canyon"), "orbital");
  assert.equal(toggleWorldTheme("orbital"), "canyon");
});
