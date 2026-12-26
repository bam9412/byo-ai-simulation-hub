import test from "node:test";
import assert from "node:assert/strict";
import type * as Auth from "./auth";
import type * as Admin from "./admin";

let auth: typeof Auth;
let admin: typeof Admin;
import { mock } from "node:test";

process.env.SESSION_SECRET = "dummy_secret";
process.env.CONTROL_ACCESS_TOKEN = "dummy_token_123456789012345678901234";
process.env.ADMIN_KEY = "dummy_admin_key";

const jar = { value: "" };
test.before(async () => {
  auth = await import("./auth");
  admin = await import("./admin");
});
mock.module("next/headers", { exports: { cookies: async () => ({ get: (name: string) => (name === "outpost_session" && jar.value ? { value: jar.value } : undefined) }) } } as Parameters<typeof mock.module>[1]);



test("COOKIE === 'outpost_session'", () => {
  assert.strictEqual(auth.COOKIE, "outpost_session");
});

test("cookieMaxAge === 60*86400", () => {
  assert.strictEqual(auth.cookieMaxAge, 60 * 86400);
});

test("checkAccess: exact token true", () => {
  assert.ok(auth.checkAccess(process.env.CONTROL_ACCESS_TOKEN));
});

test("checkAccess: wrong token false", () => {
  assert.strictEqual(auth.checkAccess("wrong_token"), false);
});

test("checkAccess: null token false", () => {
  assert.strictEqual(auth.checkAccess(null), false);
});

test("checkAccess: undefined token false", () => {
  assert.strictEqual(auth.checkAccess(undefined), false);
});

test("checkAccess: empty token false", () => {
  assert.strictEqual(auth.checkAccess(""), false);
});

test("checkAccess: CONTROL_ACCESS_TOKEN shorter than 24 chars false", () => {
  process.env.CONTROL_ACCESS_TOKEN = "short";
  assert.strictEqual(auth.checkAccess("short"), false);
  process.env.CONTROL_ACCESS_TOKEN = "dummy_token_123456789012345678901234";
});

test("checkAccess: SESSION_SECRET empty false", () => {
  const secret = process.env.SESSION_SECRET;
  process.env.SESSION_SECRET = "";
  assert.strictEqual(auth.checkAccess(process.env.CONTROL_ACCESS_TOKEN), false);
  process.env.SESSION_SECRET = secret;
});

test("makeToken returns a string matching /^v1\\.[A-Za-z0-9_-]+$/ and exp is about 60 days ahead", () => {
  const token = auth.makeToken();
  const [v, exp, mac] = token.split(".");
  assert.match(token, /^v1\.\d+\.[A-Za-z0-9_-]+$/);
  assert.strictEqual(v, "v1");
  assert(Number(exp) * 1000 >= Date.now() && Number(exp) * 1000 <= Date.now() + 60 * 86400 * 1000);
});

test("validToken: fresh makeToken() true", () => {
  const token = auth.makeToken();
  assert.ok(auth.validToken(token));
});

test("validToken: tampered mac false", () => {
  const token = auth.makeToken();
  const [v, exp, mac] = token.split(".");
  const tamperedToken = `${v}.${exp}.${mac.slice(0, -1)}x`;
  assert.strictEqual(auth.validToken(tamperedToken), false);
});

test("validToken: wrong version false", () => {
  const token = auth.makeToken();
  const [v, exp, mac] = token.split(".");
  const wrongVersionToken = `v2.${exp}.${mac}`;
  assert.strictEqual(auth.validToken(wrongVersionToken), false);
});

test("validToken: malformed tokens false", () => {
  assert.strictEqual(auth.validToken(""), false);
  assert.strictEqual(auth.validToken("v1"), false);
  assert.strictEqual(auth.validToken("v2.x.y"), false);
  assert.strictEqual(auth.validToken(null), false);
});

test("validToken: false after CONTROL_ACCESS_TOKEN changes", () => {
  const token = auth.makeToken();
  const controlToken = process.env.CONTROL_ACCESS_TOKEN;
  process.env.CONTROL_ACCESS_TOKEN = "new_token";
  assert.strictEqual(auth.validToken(token), false);
  process.env.CONTROL_ACCESS_TOKEN = controlToken;
});

test("validToken: false when SESSION_SECRET missing", () => {
  const secret = process.env.SESSION_SECRET;
  process.env.SESSION_SECRET = "";
  const token = auth.makeToken();
  assert.strictEqual(auth.validToken(token), false);
  process.env.SESSION_SECRET = secret;
});

test("validToken: expiry", () => {
  const realNow = Date.now;
  const token = auth.makeToken();
  try {
    Date.now = () => realNow() + 61 * 86400 * 1000;
    assert.strictEqual(auth.validToken(token), false);
  } finally {
    Date.now = realNow;
  }
});

test("isAuthed: true when jar.value is a valid token", async () => {
  const token = auth.makeToken();
  jar.value = token;
  assert.ok(await auth.isAuthed());
});

test("isAuthed: false when jar is empty or holds garbage", async () => {
  jar.value = "";
  assert.strictEqual(await auth.isAuthed(), false);
  jar.value = "garbage";
  assert.strictEqual(await auth.isAuthed(), false);
});

test("notFound404: status 404, await text() === 'Not found', X-Robots-Tag 'noindex, nofollow'", async () => {
  const response = auth.notFound404();
  assert.strictEqual(response.status, 404);
  assert.strictEqual(await response.text(), "Not found");
  assert.strictEqual(response.headers.get("X-Robots-Tag"), "noindex, nofollow");
});

test("cookieSecure: https URL true", () => {
  const request = new Request("https://example.com/");
  assert.ok(auth.cookieSecure(request));
});

test("cookieSecure: http URL false", () => {
  const request = new Request("http://example.com/");
  assert.strictEqual(auth.cookieSecure(request), false);
});

test("cookieSecure: x-forwarded-proto 'https,http' true", () => {
  const request = new Request("http://example.com/", { headers: { "x-forwarded-proto": "https,http" } });
  assert.ok(auth.cookieSecure(request));
});

test("cookieSecure: x-forwarded-proto 'http' false even for https URL", () => {
  const request = new Request("https://example.com/", { headers: { "x-forwarded-proto": "http" } });
  assert.strictEqual(auth.cookieSecure(request), false);
});

test("isAdmin with new Request('http://x/', { headers }): correct 'Bearer <key>' true", () => {
  const request = new Request("http://x/", { headers: { "Authorization": `Bearer ${process.env.ADMIN_KEY}` } });
  assert.ok(admin.isAdmin(request));
});

test("isAdmin with new Request('http://x/', { headers }): 'bearer <key>' true", () => {
  const request = new Request("http://x/", { headers: { "Authorization": `bearer ${process.env.ADMIN_KEY}` } });
  assert.ok(admin.isAdmin(request));
});

test("isAdmin with new Request('http://x/', { headers }): wrong key false", () => {
  const request = new Request("http://x/", { headers: { "Authorization": `Bearer wrong_key` } });
  assert.strictEqual(admin.isAdmin(request), false);
});

test("isAdmin with new Request('http://x/', { headers }): missing header false", () => {
  const request = new Request("http://x/");
  assert.strictEqual(admin.isAdmin(request), false);
});

test("isAdmin with new Request('http://x/', { headers }): 'Basic <key>' false", () => {
  const request = new Request("http://x/", { headers: { "Authorization": `Basic ${process.env.ADMIN_KEY}` } });
  assert.strictEqual(admin.isAdmin(request), false);
});

test("isAdmin: false when ADMIN_KEY env is empty", () => {
  const key = process.env.ADMIN_KEY;
  process.env.ADMIN_KEY = "";
  const request = new Request("http://x/", { headers: { "Authorization": `Bearer ${key}` } });
  assert.strictEqual(admin.isAdmin(request), false);
  process.env.ADMIN_KEY = key;
});
