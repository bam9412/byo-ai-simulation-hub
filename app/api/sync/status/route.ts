import { backupStoresVideos } from "../../../../lib/backup";
import { listVideos, syncStatus } from "../../../../lib/sync";
import { syncGuard, syncHeaders } from "../../../../lib/sync-route";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

// Backup only. GET status + stored video sizes (used by sync-push for resume and by failover.sh).
export async function GET(req: Request) {
  const denied = syncGuard(req);
  if (denied) return denied;
  return Response.json(
    { ok: true, ...syncStatus(), storesVideos: backupStoresVideos(), videos: backupStoresVideos() ? await listVideos() : [] },
    { headers: syncHeaders },
  );
}
