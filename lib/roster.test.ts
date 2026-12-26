import test from "node:test";
import assert from "node:assert/strict";
import { rosterById } from "./roster";

test("rosterById returns matching bot", () => {
  const found = rosterById("crew-vance");
  assert.equal(found?.slug, "vance");
});

test("rosterById returns null for missing id", () => {
  const found = rosterById("nope");
  assert.equal(found, null);
});
