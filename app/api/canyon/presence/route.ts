import { isAuthed, notFound404 } from "../../../../lib/auth";
import { canyonHubEnabled } from "../../../../lib/canyonHub/hubToggle";
import { listOthers, presenceStore, prunePresence, registerHits, removePresence, selfState, tickPvp, upsertPresence } from "../../../../lib/canyonHub/presence";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
const headers = { "Cache-Control": "no-store, max-age=0", "CDN-Cache-Control": "no-store", "Vercel-CDN-Cache-Control": "no-store" };
async function allowed() { return await isAuthed() && canyonHubEnabled(); }
function validateId(id: unknown): id is string { return typeof id === "string" && /^[A-Za-z0-9_-]{8,64}$/.test(id); }
function response(body: unknown, status = 200) { return Response.json(body, { status, headers }); }
export async function POST(request: Request) {
  if (!(await allowed())) return notFound404();
  const leave = new URL(request.url).searchParams.get("leave") === "1";
  let raw: string;
  try { raw = await request.text(); } catch { return response({ error: "Invalid body" }, 400); }
  if (new TextEncoder().encode(raw).byteLength > 4096) return response({ error: "Body too large" }, 400);
  let body: Record<string, unknown>;
  try { body = JSON.parse(raw); } catch { return response({ error: "Invalid JSON" }, 400); }
  if (!body || typeof body !== "object" || Array.isArray(body) || !validateId(body.clientId)) return response({ error: "Invalid clientId" }, 400);
  const map = presenceStore();
  if (leave || body.leave === true) { prunePresence(map); removePresence(map, body.clientId); return response({ players: [], online: map.size }); }
  const result = upsertPresence(map, { clientId: body.clientId, name: String(body.name ?? ""), color: String(body.color ?? ""), x: body.x as number, y: body.y as number, z: body.z as number, yaw: body.yaw as number, moving: Boolean(body.moving), holstered: Boolean(body.holstered), shots: Array.isArray(body.shots) ? body.shots : [] });
  if (Array.isArray(body.hits) && body.hits.length) registerHits(map, body.clientId, body.hits);
  tickPvp(map);
  return response({ players: listOthers(map, body.clientId), online: map.size, you: selfState(map, body.clientId), ...(result.accepted ? {} : { rejected: "Player limit reached" }) });
}
export async function DELETE(request: Request) {
  if (!(await allowed())) return notFound404();
  const id = new URL(request.url).searchParams.get("clientId");
  if (!validateId(id)) return response({ error: "Invalid clientId" }, 400);
  const map = presenceStore(); prunePresence(map); removePresence(map, id); return response({ players: [], online: map.size });
}
