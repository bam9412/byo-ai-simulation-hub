import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { promisify } from "node:util";
import { closeDb, getDb } from "./db";
import {
  assertVideoQuota,
  cleanupVideos,
  DEFAULT_VIDEO_MAX_BYTES,
  findExpiredVideos,
  validateVideoMetadata,
  VideoValidationError,
} from "./video";

const execFileAsync = promisify(execFile);

test("video metadata permits mp4, webm, and mov with matching media types", () => {
  assert.deepEqual(validateVideoMetadata({ filename: "clip.MP4", contentType: "video/mp4", size: 123 }), {
    extension: "mp4",
    contentType: "video/mp4",
    size: 123,
  });
  assert.equal(validateVideoMetadata({ filename: "clip.webm", contentType: "video/webm", size: 1 }).contentType, "video/webm");
  assert.equal(validateVideoMetadata({ filename: "clip.mov", contentType: "video/quicktime", size: 1 }).contentType, "video/quicktime");
  assert.equal(validateVideoMetadata({ filename: "clip.mp4", contentType: "application/octet-stream", size: 1 }).extension, "mp4");
});

test("video metadata rejects unsupported types, mismatches, invalid sizes, and oversized uploads", () => {
  assert.throws(() => validateVideoMetadata({ filename: "clip.avi", size: 1 }), VideoValidationError);
  assert.throws(() => validateVideoMetadata({ filename: "clip.mp4", contentType: "video/webm", size: 1 }), VideoValidationError);
  assert.throws(() => validateVideoMetadata({ filename: "clip.mp4", size: 0 }), VideoValidationError);
  assert.throws(() => validateVideoMetadata({ filename: "clip.mp4", size: DEFAULT_VIDEO_MAX_BYTES + 1 }), VideoValidationError);
  assert.throws(() => validateVideoMetadata({ filename: "clip.mp4", size: 3, maxBytes: 2 }), VideoValidationError);
});

test("disk quota guard accounts for existing files and permits an absent directory", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "outpost-video-quota-"));
  try {
    await fs.writeFile(path.join(root, "existing.mp4"), Buffer.alloc(4));
    assert.deepEqual(await assertVideoQuota(root, 3, 8), { usedBytes: 4, quotaBytes: 8 });
    await assert.rejects(assertVideoQuota(root, 5, 8), VideoValidationError);
    assert.deepEqual(await assertVideoQuota(path.join(root, "missing"), 1, 1), { usedBytes: 0, quotaBytes: 1 });
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test("cleanup is inert unless enabled, then removes only old supported video files", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "outpost-video-cleanup-"));
  const oldTime = new Date("2020-01-01T00:00:00Z");
  try {
    await fs.writeFile(path.join(root, "old.mp4"), "12345");
    await fs.writeFile(path.join(root, "keep.txt"), "keep");
    await fs.utimes(path.join(root, "old.mp4"), oldTime, oldTime);
    assert.deepEqual(await cleanupVideos(root, { olderThanMs: 100, now: Date.now() }), { deleted: 0, freedBytes: 0 });
    assert.deepEqual(await cleanupVideos(root, { olderThanMs: 100, now: Date.now(), enabled: true }), { deleted: 1, freedBytes: 5 });
    assert.equal(await fs.readFile(path.join(root, "keep.txt"), "utf8"), "keep");
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test("findExpiredVideos and cleanupVideos preserve videos referenced by messages", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "outpost-video-referenced-"));
  const oldTime = new Date("2020-01-01T00:00:00Z");
  const referencedId = "550e8400-e29b-41d4-a716-446655440000";
  const orphanId = "660e8400-e29b-41d4-a716-446655440000";
  const freshId = "770e8400-e29b-41d4-a716-446655440000";
  try {
    await fs.writeFile(path.join(root, `${referencedId}.mp4`), "keepme");
    await fs.writeFile(path.join(root, `${orphanId}.webm`), "bye");
    await fs.writeFile(path.join(root, `${freshId}.mov`), "fresh");
    await fs.utimes(path.join(root, `${referencedId}.mp4`), oldTime, oldTime);
    await fs.utimes(path.join(root, `${orphanId}.webm`), oldTime, oldTime);

    const found = await findExpiredVideos(root, {
      olderThanMs: 86_400_000,
      now: Date.now(),
      referencedIds: [referencedId.toUpperCase()],
    });
    assert.deepEqual(found.candidates.map((c) => c.name), [`${orphanId}.webm`]);
    assert.deepEqual(found.skippedReferenced.map((c) => c.name), [`${referencedId}.mp4`]);

    const result = await cleanupVideos(root, {
      olderThanMs: 86_400_000,
      now: Date.now(),
      enabled: true,
      referencedIds: [referencedId.toUpperCase()],
    });
    assert.deepEqual(result, { deleted: 1, freedBytes: 3 });
    assert.equal(await fs.readFile(path.join(root, `${referencedId}.mp4`), "utf8"), "keepme");
    assert.equal(await fs.readFile(path.join(root, `${freshId}.mov`), "utf8"), "fresh");
    await assert.rejects(fs.access(path.join(root, `${orphanId}.webm`)));
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test("cleanup-videos CLI requires both VIDEO_CLEANUP_ENABLED=1 and --apply and protects referenced videos", async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "outpost-video-cli-"));
  const videoDir = path.join(root, "videos");
  const dbPath = path.join(root, "outpost.db");
  const oldTime = new Date("2020-01-01T00:00:00Z");
  const referencedId = "11111111-1111-4111-8111-111111111111";
  const orphanId = "22222222-2222-4222-8222-222222222222";
  const priorDbPath = process.env.DB_PATH;
  const scriptPath = path.resolve(process.cwd(), "scripts", "cleanup-videos.ts");

  try {
    await fs.mkdir(videoDir, { recursive: true });
    await fs.writeFile(path.join(videoDir, `${referencedId}.mp4`), "ref-video");
    await fs.writeFile(path.join(videoDir, `${orphanId}.mp4`), "orphan-video");
    await fs.utimes(path.join(videoDir, `${referencedId}.mp4`), oldTime, oldTime);
    await fs.utimes(path.join(videoDir, `${orphanId}.mp4`), oldTime, oldTime);

    process.env.DB_PATH = dbPath;
    getDb()
      .prepare("INSERT INTO messages (id, bot_id, role, text, at, video_id) VALUES (?, ?, ?, ?, ?, ?)")
      .run("msg-1", "sol-local", "bot", "With clip", "2020-01-01T00:00:00Z", referencedId);
    closeDb();

    const baseEnv: NodeJS.ProcessEnv = { ...process.env, DB_PATH: dbPath };
    delete baseEnv.VIDEO_CLEANUP_ENABLED;

    const runCli = (args: string[], extraEnv: Record<string, string | undefined> = {}) =>
      execFileAsync(process.execPath, ["--import", "tsx", scriptPath, "--dir", videoDir, "--older-than-days", "1", ...args], {
        env: { ...baseEnv, ...extraEnv },
      });

    // 1. Default dry-run lists both and deletes nothing.
    const dry = await runCli([]);
    assert.match(dry.stdout, /mode=DRY-RUN/);
    assert.match(dry.stdout, new RegExp(`CANDIDATE\\s+${orphanId}\\.mp4`));
    assert.match(dry.stdout, new RegExp(`KEEP\\(ref\\)\\s+${referencedId}\\.mp4`));
    assert.equal(await fs.readFile(path.join(videoDir, `${orphanId}.mp4`), "utf8"), "orphan-video");

    // 2. --apply alone deletes nothing.
    const applyOnly = await runCli(["--apply"]);
    assert.match(applyOnly.stdout, /mode=DRY-RUN/);
    assert.match(applyOnly.stdout, /VIDEO_CLEANUP_ENABLED=1/);
    assert.equal(await fs.readFile(path.join(videoDir, `${orphanId}.mp4`), "utf8"), "orphan-video");

    // 3. VIDEO_CLEANUP_ENABLED=1 alone deletes nothing.
    const envOnly = await runCli([], { VIDEO_CLEANUP_ENABLED: "1" });
    assert.match(envOnly.stdout, /mode=DRY-RUN/);
    assert.match(envOnly.stdout, /--apply/);
    assert.equal(await fs.readFile(path.join(videoDir, `${orphanId}.mp4`), "utf8"), "orphan-video");

    // 4. Both flags delete only the unreferenced video.
    const applied = await runCli(["--apply"], { VIDEO_CLEANUP_ENABLED: "1" });
    assert.match(applied.stdout, /mode=APPLY/);
    assert.match(applied.stdout, /Deleted 1 file\(s\)/);
    await assert.rejects(fs.access(path.join(videoDir, `${orphanId}.mp4`)));
    assert.equal(await fs.readFile(path.join(videoDir, `${referencedId}.mp4`), "utf8"), "ref-video");
  } finally {
    closeDb();
    if (priorDbPath === undefined) delete process.env.DB_PATH;
    else process.env.DB_PATH = priorDbPath;
    await fs.rm(root, { recursive: true, force: true });
  }
});
