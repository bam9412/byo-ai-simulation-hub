import { isAuthed, notFound404 } from "../../../lib/auth";
import { readDashboard } from "../../../lib/store";

export const dynamic = "force-dynamic";
export const revalidate = 0;
export const runtime = "nodejs";

const headers = {
  "Cache-Control": "no-store, max-age=0",
  "CDN-Cache-Control": "no-store",
  "Vercel-CDN-Cache-Control": "no-store",
};

// Read-only. Polling this route must not wake a bot or mark a refresh.
export async function GET() {
  if (!(await isAuthed())) return notFound404();
  return Response.json(await readDashboard(), { headers });
}
