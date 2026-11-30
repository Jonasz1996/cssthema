import type { Palette } from "@/api/types";

/** Paletten waarvan naam of slug de zoekterm bevat (R9-5), hoofdletters en accenten maken niet uit. */
export function filterPalettes(palettes: readonly Palette[], query: string): Palette[] {
  const q = fold(query.trim());
  if (!q) return [...palettes];
  return palettes.filter((palette) => fold(palette.name).includes(q) || palette.slug.includes(q));
}

function fold(text: string): string {
  return text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}
