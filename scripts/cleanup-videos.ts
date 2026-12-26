import fs from "node:fs";
import path from "node:path";
import { closeDb, getDb, resolveDbPath } from "../lib/db";
import { cleanupVideos, findExpiredVideos } from "../lib/video";

const MS_PER_DAY = 24 * 60 * 60 * 1000;
const DEFAULT_OLDER_THAN_DAYS = 30;

type CliArgs = {
  olderThanDays: number;
  apply: boolean;
  dir: string;
  help: boolean;
};

function usage(): string {
  return [
    "Usage: tsx scripts/cleanup-videos.ts [--older-than-days N] [--apply] [--dir PATH]",
    "",
    "Lists video files in data/videos/ older than N days (default: 30).",
    "Dry-run by default. Deletes files ONLY when BOTH VIDEO_CLEANUP_ENABLED=1",
    "and --apply are provided. Never deletes videos still referenced by",
    "messages.video_id in SQLite.",
  ].join("\n");
}

function parseDays(raw: string): number {
  if (!/^\d+(\.\d+)?$/.test(raw.trim())) {
    throw new Error(`Invalid --older-than-days value: "${raw}"`);
  }
  const days = Number(raw);
  if (!Number.isFinite(days) || days < 0) {
    throw new Error(`--older-than-days must be a non-negative number, got "${raw}"`);
  }
  return days;
}

function parseArgs(argv: string[]): CliArgs {
  let olderThanDays = DEFAULT_OLDER_THAN_DAYS;
  let apply = false;
  let dir = path.join(process.cwd(), "data", "videos");
  let help = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--help" || arg === "-h") {
      help = true;
    } else if (arg === "--apply") {
      apply = true;
    } else if (arg === "--older-than-days") {
      const value = argv[i + 1];
      if (value === undefined) throw new Error("Missing value for --older-than-days");
      olderThanDays = parseDays(value);
      i += 1;
    } else if (arg.startsWith("--older-than-days=")) {
      olderThanDays = parseDays(arg.slice("--older-than-days=".length));
    } else if (arg === "--dir") {
      const value = argv[i + 1];
      if (!value) throw new Error("Missing value for --dir");
      dir = path.resolve(value);
      i += 1;
    } else if (arg.startsWith("--dir=")) {
      const value = arg.slice("--dir=".length);
      if (!value) throw new Error("Missing value for --dir");
      dir = path.resolve(value);
    } else {
      throw new Error(`Unknown argument: ${arg}`);
    }
  }

  return { olderThanDays, apply, dir, help };
}

function loadReferencedVideoIds(dbPath: string): { ids: Set<string>; dbExists: boolean } {
  if (!fs.existsSync(dbPath)) {
    return { ids: new Set(), dbExists: false };
  }
  try {
    const rows = getDb()
      .prepare("SELECT DISTINCT video_id FROM messages WHERE video_id IS NOT NULL AND video_id != ''")
      .all() as { video_id: string }[];
    return {
      ids: new Set(rows.map((row) => row.video_id)),
      dbExists: true,
    };
  } finally {
    closeDb();
  }
}

async function main(): Promise<void> {
  let args: CliArgs;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (error) {
    console.error((error as Error).message);
    console.error("");
    console.error(usage());
    process.exit(1);
  }

  if (args.help) {
    console.log(usage());
    return;
  }

  const envEnabled = process.env.VIDEO_CLEANUP_ENABLED === "1";
  const willDelete = args.apply && envEnabled;
  const dbPath = resolveDbPath();
  const { ids: referencedIds, dbExists } = loadReferencedVideoIds(dbPath);

  if (!dbExists) {
    if (willDelete) {
      console.error(`Refusing to delete: SQLite database not found at ${dbPath}`);
      process.exit(1);
    }
    console.warn(`Warning: SQLite database not found at ${dbPath}; cannot verify referenced messages.video_id rows.`);
  }

  const olderThanMs = args.olderThanDays * MS_PER_DAY;
  const now = Date.now();
  const { candidates, skippedReferenced } = await findExpiredVideos(args.dir, {
    olderThanMs,
    now,
    referencedIds,
  });

  const candidateBytes = candidates.reduce((sum, item) => sum + item.size, 0);
  const mode = willDelete ? "APPLY" : "DRY-RUN";

  console.log(`[cleanup-videos] mode=${mode} dir=${args.dir} olderThanDays=${args.olderThanDays} db=${dbPath}`);
  console.log(`[cleanup-videos] candidates=${candidates.length} (${candidateBytes} bytes), skippedReferenced=${skippedReferenced.length}`);

  for (const item of candidates) {
    const mtimeIso = new Date(item.mtimeMs).toISOString();
    console.log(`  CANDIDATE  ${item.name}  ${item.size}B  mtime=${mtimeIso}`);
  }
  for (const item of skippedReferenced) {
    const mtimeIso = new Date(item.mtimeMs).toISOString();
    console.log(`  KEEP(ref)  ${item.name}  ${item.size}B  mtime=${mtimeIso}`);
  }

  if (!willDelete) {
    if (args.apply && !envEnabled) {
      console.log("[cleanup-videos] Not deleting: set VIDEO_CLEANUP_ENABLED=1 alongside --apply to delete files.");
    } else if (!args.apply && envEnabled) {
      console.log("[cleanup-videos] Not deleting: pass --apply alongside VIDEO_CLEANUP_ENABLED=1 to delete files.");
    } else {
      console.log("[cleanup-videos] Dry-run complete: no files deleted.");
    }
    return;
  }

  const result = await cleanupVideos(args.dir, {
    olderThanMs,
    now,
    enabled: true,
    referencedIds,
  });
  console.log(`[cleanup-videos] Deleted ${result.deleted} file(s), freed ${result.freedBytes} bytes.`);
}

main().catch((error) => {
  console.error("[cleanup-videos] Error:", error instanceof Error ? error.message : error);
  process.exit(1);
});
