import fs from "node:fs/promises";
import path from "node:path";
import { backupStoresVideos } from "../../../../lib/backup";
import { storedVideoSize, validVideoName, videoDir } from "../../../../lib/sync";
import { maxVideoBytes } from "../../../../lib/video";
import { syncGuard, syncHeaders } from "../../../../lib/sync-route";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// Backup only. Resumable chunked video upload from the main server.
// ?id=<uuid>&ext=mp4|webm|mov&offset=<bytes already sent>&total=<full size>
// GET returns { size } already stored. PUT appends a chunk only when offset == stored size;
// otherwise 409 with { size } so the client resumes from the stored offset.
function parse(req: Request) {
  const q = new URL(req.url).searchParams;
  const id = (q.get("id") || "").toLowerCase();
  const ext = (q.get("ext") || "").toLowerCase();
  const offset = Number(q.get("offset") || "0");
  const total = Number(q.get("total") || "0");
  if (!validVideoName(id, ext) || !Number.isSafeInteger(offset) || offset < 0 || !Number.isSafeInteger(total) || total <= 0) return null;
  return { id, ext, offset, total };
}

export async function GET(req: Request) {
  const denied = syncGuard(req);
  if (denied) return denied;
  const p = parse(req);
  if (!p) return Response.json({ ok: false, error: "Bad video parameters" }, { status: 400, headers: syncHeaders });
  return Response.json({ ok: true, size: await storedVideoSize(p.id, p.ext) }, { headers: syncHeaders });
}

export async function PUT(req: Request) {
  const denied = syncGuard(req);
  if (denied) return denied;
  if (!backupStoresVideos()) {
    return Response.json({ ok: false, error: "This backup does not store videos" }, { status: 409, headers: syncHeaders });
  }
  const p = parse(req);
  if (!p) return Response.json({ ok: false, error: "Bad video parameters" }, { status: 400, headers: syncHeaders });
  if (p.total > maxVideoBytes()) {
    return Response.json({ ok: false, error: "Video exceeds the upload size limit" }, { status: 413, headers: syncHeaders });
  }
  const chunk = Buffer.from(await req.arrayBuffer());
  const dir = videoDir();
  const part = path.join(dir, `${p.id}.${p.ext}.syncpart`);
  const final = path.join(dir, `${p.id}.${p.ext}`);
  try {
    await fs.mkdir(dir, { recursive: true });
    const done = await storedVideoSize(p.id, p.ext);
    if (done === p.total) return Response.json({ ok: true, size: done, complete: true }, { headers: syncHeaders });
    let have = 0;
    try {
      have = (await fs.stat(part)).size;
    } catch {
      have = 0;
    }
    // A stale partial bigger than the declared total cannot be resumed; restart it.
    if (have > p.total) have = 0;
    if (p.offset !== have) {
      return Response.json({ ok: false, error: "Offset mismatch", size: have }, { status: 409, headers: syncHeaders });
    }
    if (have + chunk.length > p.total) {
      return Response.json({ ok: false, error: "Chunk exceeds declared total" }, { status: 400, headers: syncHeaders });
    }
    if (p.offset === 0) await fs.writeFile(part, chunk); // also truncates a stale partial
    else await fs.appendFile(part, chunk);
    const size = have + chunk.length;
    if (size === p.total) {
      await fs.rename(part, final);
      return Response.json({ ok: true, size, complete: true }, { headers: syncHeaders });
    }
    return Response.json({ ok: true, size, complete: false }, { headers: syncHeaders });
  } catch {
    return Response.json({ ok: false, error: "Video could not be stored" }, { status: 503, headers: syncHeaders });
  }
}
