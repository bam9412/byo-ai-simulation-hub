import fs from "node:fs/promises";
import path from "node:path";
import { closeDb } from "../lib/db";
import { exportSnapshot, SYNC_MESSAGES_PER_BOT_DEFAULT, videoDir, type SyncVideo } from "../lib/sync";
import { argValue, loadEnvFile, resolveTarget, syncFetch } from "./sync-common";

// main server -> backup. Pushes the snapshot (state + recent messages) and videos (chunked, resumable).
// Usage: tsx scripts/sync-push.ts [--dry-run] [--backup-url URL] [--per-bot N] [--no-videos]
//        [--chunk-bytes N] [--max-video-bytes N] [--env-file PATH]

const DEFAULT_CHUNK = 4 * 1024 * 1024;
const DEFAULT_MAX_VIDEO = 200 * 1024 * 1024;
const MESSAGE_BATCH = 500;
const USAGE =
  "Usage: tsx scripts/sync-push.ts [--dry-run] [--backup-url URL] [--per-bot N] [--no-videos] [--chunk-bytes N] [--max-video-bytes N] [--env-file PATH]";

function num(args: string[], name: string, fallback: number): number {
  const v = Number(argValue(args, name));
  return Number.isSafeInteger(v) && v > 0 ? v : fallback;
}

async function pushVideos(target: { url: string; key: string }, videos: SyncVideo[], chunkBytes: number, maxVideo: number) {
  let sent = 0, skipped = 0, tooBig = 0;
  for (const v of videos) {
    if (v.size > maxVideo) {
      tooBig++;
      console.log("  skip video " + v.id + ": " + v.size + " bytes exceeds --max-video-bytes " + maxVideo);
      continue;
    }
    const q = (offset: number) => "/api/sync/video?id=" + v.id + "&ext=" + v.ext + "&offset=" + offset + "&total=" + v.size;
    const head = await syncFetch(target, q(0));
    if (head.status === 409) {
      skipped++;
      continue;
    }
    if (!head.ok) throw new Error("video status check failed: HTTP " + head.status);
    let offset = Number((await head.json()).size) || 0;
    if (offset === v.size) {
      skipped++;
      continue;
    }
    if (offset > v.size) offset = 0;
    const fh = await fs.open(path.join(videoDir(), v.id + "." + v.ext), "r");
    try {
      let retries = 0;
      while (offset < v.size) {
        const len = Math.min(chunkBytes, v.size - offset);
        const buf = Buffer.alloc(len);
        await fh.read(buf, 0, len, offset);
        const res = await syncFetch(target, q(offset), { method: "PUT", body: buf });
        if (res.status === 409) {
          const body = await res.json().catch(() => ({} as any));
          if (typeof body.size === "number" && retries++ < 5) {
            offset = body.size > v.size ? 0 : body.size;
            continue;
          }
          throw new Error("video " + v.id + ": resume failed");
        }
        if (!res.ok) throw new Error("video " + v.id + ": chunk upload failed HTTP " + res.status);
        offset = Number((await res.json()).size) || offset + len;
      }
    } finally {
      await fh.close();
    }
    sent++;
  }
  return { sent, skipped, tooBig };
}

export async function main(args = process.argv.slice(2)): Promise<number> {
  if (args.includes("--help")) {
    console.log(USAGE);
    return 0;
  }
  loadEnvFile(argValue(args, "--env-file"));
  const dryRun = args.includes("--dry-run");
  const noVideos = args.includes("--no-videos");
  const perBot = num(args, "--per-bot", SYNC_MESSAGES_PER_BOT_DEFAULT);
  const chunkBytes = num(args, "--chunk-bytes", DEFAULT_CHUNK);
  const maxVideo = num(args, "--max-video-bytes", DEFAULT_MAX_VIDEO);
  const snap = await exportSnapshot({ perBot, includeVideos: !noVideos });
  closeDb();
  console.log("Snapshot: " + snap.kv.length + " state keys, " + snap.messages.length + " messages, " + snap.videos.length + " videos.");
  if (dryRun) {
    console.log("Dry run: nothing sent.");
    return 0;
  }
  const target = resolveTarget(args);
  if ("error" in target) {
    console.error(target.error);
    return 2;
  }
  const status = await syncFetch(target, "/api/sync/status");
  if (!status.ok) {
    console.error("Backup status failed: HTTP " + status.status + " (check BACKUP_URL, SYNC_PUSH_KEY, and that the target runs with BACKUP_MODE=1)");
    return 1;
  }
  const st = await status.json();
  if (st.role !== "backup") {
    console.error("Target is not running in backup mode.");
    return 1;
  }
  // First batch carries state; messages go in batches so each request stays small (resume = re-run, idempotent).
  const batches: unknown[][] = [];
  for (let i = 0; i < snap.messages.length; i += MESSAGE_BATCH) batches.push(snap.messages.slice(i, i + MESSAGE_BATCH));
  if (!batches.length) batches.push([]);
  let inserted = 0, skipped = 0;
  for (let i = 0; i < batches.length; i++) {
    const res = await syncFetch(target, "/api/sync/push", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ version: snap.version, exportedAt: snap.exportedAt, kv: i === 0 ? snap.kv : [], messages: batches[i] }),
    });
    if (!res.ok) {
      console.error("Snapshot batch " + (i + 1) + "/" + batches.length + " failed: HTTP " + res.status + ". Re-run to resume; merges are idempotent.");
      return 1;
    }
    const body = await res.json();
    inserted += body.messages?.inserted ?? 0;
    skipped += body.messages?.skipped ?? 0;
  }
  console.log("Pushed snapshot: messages inserted " + inserted + ", already present " + skipped + ".");
  if (!noVideos && st.storesVideos !== false && snap.videos.length) {
    const r = await pushVideos(target, snap.videos, chunkBytes, maxVideo);
    console.log("Videos: uploaded " + r.sent + ", already on backup " + r.skipped + ", too large " + r.tooBig + ".");
  } else if (!noVideos && st.storesVideos === false) {
    console.log("Backup does not store videos (BACKUP_SYNC_VIDEOS=0); videos skipped.");
  }
  return 0;
}

if (process.argv[1] && /sync-push\.(ts|js|mjs)$/.test(process.argv[1])) {
  main().then((c) => process.exit(c)).catch((e) => {
    console.error("sync-push failed: " + (e?.message || e));
    process.exit(1);
  });
}
