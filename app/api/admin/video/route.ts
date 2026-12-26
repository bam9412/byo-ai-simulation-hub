import { backupReadOnlyResponse, isBackupMode } from "../../../../lib/backup";
import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { isAdmin } from "../../../../lib/admin";
import { notFound404 } from "../../../../lib/auth";
import { assertVideoQuota, maxVideoBytes, validateVideoMetadata, VideoValidationError } from "../../../../lib/video";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const headers = { "Cache-Control": "no-store" };

// Multipart form field `file`; returns the generated id used by /api/video/<id>.
export async function POST(req: Request) {
  if (!isAdmin(req)) return notFound404();
  // Backup mode: videos arrive only via the main server sync push.
  if (isBackupMode()) return backupReadOnlyResponse();

  const rawLength = req.headers.get("content-length");
  const declaredLength = rawLength === null ? null : Number(rawLength);
  if (declaredLength !== null && Number.isSafeInteger(declaredLength) && declaredLength > maxVideoBytes() + 1024 * 1024) {
    return Response.json({ ok: false, error: "Video exceeds the upload size limit" }, { status: 413, headers });
  }

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return Response.json({ ok: false, error: "Expected multipart form data with a video file" }, { status: 400, headers });
  }
  const file = form.get("file");
  if (!(file instanceof File)) {
    return Response.json({ ok: false, error: "Missing video file field" }, { status: 400, headers });
  }

  let metadata;
  try {
    metadata = validateVideoMetadata({ filename: file.name, contentType: file.type, size: file.size });
  } catch (error) {
    if (error instanceof VideoValidationError) {
      const status = error.message.includes("size limit") ? 413 : 400;
      return Response.json({ ok: false, error: error.message }, { status, headers });
    }
    throw error;
  }

  const directory = path.join(process.cwd(), "data", "videos");
  try {
    await assertVideoQuota(directory, metadata.size);
    await fs.mkdir(directory, { recursive: true });
    const id = crypto.randomUUID();
    await fs.writeFile(path.join(directory, `${id}.${metadata.extension}`), Buffer.from(await file.arrayBuffer()), { flag: "wx" });
    return Response.json({ ok: true, id, videoId: id, contentType: metadata.contentType, size: metadata.size }, { status: 201, headers });
  } catch (error) {
    if (error instanceof VideoValidationError) {
      return Response.json({ ok: false, error: error.message }, { status: 413, headers });
    }
    return Response.json({ ok: false, error: "Video could not be stored" }, { status: 503, headers });
  }
}
