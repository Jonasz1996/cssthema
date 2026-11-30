import type { Palette } from "@/api/types";

/** Bestandsformaat voor een geëxporteerd palet (R7-6). */
export const PALETTE_FORMAT = "cssthema-palette";
export const PALETTE_FORMAT_VERSION = 1;

export interface PaletteFile {
  format: typeof PALETTE_FORMAT;
  version: number;
  name: string;
  slug: string;
  tokens: Record<string, string>;
}

export function paletteToFile(palette: Pick<Palette, "name" | "slug" | "tokens">): string {
  const file: PaletteFile = {
    format: PALETTE_FORMAT,
    version: PALETTE_FORMAT_VERSION,
    name: palette.name,
    slug: palette.slug,
    tokens: { ...palette.tokens },
  };
  return JSON.stringify(file, null, 2) + "\n";
}

export type PaletteFileError = "json" | "format" | "tokens";

export type ParsedPalette =
  | { ok: true; name: string; tokens: Record<string, string> }
  | { ok: false; error: PaletteFileError };

/**
 * Leest een geëxporteerd palet. Aanvaardt ook een los object `{ "bg": "#000", … }` of
 * `{ name, tokens }` zonder `format`, zodat een met de hand geschreven bestand ook werkt.
 */
export function parsePaletteFile(text: string, fallbackName: string): ParsedPalette {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return { ok: false, error: "json" };
  }
  if (!data || typeof data !== "object" || Array.isArray(data))
    return { ok: false, error: "format" };
  const record = data as Record<string, unknown>;
  if ("format" in record && record.format !== PALETTE_FORMAT) return { ok: false, error: "format" };
  const rawTokens = "tokens" in record ? record.tokens : record;
  if (!rawTokens || typeof rawTokens !== "object" || Array.isArray(rawTokens)) {
    return { ok: false, error: "tokens" };
  }
  const tokens: Record<string, string> = {};
  for (const [key, value] of Object.entries(rawTokens)) {
    if (typeof value !== "string") return { ok: false, error: "tokens" };
    tokens[key] = value;
  }
  if (Object.keys(tokens).length === 0) return { ok: false, error: "tokens" };
  const name =
    typeof record.name === "string" && record.name.trim() ? record.name.trim() : fallbackName;
  return { ok: true, name, tokens };
}
