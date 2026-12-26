#!/usr/bin/env node
/**
 * Import an exported live-board snapshot (GET /api/admin/data + GET /api/admin/chat?id=...)
 * into the local SQLite database.
 *
 * Usage:
 *   npx tsx scripts/migrate-export.ts --file path/to/export.json [--db path/to/outpost.db] [--include-sample]
 *   npx tsx scripts/migrate-export.ts --dir path/to/export-dir [--db path/to/outpost.db] [--include-sample]
 */
import fs from "node:fs/promises";
import path from "node:path";
import { closeDb, resolveDbPath } from "../lib/db";
import { importExportBundle, type ExportBundle } from "../lib/migrate";
import { ROSTER } from "../lib/roster";

function usage(): never {
  console.error(
    "Usage: migrate-export.ts (--file <bundle.json> | --dir <export-dir>) [--db <outpost.db>] [--include-sample]",
  );
  process.exit(1);
}

async function readJsonIfExists(filePath: string): Promise<unknown | null> {
  try {
    const raw = await fs.readFile(filePath, "utf8");
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

async function loadFromDir(dir: string): Promise<ExportBundle> {
  const data =
    (await readJsonIfExists(path.join(dir, "data.json"))) ??
    (await readJsonIfExists(path.join(dir, "admin-data.json")));

  const chats: Record<string, unknown> = {};
  for (const spot of ROSTER) {
    const candidates = [
      path.join(dir, "chat", `${spot.id}.json`),
      path.join(dir, "chats", `${spot.id}.json`),
      path.join(dir, `chat-${spot.id}.json`),
      path.join(dir, `${spot.id}.json`),
      path.join(dir, "chat", `${spot.slug}.json`),
      path.join(dir, `chat-${spot.slug}.json`),
    ];
    for (const candidate of candidates) {
      const parsed = await readJsonIfExists(candidate);
      if (parsed) {
        chats[spot.id] = parsed;
        break;
      }
    }
  }

  return {
    data: (data && typeof data === "object" ? data : undefined) as ExportBundle["data"],
    chats: chats as ExportBundle["chats"],
  };
}

async function main() {
  const args = process.argv.slice(2);
  let fileArg = "";
  let dirArg = "";
  let dbArg = "";
  let includeSample = false;

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === "--file" && args[i + 1]) fileArg = args[++i];
    else if (arg === "--dir" && args[i + 1]) dirArg = args[++i];
    else if (arg === "--db" && args[i + 1]) dbArg = args[++i];
    else if (arg === "--include-sample") includeSample = true;
    else usage();
  }

  if ((!fileArg && !dirArg) || (fileArg && dirArg)) usage();
  if (dbArg) process.env.DB_PATH = dbArg;

  const bundle: ExportBundle = fileArg
    ? (JSON.parse(await fs.readFile(fileArg, "utf8")) as ExportBundle)
    : await loadFromDir(dirArg);

  try {
    const summary = await importExportBundle(bundle, { includeSample });
    console.log(
      JSON.stringify(
        {
          ok: true,
          dbPath: resolveDbPath(),
          ...summary,
        },
        null,
        2,
      ),
    );
  } finally {
    closeDb();
  }
}

main().catch((err) => {
  console.error("migrate-export failed:", err instanceof Error ? err.message : String(err));
  process.exit(1);
});
