import fs from "node:fs";
import path from "node:path";

// Shared CLI helpers for scripts/sync-push.ts and scripts/sync-pull.ts.
// Secrets (SYNC_PUSH_KEY) are read from env and never printed.

export function loadEnvFile(file?: string): void {
  const candidates = file
    ? [file]
    : [path.join(process.cwd(), ".env.local"), path.join(process.env.HOME || "", ".config", "outposthub", "outposthub.env")];
  for (const f of candidates) {
    let text = "";
    try {
      text = fs.readFileSync(f, "utf8");
    } catch {
      continue;
    }
    for (const line of text.split(/\r?\n/)) {
      const m = /^\s*(?:export\s+)?([A-Z0-9_]+)\s*=\s*(.*)\s*$/.exec(line);
      if (!m || line.trim().startsWith("#")) continue;
      let v = m[2].trim();
      if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
      if (process.env[m[1]] === undefined) process.env[m[1]] = v;
    }
    if (file) return;
  }
}

export function argValue(args: string[], name: string): string | undefined {
  const i = args.indexOf(name);
  if (i >= 0 && i + 1 < args.length) return args[i + 1];
  const eq = args.find((a) => a.startsWith(name + "="));
  return eq ? eq.slice(name.length + 1) : undefined;
}

export type SyncTarget = { url: string; key: string };

export function resolveTarget(args: string[]): SyncTarget | { error: string } {
  const url = (argValue(args, "--backup-url") || process.env.BACKUP_URL || "").trim().replace(/\/+$/, "");
  const key = (process.env.SYNC_PUSH_KEY || "").trim();
  if (!url) return { error: "No backup URL. Set BACKUP_URL or pass --backup-url https://..." };
  if (!/^https:\/\//.test(url) && !/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(url)) {
    return { error: "Backup URL must be https:// (plain http is allowed only for localhost tests)" };
  }
  if (!key || key.length < 24) return { error: "SYNC_PUSH_KEY is missing or shorter than 24 characters" };
  return { url, key };
}

export async function syncFetch(t: SyncTarget, pathname: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers || {});
  headers.set("Authorization", "Bearer " + t.key);
  return fetch(t.url + pathname, { ...init, headers, signal: AbortSignal.timeout(60_000) });
}
