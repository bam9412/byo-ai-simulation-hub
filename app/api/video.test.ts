import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { COOKIE, makeToken } from "../../lib/auth";
import { GET } from "./video/[id]/route";

test("video endpoint protects files and serves valid byte ranges", async () => {
  const prior = { CONTROL_ACCESS_TOKEN: process.env.CONTROL_ACCESS_TOKEN, SESSION_SECRET: process.env.SESSION_SECRET };
  process.env.CONTROL_ACCESS_TOKEN = "test-access-token-0123456789abcdef";
  process.env.SESSION_SECRET = "test-session-secret-0123456789abcdef";
  const id = "550e8400-e29b-41d4-a716-446655440000";
  const file = path.join(process.cwd(), "data", "videos", `${id}.mp4`);
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, "0123456789");
  const token = makeToken();
  const request = (range?: string, cookie = `${COOKIE}=${token}`) => new Request(`http://localhost/api/video/${id}`, {
    headers: { cookie, ...(range ? { range } : {}) },
  });
  try {
    assert.equal((await GET(request(undefined, ""), { params: Promise.resolve({ id }) })).status, 404);
    const partial = await GET(request("bytes=2-5"), { params: Promise.resolve({ id }) });
    assert.equal(partial.status, 206);
    assert.equal(partial.headers.get("content-type"), "video/mp4");
    assert.equal(partial.headers.get("content-range"), "bytes 2-5/10");
    assert.equal(await partial.text(), "2345");
    const suffix = await GET(request("bytes=-3"), { params: Promise.resolve({ id }) });
    assert.equal(await suffix.text(), "789");
    const invalid = await GET(request("bytes=50-60"), { params: Promise.resolve({ id }) });
    assert.equal(invalid.status, 416);
    assert.equal(invalid.headers.get("content-range"), "bytes */10");
  } finally {
    await fs.rm(file, { force: true });
    if (prior.CONTROL_ACCESS_TOKEN === undefined) delete process.env.CONTROL_ACCESS_TOKEN;
    else process.env.CONTROL_ACCESS_TOKEN = prior.CONTROL_ACCESS_TOKEN;
    if (prior.SESSION_SECRET === undefined) delete process.env.SESSION_SECRET;
    else process.env.SESSION_SECRET = prior.SESSION_SECRET;
  }
});
