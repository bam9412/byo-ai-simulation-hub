import { describe, it, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { COOKIE, makeToken } from "../../../../../lib/auth";
import { SECRET_COOKIE, hashPin, makeUnlockToken } from "../../../../../lib/canyonHub/secretPin";
import { SHELL_COOKIE, registerShellSession, resetShellRateLimits } from "../../../../../lib/canyonHub/shellPin";
import { DELETE, GET, POST } from "./route";

const savedEnv: Record<string, string | undefined> = {};
const ENV_KEYS = [
  "SESSION_SECRET",
  "CONTROL_ACCESS_TOKEN",
  "CANYON",
  "CANYON_HUB",
  "CANYON_SECRET_PIN_HASH",
  "CANYON_SHELL_PIN_HASH",
  "BACKUP_MODE",
];

function makeReq(method: string, extraHeaders: Record<string, string> = {}, body?: unknown): Request {
  const headers = new Headers(extraHeaders);
  if (!headers.has("host")) headers.set("host", "hub.example.test:7020");
  const init: RequestInit = { method, headers };
  if (body !== undefined) {
    headers.set("content-type", "application/json");
    init.body = JSON.stringify(body);
  }
  return new Request("https://hub.example.test:7020/api/canyon/secret/shell", init);
}

describe("/api/canyon/secret/shell route", () => {
  let boardCookie = "";
  let roomCookie = "";

  beforeEach(() => {
    for (const k of ENV_KEYS) savedEnv[k] = process.env[k];
    process.env.SESSION_SECRET = "test-session-secret-0123456789abcdef";
    process.env.CONTROL_ACCESS_TOKEN = "test-access-token-0123456789abcdef";
    process.env.CANYON = "1";
    process.env.CANYON_HUB = "1";
    process.env.CANYON_SECRET_PIN_HASH = hashPin("1234");
    process.env.CANYON_SHELL_PIN_HASH = hashPin("9876");
    delete process.env.BACKUP_MODE;
    resetShellRateLimits();
    boardCookie = COOKIE + "=" + makeToken();
    roomCookie = SECRET_COOKIE + "=" + makeUnlockToken();
  });

  afterEach(() => {
    for (const k of ENV_KEYS) {
      if (savedEnv[k] === undefined) delete process.env[k];
      else process.env[k] = savedEnv[k];
    }
    resetShellRateLimits();
  });

  it("returns 404 when signed out or workstation not unlocked", async () => {
    const r1 = await GET(makeReq("GET"));
    assert.equal(r1.status, 404);
    const r2 = await GET(makeReq("GET", { cookie: boardCookie }));
    assert.equal(r2.status, 404);
  });

  it("returns 403 in read-only backup mode", async () => {
    process.env.BACKUP_MODE = "1";
    const r = await GET(makeReq("GET", { cookie: boardCookie + "; " + roomCookie }));
    assert.equal(r.status, 403);
  });

  it("hard-blocks Funnel requests with 403 (header or public host)", async () => {
    const r1 = await GET(makeReq("GET", {
      cookie: boardCookie + "; " + roomCookie,
      "tailscale-funnel-request": "?1",
    }));
    assert.equal(r1.status, 403);
    const d1 = await r1.json();
    assert.equal(d1.allowed, false);

    const r2 = await GET(makeReq("GET", {
      cookie: boardCookie + "; " + roomCookie,
      host: "hub.example.test",
    }));
    assert.equal(r2.status, 403);
  });

  it("fails closed when CANYON_SHELL_PIN_HASH is unset", async () => {
    delete process.env.CANYON_SHELL_PIN_HASH;
    const rGet = await GET(makeReq("GET", { cookie: boardCookie + "; " + roomCookie }));
    assert.equal(rGet.status, 200);
    const dGet = await rGet.json();
    assert.equal(dGet.allowed, true);
    assert.equal(dGet.configured, false);
    assert.equal(dGet.unlocked, false);

    const rPost = await POST(makeReq("POST", { cookie: boardCookie + "; " + roomCookie }, { pin: "9876" }));
    assert.equal(rPost.status, 503);
  });

  it("rejects wrong shell PIN, accepts correct shell PIN, and locks + kills PTY on DELETE", async () => {
    const rWrong = await POST(makeReq("POST", { cookie: boardCookie + "; " + roomCookie }, { pin: "0000" }));
    assert.equal(rWrong.status, 403);

    const rOk = await POST(makeReq("POST", { cookie: boardCookie + "; " + roomCookie }, { pin: "9876" }));
    assert.equal(rOk.status, 200);
    const setCookie = rOk.headers.get("set-cookie") || "";
    assert.ok(setCookie.startsWith(SHELL_COOKIE + "="));
    const shellCookiePair = setCookie.split(";")[0];

    const rStatus = await GET(makeReq("GET", { cookie: boardCookie + "; " + roomCookie + "; " + shellCookiePair }));
    assert.equal(rStatus.status, 200);
    const dStatus = await rStatus.json();
    assert.equal(dStatus.unlocked, true);

    let killedReason = '';
    const sessionKey = boardCookie.slice(COOKIE.length + 1).slice(-24);
    const unreg = registerShellSession({
      sessionKey,
      close: (reason = 'manual') => { killedReason = reason; },
    });
    try {
      const rDel = await DELETE(makeReq("DELETE", { cookie: boardCookie + "; " + roomCookie + "; " + shellCookiePair }));
      assert.equal(rDel.status, 200);
      assert.equal(killedReason, 'manual');
      assert.ok((rDel.headers.get("set-cookie") || "").includes("Max-Age=0"));
    } finally {
      unreg();
    }
  });
});
