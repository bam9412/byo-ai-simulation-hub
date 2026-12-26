import { backupReadOnlyResponse, isBackupMode } from "../../../../lib/backup";
import { isAdmin } from "../../../../lib/admin";
import { notFound404 } from "../../../../lib/auth";
import { isFailure } from "../../../../lib/result";
import { adminBotView, readDashboard, readInbox, writeBot, writeUsage } from "../../../../lib/store";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const headers = { "Cache-Control": "no-store" };

// Bot-only read and per-bot write. Authorization: Bearer <ADMIN_KEY>. A failed check is a 404.
export async function GET(req: Request) {
  if (!isAdmin(req)) return notFound404();
  const id = new URL(req.url).searchParams.get("id");
  if (!id) return Response.json(await readDashboard(), { headers });
  const one = await adminBotView(id);
  if (!one) return Response.json({ ok: false, error: "Unknown bot id" }, { status: 400, headers });
  const inbox = await readInbox(one.bot.id);
  return Response.json(inbox ? { ...one, inbox } : one, { headers });
}

export async function POST(req: Request) {
  if (!isAdmin(req)) return notFound404();
  // Backup mode: state comes only from main server snapshots.
  if (isBackupMode()) return backupReadOnlyResponse();
  let body: any = null;
  try {
    body = await req.json();
  } catch {
    body = null;
  }
  if (body?.bot) {
    const result = await writeBot(body.bot);
    if (isFailure(result)) return Response.json({ ok: false, error: result.error }, { status: result.status });
    return Response.json({
      ok: true,
      id: result.bot.id,
      revision: result.bot.revision,
      writeId: result.bot.writeId,
      updatedAt: result.bot.updatedAt,
      sample: result.bot.sample,
    });
  }
  if (Array.isArray(body?.bots)) {
    const wrote: string[] = [];
    for (const bot of body.bots) {
      const result = await writeBot(bot);
      if (isFailure(result)) return Response.json({ ok: false, error: result.error, wrote }, { status: result.status });
      wrote.push(result.bot.id);
    }
    return Response.json({ ok: true, wrote });
  }
  if (body?.usage) {
    const result = await writeUsage(body.usage);
    if (isFailure(result)) return Response.json({ ok: false, error: result.error }, { status: result.status });
    return Response.json({ ok: true, usage: result.usage });
  }
  return Response.json({ ok: false, error: "Send { bot }, { bots }, or { usage }. One bot write never replaces another bot's file." }, { status: 400 });
}
