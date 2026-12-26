import assert from "node:assert/strict";
import test from "node:test";
import { ROSTER, rosterById } from "./roster";
import { VANCE_BOT_ID, shouldSendUsagePing, usageCommandBody } from "./usagePing";

const nova = rosterById("crew-nova")!;
const jax = rosterById("crew-jax")!;
const orin = rosterById("crew-orin")!;

test("usage command addresses only Vance on the default pair", () => {
  assert.equal(rosterById(VANCE_BOT_ID)?.name, "Vance");
  assert.equal(ROSTER.some((spot) => spot.name === "Nova" && spot.id === nova.id), true);
  assert.deepEqual(usageCommandBody(), {
    source: "outpost-control",
    command: "usage",
    targetBotId: VANCE_BOT_ID,
    botId: VANCE_BOT_ID,
  });
  assert.deepEqual(Object.keys(usageCommandBody()), ["source", "command", "targetBotId", "botId"]);
});

test("a refresh pings usage once, except when it already woke Vance or no default pair exists", () => {
  assert.equal(shouldSendUsagePing([nova.id], true), true);
  assert.equal(shouldSendUsagePing([jax.id, orin.id, nova.id], true), true);
  assert.equal(shouldSendUsagePing([nova.id, nova.id], true), true);
  assert.equal(shouldSendUsagePing([VANCE_BOT_ID], true), false);
  assert.equal(shouldSendUsagePing([nova.id, VANCE_BOT_ID], true), false);
  assert.equal(shouldSendUsagePing([nova.id], false), false);
  assert.equal(shouldSendUsagePing([], true), false);
});
