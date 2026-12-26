// Web Speech fallback for crew lines when no pre-rendered audio clip is available.
const PITCH: Record<string, number> = { vance: 0.8, mira: 1.15, jax: 0.9, kael: 1.0, nova: 1.2, orin: 1.05, rhee: 1.3, echo: 0.95, sol: 0.85 };
const RATE: Record<string, number> = { vance: 0.95, mira: 1.05, jax: 0.9, echo: 0.92, rhee: 1.05 };

export function speechAvailable(): boolean {
  return typeof window !== "undefined" && "speechSynthesis" in window;
}

export function speakText(text: string, slug = "", onEnd?: () => void): boolean {
  if (!text || !speechAvailable()) { onEnd?.(); return false; }
  try {
    const u = new SpeechSynthesisUtterance(text.replace(/\s+—\s+/g, ". "));
    u.lang = "en-US";
    u.pitch = PITCH[slug] ?? 1;
    u.rate = RATE[slug] ?? 1;
    u.volume = 0.9;
    if (onEnd) { u.onend = () => onEnd(); u.onerror = () => onEnd(); }
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(u);
    return true;
  } catch {
    onEnd?.();
    return false;
  }
}

/** HEAD check cached per URL: true when a pre-rendered clip exists. */
const clipCache = new Map<string, Promise<boolean>>();
export function clipExists(url: string): Promise<boolean> {
  let p = clipCache.get(url);
  if (!p) {
    p = fetch(url, { method: "HEAD", cache: "force-cache" }).then((r) => r.ok && !(r.headers.get("content-type") || "").includes("text/html")).catch(() => false);
    clipCache.set(url, p);
  }
  return p;
}
