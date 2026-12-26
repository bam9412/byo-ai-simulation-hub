import { closeDb } from "../lib/db";
import { mergePulledIntoHp } from "../lib/sync";
import { argValue, loadEnvFile, resolveTarget, syncFetch } from "./sync-common";

// Backup -> main server. Pulls bot replies written on the backup during the outage (pending_sync=1),
// merges them into the main server DB by message id (no duplicates, chronological by "at"), then tells the
// backup they are synced. Idempotent: if the ack is lost, the next pull merges nothing new.
// Usage: tsx scripts/sync-pull.ts [--dry-run] [--backup-url URL] [--env-file PATH]

const USAGE = "Usage: tsx scripts/sync-pull.ts [--dry-run] [--backup-url URL] [--env-file PATH]";

export async function main(args = process.argv.slice(2)): Promise<number> {
  if (args.includes("--help")) {
    console.log(USAGE);
    return 0;
  }
  loadEnvFile(argValue(args, "--env-file"));
  const dryRun = args.includes("--dry-run");
  if ((process.env.BACKUP_MODE || "").trim() === "1") {
    console.error("sync-pull runs on the main server, not on the backup (BACKUP_MODE=1).");
    return 2;
  }
  const target = resolveTarget(args);
  if ("error" in target) {
    console.error(target.error);
    return 2;
  }
  const res = await syncFetch(target, "/api/sync/pending");
  if (!res.ok) {
    console.error("Backup pending fetch failed: HTTP " + res.status);
    return 1;
  }
  const pending: unknown[] = (await res.json()).messages || [];
  console.log("Backup has " + pending.length + " pending message(s).");
  if (dryRun) {
    console.log("Dry run: nothing merged or acknowledged.");
    closeDb();
    return 0;
  }
  if (!pending.length) {
    closeDb();
    return 0;
  }
  const merged = mergePulledIntoHp(pending);
  closeDb();
  console.log("Merged into main server: inserted " + merged.inserted + ", already present " + merged.skipped + ", invalid " + merged.invalid + ".");
  const ids = pending.map((m: any) => m?.id).filter((id) => typeof id === "string");
  const ack = await syncFetch(target, "/api/sync/pending", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ids }),
  });
  if (!ack.ok) {
    console.error("Ack failed: HTTP " + ack.status + ". Messages are merged on the main server; re-run sync-pull to acknowledge.");
    return 1;
  }
  console.log("Backup acknowledged " + (await ack.json()).marked + " message(s) as synced.");
  return 0;
}

if (process.argv[1] && /sync-pull\.(ts|js|mjs)$/.test(process.argv[1])) {
  main().then((c) => process.exit(c)).catch((e) => {
    console.error("sync-pull failed: " + (e?.message || e));
    process.exit(1);
  });
}
