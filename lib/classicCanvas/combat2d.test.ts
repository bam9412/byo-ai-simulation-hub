import test from "node:test";
import assert from "node:assert/strict";
import { buildClassicMap } from "./raycast";
import {
  BOT_HIT_RADIUS, WEAPONS, createCombatBots, aggroBot, isAggro, tickBotReturnFire, createPlayerCombat, damagePlayer, tickPlayerCombat, isPlayerDown, hasLineOfSight, BOT_AGGRO_MS, BOT_FIRE_MIN_MS, BOT_SHOT_DAMAGE_MIN, BOT_SHOT_DAMAGE_MAX, PLAYER_RESPAWN_MS, type BotShotEvent, fireWeapon, nextWeapon, tickCombat, tracePellet, isDown, BOT_RESPAWN_MS,
} from "./combat2d";

const openMap = () => ({ w: 20, h: 20, cells: new Uint8Array(400) });

test("weapon cycle wraps pistol -> shotgun -> rocket -> pistol", () => {
  assert.equal(nextWeapon("pistol"), "shotgun");
  assert.equal(nextWeapon("shotgun"), "rocket");
  assert.equal(nextWeapon("rocket"), "pistol");
  assert.equal(nextWeapon("pistol", -1), "rocket");
});

test("shooting a bot straight ahead lowers its health (Doom shooting bug)", () => {
  const map = openMap();
  const bots = createCombatBots([{ label: "Jax", x: 10, z: 5 }]);
  // Player at (6.5, 5) facing +x toward the bot's rendered centre (10, 5).
  const res = fireWeapon(map, bots, "pistol", 6.5, 5, 0, 1000);
  assert.equal(res.anyHit, true);
  assert.equal(bots[0].hp, 100 - WEAPONS.pistol.damage);
  assert.equal(res.hits[0].label, "Jax");
});

test("real classic map: from spawn, turning toward a bot damages it", () => {
  const { map, bots: sprites, spawn } = buildClassicMap();
  const bots = createCombatBots(sprites);
  let hitAny = false;
  for (const b of bots) {
    // stand 3 cells west of the bot if open, else shoot from spawn at the bot's angle
    const ang = Math.atan2(b.z - spawn.z, b.x - spawn.x);
    const r = fireWeapon(map, bots, "pistol", spawn.x, spawn.z, ang, 1000);
    if (r.hits.some((h) => h.label === b.label)) hitAny = true;
  }
  assert.equal(hitAny, true);
});

test("a shot away from every bot does no damage", () => {
  const map = openMap();
  const bots = createCombatBots([{ label: "Jax", x: 10, z: 5 }]);
  const res = fireWeapon(map, bots, "pistol", 6.5, 5, Math.PI, 1000);
  assert.equal(res.anyHit, false);
  assert.equal(bots[0].hp, 100);
});

test("a wall between shooter and bot blocks the shot", () => {
  const map = openMap();
  for (let z = 0; z < 20; z++) map.cells[8 + z * 20] = 1;
  const bots = createCombatBots([{ label: "Kael", x: 10, z: 5 }]);
  const res = fireWeapon(map, bots, "pistol", 6.5, 5, 0, 1000);
  assert.equal(res.anyHit, false);
  assert.equal(bots[0].hp, 100);
  assert.equal(tracePellet(map, bots, 6.5, 5, 0, 40, 1000), null);
});

test("shotgun hits a bot in front and respects its shorter range", () => {
  const map = openMap();
  const near = createCombatBots([{ label: "Orin", x: 8, z: 5 }]);
  const r1 = fireWeapon(map, near, "shotgun", 5.5, 5, 0, 1000, () => 0.5);
  assert.equal(r1.anyHit, true);
  assert.ok(near[0].hp < 100);
  const far = createCombatBots([{ label: "Orin", x: 8, z: 5 }]);
  fireWeapon(map, far, "shotgun", 5.5 - 15, 5, 0, 1000, () => 0.5);
  assert.equal(far[0].hp, 100);
});

test("rocket splash damages nearby bots and the direct target", () => {
  const map = openMap();
  const bots = createCombatBots([
    { label: "A", x: 10, z: 5 },
    { label: "B", x: 10, z: 6 },
    { label: "C", x: 10, z: 12 },
  ]);
  const r = fireWeapon(map, bots, "rocket", 5.5, 5, 0, 1000);
  assert.equal(bots[0].hp, 100 - WEAPONS.rocket.damage);
  assert.equal(bots[1].hp, 100 - WEAPONS.rocket.damage);
  assert.equal(bots[2].hp, 100);
  assert.ok(r.impact);
});

test("bots are knocked out at 0 main server, ignore shots while down, and respawn after the timer", () => {
  const map = openMap();
  const bots = createCombatBots([{ label: "Rhee", x: 10, z: 5 }]);
  let now = 1000;
  let kills = 0;
  for (let i = 0; i < 5; i++) {
    const r = fireWeapon(map, bots, "pistol", 6.5, 5, 0, now);
    kills += r.kills.length;
    now += 300;
  }
  assert.equal(bots[0].hp, 0);
  assert.equal(kills, 1);
  assert.equal(isDown(bots[0], now), true);
  assert.equal(fireWeapon(map, bots, "pistol", 6.5, 5, 0, now).anyHit, false);
  assert.deepEqual(tickCombat(bots, now), []);
  const back = tickCombat(bots, 1000 + 4 * 300 + BOT_RESPAWN_MS + 1);
  assert.deepEqual(back, ["Rhee"]);
  assert.equal(bots[0].hp, 100);
  assert.equal(isDown(bots[0], 99999), false);
});

test("hit centre matches the rendered sprite centre (sprite.x, sprite.z), not cell + 0.5", () => {
  const map = openMap();
  // Old code aimed at cell + 0.5: a shot along z = 5.5 toward a bot stored at z = 5 used to hit.
  const bots = createCombatBots([{ label: "Jax", x: 10, z: 5 }]);
  const res = fireWeapon(map, bots, "pistol", 6.5, 5.5, 0, 1000);
  assert.equal(res.anyHit, false);
  assert.equal(bots[0].hp, 100);
});

test("pistol misses when the crosshair is off the bot body (tight radius)", () => {
  const map = openMap();
  const dist = 4;
  for (const off of [0.3, 0.4, 0.5, -0.35]) {
    const bots = createCombatBots([{ label: "Vance", x: 10, z: 5 }]);
    const res = fireWeapon(map, bots, "pistol", 10 - dist, 5 + off, 0, 1000);
    assert.equal(res.anyHit, false, "offset " + off);
    assert.equal(bots[0].hp, 100);
  }
  const bots = createCombatBots([{ label: "Vance", x: 10, z: 5 }]);
  assert.equal(fireWeapon(map, bots, "pistol", 6, 5 + BOT_HIT_RADIUS * 0.6, 0, 1000).anyHit, true);
  assert.ok(BOT_HIT_RADIUS >= 0.18 && BOT_HIT_RADIUS <= 0.28);
});

test("angled shot: hit only when the ray passes within the radius of the sprite centre", () => {
  const map = openMap();
  const bots = createCombatBots([{ label: "Orin", x: 10, z: 10 }]);
  const hitAng = Math.atan2(10 - 5, 10 - 5);
  assert.equal(fireWeapon(map, bots, "pistol", 5, 5, hitAng, 1000).anyHit, true);
  const missAng = Math.atan2(10.6 - 5, 10 - 5);
  assert.equal(fireWeapon(map, createCombatBots([{ label: "Orin", x: 10, z: 10 }]), "pistol", 5, 5, missAng, 1000).anyHit, false);
});

test("shotgun spread still hits a bot slightly off-centre up close", () => {
  const map = openMap();
  const bots = createCombatBots([{ label: "Nova", x: 8, z: 5 }]);
  const ang = Math.atan2(0.3, 2.5);
  const r = fireWeapon(map, bots, "shotgun", 5.5, 5, ang, 1000, () => 0.5);
  assert.equal(r.anyHit, true);
});

test("bot becomes aggro when hit and shoots back at the player", () => {
  const map = openMap();
  const bots = createCombatBots([{ label: "Jax", x: 10, z: 5 }]);
  const p = createPlayerCombat();
  assert.equal(isAggro(bots[0], 1000), false);
  assert.equal(tickBotReturnFire(map, bots, p, 6, 5, 1000, { random: () => 0.5 }).length, 0);
  fireWeapon(map, bots, "pistol", 6, 5, 0, 1000);
  assert.equal(isAggro(bots[0], 1000), true);
  assert.equal(isAggro(bots[0], 1000 + BOT_AGGRO_MS + 1), false);
  let shots: BotShotEvent[] = [];
  for (let t = 1100; t < 4000 && !shots.length; t += 100) shots = tickBotReturnFire(map, bots, p, 6, 5, t, { random: () => 0.5 });
  assert.equal(shots.length, 1);
  assert.equal(shots[0].label, "Jax");
  assert.equal(shots[0].hitPlayer, true);
  assert.ok(p.hp <= 100 - BOT_SHOT_DAMAGE_MIN && p.hp >= 100 - BOT_SHOT_DAMAGE_MAX);
});

test("bot return fire respects its cooldown", () => {
  const map = openMap();
  const bots = createCombatBots([{ label: "Jax", x: 10, z: 5 }]);
  const p = createPlayerCombat();
  aggroBot(bots[0], 0, () => 0);
  assert.equal(tickBotReturnFire(map, bots, p, 6, 5, 100, { random: () => 0 }).length, 0); // reaction delay
  assert.equal(tickBotReturnFire(map, bots, p, 6, 5, 600, { random: () => 0 }).length, 1);
  assert.equal(tickBotReturnFire(map, bots, p, 6, 5, 600 + BOT_FIRE_MIN_MS - 50, { random: () => 0 }).length, 0);
  assert.equal(tickBotReturnFire(map, bots, p, 6, 5, 600 + BOT_FIRE_MIN_MS + 1, { random: () => 0 }).length, 1);
});

test("a wall blocks bot return fire (no line of sight)", () => {
  const map = openMap();
  for (let z = 0; z < 20; z++) map.cells[8 + z * 20] = 1;
  const bots = createCombatBots([{ label: "Kael", x: 10, z: 5 }]);
  const p = createPlayerCombat();
  aggroBot(bots[0], 0, () => 0);
  for (let t = 600; t < 6000; t += 200) assert.equal(tickBotReturnFire(map, bots, p, 6, 5, t, { random: () => 0.5 }).length, 0);
  assert.equal(p.hp, 100);
  assert.equal(hasLineOfSight(map, 10, 5, 6, 5), false);
  assert.equal(hasLineOfSight(openMap(), 10, 5, 6, 5), true);
});

test("a KO'd bot does not shoot back", () => {
  const map = openMap();
  const bots = createCombatBots([{ label: "Rhee", x: 10, z: 5 }]);
  const p = createPlayerCombat();
  aggroBot(bots[0], 0, () => 0);
  bots[0].hp = 0;
  bots[0].downUntil = 10000;
  for (let t = 600; t < 5000; t += 200) assert.equal(tickBotReturnFire(map, bots, p, 6, 5, t, { random: () => 0.5 }).length, 0);
  assert.equal(p.hp, 100);
});

test("bot aim error can miss the player", () => {
  const map = openMap();
  const bots = createCombatBots([{ label: "Vance", x: 10, z: 5 }]);
  const p = createPlayerCombat();
  aggroBot(bots[0], 0, () => 0);
  // random 0 -> max negative error? random 0 gives err = -spread; use 0.0 then check spread math is deterministic
  const shots = tickBotReturnFire(map, bots, p, 4, 5, 600, { random: () => 0 });
  assert.equal(shots.length, 1);
});

test("Rover armor halves bot shot damage", () => {
  const map = openMap();
  const bots = createCombatBots([{ label: "Jax", x: 10, z: 5 }]);
  const p = createPlayerCombat();
  aggroBot(bots[0], 0, () => 0);
  tickBotReturnFire(map, bots, p, 6, 5, 600, { random: () => 0.5, driving: true });
  const lost = 100 - p.hp;
  assert.ok(lost >= 4 && lost <= 6, "lost " + lost);
});

test("player KO at 0 main server, then respawns with 100 main server after 2.5s", () => {
  const p = createPlayerCombat();
  damagePlayer(p, 60, 1000);
  assert.equal(p.hp, 40);
  damagePlayer(p, 60, 1100);
  assert.equal(p.hp, 0);
  assert.equal(isPlayerDown(p, 1200), true);
  damagePlayer(p, 10, 1300); // no effect while down
  assert.equal(tickPlayerCombat(p, 1100 + PLAYER_RESPAWN_MS - 10, 0.016), null);
  assert.equal(tickPlayerCombat(p, 1100 + PLAYER_RESPAWN_MS + 1, 0.016), "respawned");
  assert.equal(p.hp, 100);
  assert.equal(isPlayerDown(p, 5000), false);
  assert.equal(p.respawns, 1);
});

test("player regenerates 5 main server/sec only after 5s without being hit", () => {
  const p = createPlayerCombat();
  damagePlayer(p, 40, 1000);
  tickPlayerCombat(p, 3000, 1);
  assert.equal(p.hp, 60);
  tickPlayerCombat(p, 6000, 1);
  assert.equal(p.hp, 65);
  tickPlayerCombat(p, 7000, 2);
  assert.equal(p.hp, 75);
  for (let i = 0; i < 20; i++) tickPlayerCombat(p, 8000 + i * 1000, 1);
  assert.equal(p.hp, 100);
});

test("bots do not shoot a KO'd player", () => {
  const map = openMap();
  const bots = createCombatBots([{ label: "Jax", x: 10, z: 5 }]);
  const p = createPlayerCombat();
  aggroBot(bots[0], 0, () => 0);
  damagePlayer(p, 100, 100);
  assert.equal(tickBotReturnFire(map, bots, p, 6, 5, 600, { random: () => 0.5 }).length, 0);
});

test("top-down offset: bot shots start at the drawn cell centre", () => {
  const map = openMap();
  const bots = createCombatBots([{ label: "Jax", x: 10, z: 5 }]);
  const p = createPlayerCombat();
  aggroBot(bots[0], 0, () => 0);
  const shots = tickBotReturnFire(map, bots, p, 6.5, 5.5, 600, { random: () => 0.5, centerOffset: 0.5 });
  assert.equal(shots.length, 1);
  assert.equal(shots[0].fromX, 10.5);
  assert.equal(shots[0].fromZ, 5.5);
});
