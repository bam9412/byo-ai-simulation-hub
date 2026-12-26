import { backupReadOnlyResponse, isBackupMode } from "../../../../lib/backup";
import { isAuthed, notFound404 } from "../../../../lib/auth";
import { writeBot } from "../../../../lib/store";
import { rosterById } from "../../../../lib/roster";
import { readDashboard } from "../../../../lib/store";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(req: Request) {
  if (!(await isAuthed())) return notFound404();
  if (isBackupMode()) return backupReadOnlyResponse();
  let body: any;
  try { body = await req.json(); } catch { body = null; }
  const botId = typeof body?.botId === "string" ? body.botId.trim() : "";
  const spot = rosterById(botId);
  if (!spot) return Response.json({ ok: false, error: "Unknown bot id" }, { status: 400 });
  const all = body?.all === true;
  const taskText = typeof body?.taskText === "string" ? body.taskText : undefined;
  const index = Number.isInteger(body?.index) && body.index >= 0 ? body.index : undefined;
  if (!all && taskText === undefined && index === undefined) return Response.json({ ok: false, error: "Specify all, taskText, or index" }, { status: 400 });
  const dashboard = await readDashboard();
  const current = dashboard.bots.find((bot) => bot.id === spot.id);
  if (!current) return Response.json({ ok: false, error: "Bot not found" }, { status: 404 });
  let removeIndex = -1;
  if (!all) {
    removeIndex = index !== undefined ? index : current.tasks.findIndex((task) => task.text === taskText);
    if (removeIndex < 0 || removeIndex >= current.tasks.length || (taskText !== undefined && current.tasks[removeIndex]?.text !== taskText)) {
      return Response.json({ ok: false, error: "Task not found" }, { status: 404 });
    }
  }
  const tasks = all ? [] : current.tasks.filter((_, i) => i !== removeIndex);
  const result = await writeBot({ ...current, id: spot.id, sample: false, tasks });
  if (result.ok === false) return Response.json({ ok: false, error: result.error }, { status: result.status });
  return Response.json({ ok: true, botId: spot.id, tasks: result.bot.tasks, revision: result.bot.revision }, { headers: { "Cache-Control": "no-store" } });
}
