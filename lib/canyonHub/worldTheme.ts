export type WorldThemeId = "canyon" | "orbital";

export const WORLD_THEME_KEY = "outposthub.hub3d.worldTheme";
export const DEFAULT_WORLD_THEME: WorldThemeId = "canyon";

export const WORLD_THEME_LABELS: Record<WorldThemeId, string> = {
  canyon: "Outpost Hub Canyon",
  orbital: "Orbital Station",
};

export const WORLD_THEME_SHORT_LABELS: Record<WorldThemeId, string> = {
  canyon: "Canyon",
  orbital: "Orbital",
};

export const WORLD_THEME_BACKGROUNDS: Record<WorldThemeId, string> = {
  canyon: "#c9a77f",
  orbital: "#0e1d33",
};

type StorageLike = Pick<Storage, "getItem" | "setItem">;

function parseThemeValue(value: string | null | undefined): WorldThemeId | null {
  if (!value) return null;
  const normalized = value.trim().toLowerCase();
  if (normalized === "canyon" || normalized === "orbital") return normalized;
  return null;
}

export function loadWorldTheme(
  storage?: Pick<StorageLike, "getItem"> | null,
  search?: string,
): WorldThemeId {
  if (search) {
    try {
      const params = new URLSearchParams(search.startsWith("?") ? search : `?${search}`);
      const fromUrl = parseThemeValue(params.get("theme"));
      if (fromUrl) return fromUrl;
    } catch {
      // Ignore malformed query strings and fall through to storage/default.
    }
  }
  try {
    const fromStorage = parseThemeValue(storage?.getItem(WORLD_THEME_KEY));
    if (fromStorage) return fromStorage;
  } catch {
    // Ignore storage access errors (e.g. private browsing / SSR).
  }
  return DEFAULT_WORLD_THEME;
}

export function saveWorldTheme(
  theme: WorldThemeId,
  storage?: Pick<StorageLike, "setItem"> | null,
): void {
  try {
    storage?.setItem(WORLD_THEME_KEY, theme);
  } catch {
    // Ignore storage quota or security errors.
  }
}

export function toggleWorldTheme(theme: WorldThemeId): WorldThemeId {
  return theme === "canyon" ? "orbital" : "canyon";
}
