export const BOT_RESPAWN_EVENT = "outposthub:bot-respawn";

export function notifyBotRespawn(slug: string | null | undefined): boolean {
  if (typeof window !== "undefined" && typeof CustomEvent !== "undefined" && slug) {
    const event = new CustomEvent(BOT_RESPAWN_EVENT, { detail: { slug, line: "respawn" } });
    window.dispatchEvent(event);
    return true;
  }
  return false;
}

export function respawnVoiceFromEvent(event: Event): { slug: string; line: "respawn" } | null {
  if (event instanceof CustomEvent && event.detail && typeof event.detail.slug === "string" && event.detail.slug) {
    return { slug: event.detail.slug, line: "respawn" };
  }
  return null;
}

export function onBotRespawn(handler: (slug: string) => void): () => void {
  if (typeof window !== "undefined") {
    const listener = (event: Event) => {
      const data = respawnVoiceFromEvent(event);
      if (data) {
        handler(data.slug);
      }
    };
    window.addEventListener(BOT_RESPAWN_EVENT, listener);
    return () => {
      window.removeEventListener(BOT_RESPAWN_EVENT, listener);
    };
  }
  return () => {};
}
