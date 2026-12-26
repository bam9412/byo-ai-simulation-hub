// Workstation monitor screen persistence & client-side image compression for 3D Hub.
export const WORKSTATION_SCREEN_KEY = "canyonHub.workstationScreen.v1";
export const DEFAULT_WORKSTATION_SCREEN_URL = "/images/workstation-default.jpg";
export const FALLBACK_WORKSTATION_SCREEN_URL = "/images/workstation-default.png";

export function loadWorkstationScreenUrl(): string {
  if (typeof window === "undefined") return DEFAULT_WORKSTATION_SCREEN_URL;
  try {
    const saved = window.localStorage.getItem(WORKSTATION_SCREEN_KEY);
    if (saved && saved.trim()) return saved.trim();
  } catch {
    // ignore storage errors
  }
  return DEFAULT_WORKSTATION_SCREEN_URL;
}

export function saveWorkstationScreenUrl(url: string | null): string {
  const trimmed = url?.trim() ?? "";
  if (typeof window !== "undefined") {
    try {
      if (!trimmed || trimmed === DEFAULT_WORKSTATION_SCREEN_URL) {
        window.localStorage.removeItem(WORKSTATION_SCREEN_KEY);
      } else {
        window.localStorage.setItem(WORKSTATION_SCREEN_KEY, trimmed);
      }
    } catch {
      // ignore quota/storage errors
    }
  }
  return trimmed || DEFAULT_WORKSTATION_SCREEN_URL;
}

/**
 * Resize and cover-fit an uploaded image file to a 16:10 JPEG data URL (max 1024x640)
 * so it fits the workstation monitor cleanly without stretching and stays small in localStorage.
 */
export async function compressWorkstationImage(file: File, maxWidth = 1024, quality = 0.85): Promise<string> {
  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error("Could not decode image file"));
      el.src = objectUrl;
    });
    const targetAspect = 16 / 10;
    const outW = Math.min(maxWidth, Math.max(320, img.naturalWidth || maxWidth));
    const outH = Math.round(outW / targetAspect);
    const canvas = document.createElement("canvas");
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas 2D unavailable");

    // Cover-crop source image to 16:10 without stretching
    const srcW = img.naturalWidth || outW;
    const srcH = img.naturalHeight || outH;
    const srcAspect = srcW / srcH;
    let sx = 0, sy = 0, sw = srcW, sh = srcH;
    if (srcAspect > targetAspect) {
      sw = srcH * targetAspect;
      sx = (srcW - sw) / 2;
    } else if (srcAspect < targetAspect) {
      sh = srcW / targetAspect;
      sy = (srcH - sh) / 2;
    }
    ctx.fillStyle = "#0b1116";
    ctx.fillRect(0, 0, outW, outH);
    ctx.drawImage(img, sx, sy, sw, sh, 0, 0, outW, outH);
    return canvas.toDataURL("image/jpeg", quality);
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}
