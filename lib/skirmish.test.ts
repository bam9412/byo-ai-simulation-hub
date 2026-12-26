import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { ROSTER } from "./roster";
import { openerLine, resolveShot } from "./skirmish";

const catalog = JSON.parse(readFileSync(new URL("./voice-catalog.json", import.meta.url), "utf8")) as Record<string, Record<string, { text: string; en?: string }>>;

function team(slug: string) {
  const spot = ROSTER.find((item) => item.slug === slug);
  if (!spot) throw new Error(slug);
  return spot.base;
}

function fighters() {
  return ROSTER.filter((spot) => spot.fights !== false);
}

test("nova is on the roster and can be shot", () => {
  assert.equal(ROSTER.length, 9);
  assert.equal(ROSTER.some((spot) => spot.slug === "nova"), true);
  assert.equal(fighters().some((spot) => spot.slug === "nova"), true);
});

test("echo is on the roster and fights like the other bots", () => {
  const echo = ROSTER.find((spot) => spot.slug === "echo");
  assert.ok(echo);
  assert.equal(echo.name, "Echo");
  assert.equal(echo.vehicle, "tank");
  assert.notEqual(echo.fights, false);
  assert.equal(fighters().some((spot) => spot.slug === "echo"), true);
  assert.equal(fighters().length, ROSTER.length);
  for (const line of ["greeting", "done", "taunt", "hit", "idle", "teamkill", "teamhit", "pair-vance"]) {
    assert.equal(typeof catalog.echo[line].text, "string", line);
  }
});

test("vance shooting sol uses sol's pair line", () => {
  const shot = resolveShot("vance", "sol", false);
  assert.equal(shot.shooter.line, "taunt");
  assert.equal(shot.target.line, "pair-vance");
  assert.equal(shot.follow, undefined);
  assert.equal(catalog.sol["pair-vance"].text.length > 0, true);
});

test("enemy shots use taunts and hit lines unless a pair overrides them", () => {
  const shot = resolveShot("kael", "jax", false);
  assert.equal(shot.shooter.line, "taunt");
  assert.equal(shot.target.line, "hit");
  assert.equal(shot.follow, undefined);
});

test("same-team shots use the team-kill lines", () => {
  const shot = resolveShot("jax", "orin", true);
  assert.equal(shot.shooter.line, "teamkill");
  assert.equal(shot.target.line, "teamhit");
});

test("named pairs replace only the side they own", () => {
  assert.equal(resolveShot("vance", "jax", false).shooter.line, "pair-jax");
  assert.equal(resolveShot("vance", "jax", false).target.line, "hit");
  assert.equal(resolveShot("jax", "vance", false).shooter.line, "pair-vance");
  const mira = resolveShot("vance", "mira", true);
  assert.equal(mira.shooter.line, "teamkill");
  assert.equal(mira.target.line, "pair-vance");
  const rhee = resolveShot("rhee", "kael", true);
  assert.equal(rhee.shooter.line, "pair-kael");
  assert.equal(rhee.target.line, "pair-rhee");
  assert.equal(resolveShot("kael", "rhee", true).target.line, "teamhit");
});

test("orin announces lightish red whenever he fires", () => {
  assert.equal(resolveShot("orin", "kael", false).shooter.line, "pair-any");
  assert.equal(resolveShot("orin", "jax", true).shooter.line, "pair-any");
  assert.equal(resolveShot("mira", "orin", true).target.line, "teamhit");
});

test("nova answers a hit in his own line and vance follows unless vance fired", () => {
  const fromJax = resolveShot("jax", "nova", true);
  assert.equal(fromJax.target.line, "pair-hit");
  assert.deepEqual(fromJax.follow, { slug: "vance", line: "pair-nova" });
  const fromVance = resolveShot("vance", "nova", true);
  assert.equal(fromVance.target.line, "pair-hit");
  assert.equal(fromVance.follow, undefined);
});

test("idle skirmishes borrow the idle quip only for a plain taunt", () => {
  const plain = resolveShot("kael", "vance", false);
  assert.equal(openerLine(plain, true), "idle");
  assert.equal(openerLine(plain, false), "taunt");
  const special = resolveShot("vance", "jax", false);
  assert.equal(openerLine(special, true), "pair-jax");
});

test("every fighter shot resolves to a recorded line", () => {
  for (const attacker of fighters()) {
    for (const target of fighters()) {
      if (attacker.slug === target.slug) continue;
      const shot = resolveShot(attacker.slug, target.slug, team(attacker.slug) === team(target.slug));
      assert.ok(catalog[shot.shooter.slug][shot.shooter.line], `${attacker.slug} ${shot.shooter.line}`);
      assert.ok(catalog[shot.target.slug][shot.target.line], `${target.slug} ${shot.target.line}`);
      if (shot.follow) assert.ok(catalog[shot.follow.slug][shot.follow.line]);
      assert.ok(catalog[attacker.slug].idle);
      assert.ok(catalog[attacker.slug].greeting);
      assert.ok(catalog[attacker.slug].done);
    }
  }
});
