import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { POST } from "./route";

test("admin video upload requires the bearer key and stores an allowed multipart file", async () => {
  const previousKey = process.env.ADMIN_KEY;
  const previousMax = process.env.VIDEO_MAX_BYTES;
  process.env.ADMIN_KEY = "test-admin-key";
  process.env.VIDEO_MAX_BYTES = "100";
  const directory = path.join(process.cwd(), "data", "videos");
  let createdId: string | undefined;
  try {
    const unauthorized = await POST(new Request("http://localhost/api/admin/video", { method: "POST" }));
    assert.equal(unauthorized.status, 404);

    const body = new FormData();
    body.set("file", new File([new Uint8Array([1, 2, 3])], "clip.mp4", { type: "video/mp4" }));
    const response = await POST(new Request("http://localhost/api/admin/video", {
      method: "POST",
      headers: { Authorization: "Bearer test-admin-key" },
      body,
    }));
    assert.equal(response.status, 201);
    const result = await response.json();
    createdId = result.id;
    assert.equal(result.videoId, result.id);
    assert.equal(result.contentType, "video/mp4");
    assert.deepEqual(await fs.readFile(path.join(directory, `${createdId}.mp4`)), Buffer.from([1, 2, 3]));

    const unsupported = new FormData();
    unsupported.set("file", new File(["x"], "clip.avi", { type: "video/x-msvideo" }));
    const rejected = await POST(new Request("http://localhost/api/admin/video", {
      method: "POST",
      headers: { Authorization: "Bearer test-admin-key" },
      body: unsupported,
    }));
    assert.equal(rejected.status, 400);
  } finally {
    if (createdId) await fs.rm(path.join(directory, `${createdId}.mp4`), { force: true });
    if (previousKey === undefined) delete process.env.ADMIN_KEY;
    else process.env.ADMIN_KEY = previousKey;
    if (previousMax === undefined) delete process.env.VIDEO_MAX_BYTES;
    else process.env.VIDEO_MAX_BYTES = previousMax;
  }
});
