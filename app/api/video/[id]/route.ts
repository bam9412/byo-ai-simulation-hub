import { isBackupMode } from "../../../../lib/backup";
import fs from "node:fs/promises";
import { createReadStream } from "node:fs";
import { Readable } from "node:stream";
import path from "node:path";
import { COOKIE, notFound404, validToken } from "../../../../lib/auth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

const TYPES: Record<string, string> = {
  mp4: "video/mp4",
  webm: "video/webm",
  mov: "video/quicktime",
};

function contentRange(range: string | null, size: number): { start: number; end: number } | null | false {
  if (!range) return null;
  const match = /^bytes=(\d*)-(\d*)$/.exec(range.trim());
  if (!match || (!match[1] && !match[2])) return false;
  let start: number;
  let end: number;
  if (!match[1]) {
    const suffix = Number(match[2]);
    if (!Number.isSafeInteger(suffix) || suffix <= 0) return false;
    start = Math.max(0, size - suffix);
    end = size - 1;
  } else {
    start = Number(match[1]);
    end = match[2] ? Number(match[2]) : size - 1;
  }
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start >= size || end < start) return false;
  return { start, end: Math.min(end, size - 1) };
}

export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const cookie = req.headers.get("cookie")?.split(";").map((part) => part.trim()).find((part) => part.startsWith(`${COOKIE}=`));
  if (!validToken(cookie?.slice(COOKIE.length + 1))) return notFound404();

  const { id } = await params;
  if (!/^[a-f0-9-]{36}$/i.test(id)) return notFound404();
  const directory = path.join(process.cwd(), "data", "videos");
  let extension: string | undefined;
  let size = 0;
  for (const ext of Object.keys(TYPES)) {
    const candidate = path.join(directory, `${id}.${ext}`);
    try {
      const stat = await fs.stat(candidate);
      extension = ext;
      size = stat.size;
      break;
    } catch {
      // Try the next supported extension.
    }
  }
  if (!extension) {
    // Backup copy: the video may not have been synced. Answer cleanly instead of a bare 404.
    if (isBackupMode()) {
      return Response.json(
        { ok: false, error: "This video is not on the backup copy.", backup: true },
        { status: 404, headers: { "Cache-Control": "no-store" } },
      );
    }
    return notFound404();
  }

  const filename = `${id}.${extension}`;
  const range = contentRange(req.headers.get("range"), size);
  const common = {
    "Accept-Ranges": "bytes",
    "Cache-Control": "private, no-store",
    "Content-Type": TYPES[extension],
    "X-Content-Type-Options": "nosniff",
  };
  if (range === false) {
    return new Response(null, { status: 416, headers: { ...common, "Content-Range": `bytes */${size}` } });
  }
  if (range) {
    const length = range.end - range.start + 1;
    const stream = Readable.toWeb(createReadStream(path.join(process.cwd(), "data", "videos", filename), { start: range.start, end: range.end }));
    return new Response(stream as ReadableStream, {
      status: 206,
      headers: { ...common, "Content-Length": String(length), "Content-Range": `bytes ${range.start}-${range.end}/${size}` },
    });
  }
  const stream = Readable.toWeb(createReadStream(path.join(process.cwd(), "data", "videos", filename)));
  return new Response(stream as ReadableStream, {
    status: 200,
    headers: { ...common, "Content-Length": String(size) },
  });
}
