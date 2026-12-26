import fs from "node:fs/promises";
import path from "node:path";

export const DEFAULT_VIDEO_MAX_BYTES = 200 * 1024 * 1024;
export const DEFAULT_VIDEO_QUOTA_BYTES = 10 * 1024 * 1024 * 1024;

const VIDEO_TYPES = {
  mp4: "video/mp4",
  webm: "video/webm",
  mov: "video/quicktime",
} as const;

export type VideoExtension = keyof typeof VIDEO_TYPES;
export type VideoMetadata = {
  extension: VideoExtension;
  contentType: (typeof VIDEO_TYPES)[VideoExtension];
  size: number;
};

export class VideoValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "VideoValidationError";
  }
}

function positiveInteger(value: string | undefined, fallback: number): number {
  if (!value || !/^\d+$/.test(value)) return fallback;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : fallback;
}

export function maxVideoBytes(): number {
  return positiveInteger(process.env.VIDEO_MAX_BYTES, DEFAULT_VIDEO_MAX_BYTES);
}

export function videoDiskQuotaBytes(): number {
  return positiveInteger(process.env.VIDEO_DISK_QUOTA_BYTES, DEFAULT_VIDEO_QUOTA_BYTES);
}

export function validateVideoMetadata(input: {
  filename: string;
  contentType?: string | null;
  size: number;
  maxBytes?: number;
}): VideoMetadata {
  const filename = path.basename(input.filename.replaceAll("\\", "/"));
  const extension = path.extname(filename).slice(1).toLowerCase() as VideoExtension;
  const contentType = VIDEO_TYPES[extension];
  if (!contentType) throw new VideoValidationError("Only mp4, webm, and mov videos are allowed");
  if (!Number.isSafeInteger(input.size) || input.size <= 0) {
    throw new VideoValidationError("Video size must be a positive integer");
  }
  if (input.size > (input.maxBytes ?? maxVideoBytes())) {
    throw new VideoValidationError("Video exceeds the upload size limit");
  }
  const suppliedType = (input.contentType || "").split(";", 1)[0].trim().toLowerCase();
  if (suppliedType && suppliedType !== contentType && suppliedType !== "application/octet-stream") {
    throw new VideoValidationError("Video content type does not match its file extension");
  }
  return { extension, contentType, size: input.size };
}

async function directoryBytes(directory: string): Promise<number> {
  let entries;
  try {
    entries = await fs.readdir(directory, { withFileTypes: true });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return 0;
    throw error;
  }
  let total = 0;
  for (const entry of entries) {
    const fullPath = path.join(directory, entry.name);
    if (entry.isDirectory()) total += await directoryBytes(fullPath);
    else if (entry.isFile()) total += (await fs.stat(fullPath)).size;
  }
  return total;
}

export async function assertVideoQuota(
  directory: string,
  incomingBytes: number,
  quotaBytes = videoDiskQuotaBytes(),
): Promise<{ usedBytes: number; quotaBytes: number }> {
  if (!Number.isSafeInteger(incomingBytes) || incomingBytes <= 0) {
    throw new VideoValidationError("Incoming video size must be a positive integer");
  }
  const usedBytes = await directoryBytes(directory);
  if (usedBytes + incomingBytes > quotaBytes) {
    throw new VideoValidationError("Video disk quota would be exceeded");
  }
  return { usedBytes, quotaBytes };
}

export type VideoCleanupCandidate = {
  id: string;
  name: string;
  fullPath: string;
  size: number;
  mtimeMs: number;
};

function normalizeReferencedIds(referencedIds?: Iterable<string>): Set<string> {
  const out = new Set<string>();
  if (!referencedIds) return out;
  for (const id of referencedIds) {
    if (id) out.add(id.toLowerCase());
  }
  return out;
}

export async function findExpiredVideos(
  directory: string,
  options: { olderThanMs: number; now?: number; referencedIds?: Iterable<string> },
): Promise<{ candidates: VideoCleanupCandidate[]; skippedReferenced: VideoCleanupCandidate[] }> {
  if (!Number.isFinite(options.olderThanMs) || options.olderThanMs < 0) {
    throw new VideoValidationError("Cleanup age must be a non-negative number");
  }
  const now = options.now ?? Date.now();
  const referenced = normalizeReferencedIds(options.referencedIds);
  let entries;
  try {
    entries = await fs.readdir(directory, { withFileTypes: true });
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return { candidates: [], skippedReferenced: [] };
    }
    throw error;
  }
  const candidates: VideoCleanupCandidate[] = [];
  const skippedReferenced: VideoCleanupCandidate[] = [];
  for (const entry of entries) {
    const ext = path.extname(entry.name);
    const extKey = ext.slice(1).toLowerCase();
    if (!entry.isFile() || !(extKey in VIDEO_TYPES)) continue;
    const fullPath = path.join(directory, entry.name);
    const stat = await fs.stat(fullPath);
    if (now - stat.mtimeMs < options.olderThanMs) continue;
    const id = path.basename(entry.name, ext);
    const item: VideoCleanupCandidate = {
      id,
      name: entry.name,
      fullPath,
      size: stat.size,
      mtimeMs: stat.mtimeMs,
    };
    if (referenced.has(id.toLowerCase())) skippedReferenced.push(item);
    else candidates.push(item);
  }
  candidates.sort((a, b) => a.mtimeMs - b.mtimeMs || a.name.localeCompare(b.name));
  skippedReferenced.sort((a, b) => a.mtimeMs - b.mtimeMs || a.name.localeCompare(b.name));
  return { candidates, skippedReferenced };
}

export async function cleanupVideos(
  directory: string,
  options: { olderThanMs: number; now?: number; enabled?: boolean; referencedIds?: Iterable<string> },
): Promise<{ deleted: number; freedBytes: number }> {
  const enabled = options.enabled ?? process.env.VIDEO_CLEANUP_ENABLED === "1";
  if (!enabled) return { deleted: 0, freedBytes: 0 };
  const { candidates } = await findExpiredVideos(directory, options);
  let deleted = 0;
  let freedBytes = 0;
  for (const candidate of candidates) {
    await fs.unlink(candidate.fullPath);
    deleted += 1;
    freedBytes += candidate.size;
  }
  return { deleted, freedBytes };
}
