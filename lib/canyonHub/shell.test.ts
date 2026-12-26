import { describe, it, beforeEach } from "node:test";
import assert from "node:assert/strict";
import { hashPin, makeUnlockToken } from "./secretPin";
import { isPrivateShellRequest, isSameOriginUpgrade } from "./shellAccess";
import {
  SHELL_MAX_FAILURES,
  makeShellUnlockToken,
  recordShellFailure,
  recordShellSuccess,
  resetShellRateLimits,
  shellPinConfigured,
  shellRateLimitState,
  validShellUnlockToken,
} from "./shellPin";
import { spawnPtySession } from "./ptySession";

describe("shellAccess private tailnet :7020 guard", () => {
  it("allows private tailnet :7020 host without Funnel header", () => {
    const r = isPrivateShellRequest({ host: "hub.example.test:7020" });
    assert.equal(r.allowed, true);
  });

  it("allows direct local loopback host without Funnel header", () => {
    const r = isPrivateShellRequest({ host: "127.0.0.1:43217" });
    assert.equal(r.allowed, true);
    const r2 = isPrivateShellRequest({ host: "localhost:43217" });
    assert.equal(r2.allowed, true);
  });

  it("hard-blocks Tailscale-Funnel-Request header even on :7020 or loopback", () => {
    const r1 = isPrivateShellRequest({ host: "hub.example.test:7020", "tailscale-funnel-request": "?1" });
    assert.equal(r1.allowed, false);
    assert.equal(r1.reason, "funnel_header");
    const r2 = isPrivateShellRequest({ host: "127.0.0.1:43217", "tailscale-funnel-request": "?1" });
    assert.equal(r2.allowed, false);
  });

  it("hard-blocks public Funnel ts.net hosts (no port, :443, :8443)", () => {
    for (const h of ["hub.example.test", "hub.example.test:443", "hub.example.test:8443"]) {
      const r = isPrivateShellRequest({ host: h });
      assert.equal(r.allowed, false, h);
    }
  });

  it("hard-blocks public X-Forwarded-Host or non-7020 X-Forwarded-Port", () => {
    const r1 = isPrivateShellRequest({ host: "127.0.0.1:43217", "x-forwarded-host": "hub.example.test" });
    assert.equal(r1.allowed, false);
    const r2 = isPrivateShellRequest({ host: "127.0.0.1:43217", "x-forwarded-host": "hub.example.test:8443" });
    assert.equal(r2.allowed, false);
    const r3 = isPrivateShellRequest({ host: "127.0.0.1:43217", "x-forwarded-port": "443" });
    assert.equal(r3.allowed, false);
  });

  it("default-denies unknown hosts and missing host", () => {
    assert.equal(isPrivateShellRequest({ host: "evil.example.com" }).allowed, false);
    assert.equal(isPrivateShellRequest({}).allowed, false);
  });

  // Real headers observed on the main server: Tailscale Serve forwards Host and
  // X-Forwarded-Host unchanged (with the :7020 suffix on the private tailnet
  // listener) and never sets X-Forwarded-Port; Next.js then sets
  // X-Forwarded-Port to its internal listen port 43217 on API route requests.
  const ts7020 = {
    host: "hub.example.test:7020",
    "x-forwarded-host": "hub.example.test:7020",
    "x-forwarded-proto": "https",
    "x-forwarded-for": "203.0.113.10",
    "tailscale-headers-info": "https://tailscale.com/s/serve-headers",
    "x-forwarded-port": "43217",
  };

  it("allows real private tailnet :7020 headers after Next.js rewrites X-Forwarded-Port to 43217", () => {
    const r = isPrivateShellRequest(ts7020);
    assert.equal(r.allowed, true, r.reason);
    const raw = { ...ts7020 } as Record<string, string>;
    delete raw["x-forwarded-port"];
    assert.equal(isPrivateShellRequest(raw).allowed, true);
    assert.equal(
      isPrivateShellRequest({
        host: "127.0.0.1:43217",
        "x-forwarded-host": "127.0.0.1:43217",
        "x-forwarded-port": "43217",
        "x-forwarded-proto": "http",
      }).allowed,
      true,
    );
  });

  it("still blocks Funnel hosts accessed from inside the tailnet (no Funnel header, X-Forwarded-Port 43217)", () => {
    for (const h of ["hub.example.test", "hub.example.test:443", "hub.example.test:8443"]) {
      const r = isPrivateShellRequest({
        host: h,
        "x-forwarded-host": h,
        "x-forwarded-proto": "https",
        "tailscale-headers-info": "https://tailscale.com/s/serve-headers",
        "x-forwarded-port": "43217",
      });
      assert.equal(r.allowed, false, h);
    }
  });

  it("still blocks public Funnel requests carrying Tailscale-Funnel-Request even with :7020 host", () => {
    const r = isPrivateShellRequest({ ...ts7020, "tailscale-funnel-request": "?1" });
    assert.equal(r.allowed, false);
    assert.equal(r.reason, "funnel_header");
  });

  it("still blocks explicit public X-Forwarded-Port values on a :7020 host", () => {
    for (const port of ["443", "8443", "80"]) {
      const r = isPrivateShellRequest({ ...ts7020, "x-forwarded-port": port });
      assert.equal(r.allowed, false, port);
    }
  });

  it("allows WS upgrades with real :7020 headers and same origin, blocks Funnel origins", () => {
    const ok = isSameOriginUpgrade({ ...ts7020, origin: "https://hub.example.test:7020" });
    assert.equal(ok.allowed, true, ok.reason);
    const rawWs = {
      host: "hub.example.test:7020",
      "x-forwarded-host": "hub.example.test:7020",
      "x-forwarded-proto": "https",
      origin: "https://hub.example.test:7020",
    };
    assert.equal(isSameOriginUpgrade(rawWs).allowed, true);
    assert.equal(
      isSameOriginUpgrade({ ...ts7020, origin: "https://hub.example.test" }).allowed,
      false,
    );
    assert.equal(
      isSameOriginUpgrade({
        host: "hub.example.test",
        "x-forwarded-host": "hub.example.test",
        "x-forwarded-port": "43217",
        origin: "https://hub.example.test",
      }).allowed,
      false,
    );
    assert.equal(
      isSameOriginUpgrade({ ...ts7020, "tailscale-funnel-request": "?1", origin: "https://hub.example.test:7020" }).allowed,
      false,
    );
  });

  it("enforces same-origin Origin header on WS upgrades", () => {
    assert.equal(
      isSameOriginUpgrade({ host: "hub.example.test:7020", origin: "https://hub.example.test:7020" }).allowed,
      true,
    );
    assert.equal(
      isSameOriginUpgrade({ host: "hub.example.test:7020", origin: "https://hub.example.test" }).allowed,
      false,
    );
    assert.equal(
      isSameOriginUpgrade({ host: "hub.example.test:7020", origin: "https://evil.example" }).allowed,
      false,
    );
    assert.equal(
      isSameOriginUpgrade({ host: "hub.example.test:7020" }).allowed,
      false,
    );
  });
});

describe("shellPin second PIN, fail-closed, domain separation, and rate limiting", () => {
  beforeEach(() => {
    resetShellRateLimits();
  });

  it("fails closed when CANYON_SHELL_PIN_HASH is unset", () => {
    const env = { SESSION_SECRET: "test-secret-value-1234567890", CANYON_SHELL_PIN_HASH: "" };
    assert.equal(shellPinConfigured(env), false);
    assert.equal(validShellUnlockToken("sh1.9999999999.abc", Date.now(), env), false);
  });

  it("issues domain-separated shell unlock tokens bound to CANYON_SHELL_PIN_HASH", () => {
    const workHash = hashPin("1111");
    const shellHash = hashPin("2222");
    const env = {
      SESSION_SECRET: "test-secret-value-1234567890",
      CANYON_SECRET_PIN_HASH: workHash,
      CANYON_SHELL_PIN_HASH: shellHash,
    };
    const prevSecret = process.env.SESSION_SECRET;
    const prevWork = process.env.CANYON_SECRET_PIN_HASH;
    process.env.SESSION_SECRET = env.SESSION_SECRET;
    process.env.CANYON_SECRET_PIN_HASH = workHash;
    try {
      const now = Date.now();
      const tok = makeShellUnlockToken(now, env);
      assert.equal(validShellUnlockToken(tok, now + 1000, env), true);
      // Workstation token is NOT valid as a shell token
      const workTok = makeUnlockToken(now);
      assert.equal(validShellUnlockToken(workTok, now + 1000, env), false);
      // Rotating shell PIN invalidates old shell token
      const rotatedEnv = { ...env, CANYON_SHELL_PIN_HASH: hashPin("3333") };
      assert.equal(validShellUnlockToken(tok, now + 1000, rotatedEnv), false);
    } finally {
      process.env.SESSION_SECRET = prevSecret;
      process.env.CANYON_SECRET_PIN_HASH = prevWork;
    }
  });

  it("rate limits repeated shell PIN failures and clears on success", () => {
    const key = "sess:127.0.0.1";
    const now = 1_700_000_000_000;
    for (let i = 0; i < SHELL_MAX_FAILURES; i++) {
      assert.equal(shellRateLimitState(key, now).locked, false);
      recordShellFailure(key, now);
    }
    const locked = shellRateLimitState(key, now + 1000);
    assert.equal(locked.locked, true);
    assert.ok(locked.retryAfterSec > 0);
    recordShellSuccess(key);
    assert.equal(shellRateLimitState(key, now + 1000).locked, false);
  });
});

describe("ptySession real interactive PTY lifecycle", () => {
  it("spawns bash PTY, echoes output, resizes, and exits cleanly", async () => {
    let output = "";
    let exitCode: number | null = null;
    const exited = new Promise<number>((resolve) => {
      const pty = spawnPtySession({
        cols: 80,
        rows: 24,
        idleTimeoutMs: 15_000,
        onData: (chunk) => {
          output += chunk;
        },
        onExit: (code) => {
          exitCode = code;
          resolve(code);
        },
      });
      pty.resize(100, 30);
      pty.writeInput("echo PTY_HELLO_OUTPOSTHUB && exit 0\n");
    });
    const code = await exited;
    assert.equal(code, 0);
    assert.equal(exitCode, 0);
    assert.ok(output.includes("PTY_HELLO_OUTPOSTHUB"), "expected echoed marker in PTY output");
  });

  it("enforces server-side idle timeout and kills the PTY", async () => {
    let timedOut = false;
    await new Promise<void>((resolve) => {
      spawnPtySession({
        cols: 80,
        rows: 24,
        idleTimeoutMs: 250,
        onIdleTimeout: () => {
          timedOut = true;
          resolve();
        },
      });
    });
    assert.equal(timedOut, true);
  });
});
