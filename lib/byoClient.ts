// Browser-side BYO-AI settings. Stored only in this browser's localStorage. Disabled by default.
export type ByoClientConfig = { enabled: boolean; provider: "ollama" | "openai" | "gemini" | "groq" | "anthropic"; baseUrl: string; model: string; apiKey: string };
export const BYO_KEY = "outposthub:byo-ai";
export const BYO_EVENT = "outposthub-byo-ai";

export const DEFAULT_BYO: ByoClientConfig = { enabled: false, provider: "ollama", baseUrl: "", model: "", apiKey: "" };

export function readByoConfig(): ByoClientConfig {
  try {
    const raw = localStorage.getItem(BYO_KEY);
    if (!raw) return { ...DEFAULT_BYO };
    const o = JSON.parse(raw) as Partial<ByoClientConfig>;
    return { ...DEFAULT_BYO, ...o, enabled: o.enabled === true };
  } catch {
    return { ...DEFAULT_BYO };
  }
}

export function saveByoConfig(cfg: ByoClientConfig): void {
  try {
    localStorage.setItem(BYO_KEY, JSON.stringify(cfg));
    window.dispatchEvent(new CustomEvent(BYO_EVENT));
  } catch {}
}
