import assert from "node:assert/strict";
import test, { afterEach, beforeEach } from "node:test";
import { POST, __resetBugReportRateLimit } from "./route";
import { parseBugReport, fallbackIssueUrl } from "../../../lib/bugReport";

const originalFetch = globalThis.fetch;
const savedEnv = { token: process.env.BUG_REPORT_GITHUB_TOKEN, repo: process.env.BUG_REPORT_GITHUB_REPO };

function req(body: unknown, ip = "203.0.113.1") {
  return new Request("http://localhost/api/bug-report", {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-forwarded-for": ip },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

const valid = { title: "Joystick stuck", category: "Mobile / Controls", description: "Open chat, close it, joystick no longer moves.", contact: "tester" };

beforeEach(() => {
  __resetBugReportRateLimit();
  delete process.env.BUG_REPORT_GITHUB_TOKEN;
  delete process.env.BUG_REPORT_GITHUB_REPO;
});
afterEach(() => {
  globalThis.fetch = originalFetch;
  if (savedEnv.token === undefined) delete process.env.BUG_REPORT_GITHUB_TOKEN; else process.env.BUG_REPORT_GITHUB_TOKEN = savedEnv.token;
  if (savedEnv.repo === undefined) delete process.env.BUG_REPORT_GITHUB_REPO; else process.env.BUG_REPORT_GITHUB_REPO = savedEnv.repo;
});

test("rejects missing title or description and over-length fields", async () => {
  for (const body of [
    { ...valid, title: "" },
    { ...valid, description: "   " },
    { ...valid, title: "x".repeat(121) },
    { ...valid, description: "y".repeat(1501) },
    { ...valid, contact: "z".repeat(61) },
    "not json",
    null,
  ]) {
    const res = await POST(req(body));
    assert.equal(res.status, 400, JSON.stringify(body)?.slice(0, 40));
    const data = await res.json();
    assert.equal(data.ok, false);
  }
});

test("honeypot submissions are silently accepted and never reach GitHub", async () => {
  process.env.BUG_REPORT_GITHUB_TOKEN = "test-token";
  let calls = 0;
  globalThis.fetch = (async () => { calls++; return new Response("{}", { status: 201 }); }) as typeof fetch;
  const res = await POST(req({ ...valid, website: "http://spam.example" }));
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { ok: true, mode: "accepted" });
  assert.equal(calls, 0);
});

test("without a token, returns a pre-filled GitHub new-issue link", async () => {
  const res = await POST(req({ ...valid, diagnostics: { viewMode: "3D Canyon", viewport: "390x844", browser: "Chrome" } }));
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.ok, true);
  assert.equal(data.mode, "fallback");
  const url = new URL(data.issueUrl);
  assert.equal(url.origin + url.pathname, "https://github.com/bam9412/byo-ai-simulation-hub/issues/new");
  assert.equal(url.searchParams.get("title"), "[In-App Bug Report] Mobile / Controls: Joystick stuck");
  assert.equal(url.searchParams.get("labels"), "user-report");
  const body = url.searchParams.get("body") || "";
  assert.match(body, /joystick no longer moves/);
  assert.match(body, /tester/);
  assert.match(body, /3D Canyon/);
  assert.match(body, /390x844/);
});

test("rate limits to 3 reports per 10 minutes per IP", async () => {
  for (let i = 0; i < 3; i++) assert.equal((await POST(req(valid, "198.51.100.7"))).status, 200);
  const blocked = await POST(req(valid, "198.51.100.7"));
  assert.equal(blocked.status, 429);
  // A different IP is unaffected.
  assert.equal((await POST(req(valid, "198.51.100.8"))).status, 200);
});

test("with a token, creates a labeled GitHub issue", async () => {
  process.env.BUG_REPORT_GITHUB_TOKEN = "test-token";
  const seen: { url: string; body: any; auth: string | null }[] = [];
  globalThis.fetch = (async (url: any, init: any) => {
    seen.push({ url: String(url), body: JSON.parse(init.body), auth: new Headers(init.headers).get("authorization") });
    return new Response(JSON.stringify({ number: 42, html_url: "https://github.com/bam9412/byo-ai-simulation-hub/issues/42" }), { status: 201 });
  }) as typeof fetch;
  const res = await POST(req(valid));
  assert.deepEqual(await res.json(), { ok: true, mode: "github", issueNumber: 42, issueUrl: "https://github.com/bam9412/byo-ai-simulation-hub/issues/42" });
  assert.equal(seen.length, 1);
  assert.equal(seen[0].url, "https://api.github.com/repos/bam9412/byo-ai-simulation-hub/issues");
  assert.deepEqual(seen[0].body.labels, ["user-report"]);
  assert.equal(seen[0].auth, "Bearer test-token");
});

test("retries without labels when GitHub returns 422, and falls back if GitHub keeps failing", async () => {
  process.env.BUG_REPORT_GITHUB_TOKEN = "test-token";
  let calls = 0;
  globalThis.fetch = (async (_url: any, init: any) => {
    calls++;
    const payload = JSON.parse(init.body);
    if (payload.labels) return new Response("{}", { status: 422 });
    return new Response(JSON.stringify({ number: 7, html_url: "https://github.com/x/y/issues/7" }), { status: 201 });
  }) as typeof fetch;
  let data = await (await POST(req(valid))).json();
  assert.equal(data.mode, "github");
  assert.equal(data.issueNumber, 7);
  assert.equal(calls, 2);

  globalThis.fetch = (async () => new Response("{}", { status: 500 })) as typeof fetch;
  data = await (await POST(req(valid))).json();
  assert.equal(data.mode, "fallback");
  assert.match(data.issueUrl, /issues\/new\?/);
});

test("unknown category falls back to Bug / Glitch and repo env is respected", () => {
  const p = parseBugReport({ ...valid, category: "Nonsense" });
  if (!p.ok || p.honeypot) { assert.fail('expected a parsed report'); return; }
  if (p.ok && !p.honeypot) {
    assert.equal(p.value!.category, "Bug / Glitch");
    assert.match(fallbackIssueUrl("someone/fork", p.value!), /^https:\/\/github\.com\/someone\/fork\/issues\/new\?/);
  }
});
