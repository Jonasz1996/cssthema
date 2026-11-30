import type { Theme, ThemeUpdate } from "@/api/types";

/** Het formulier "Instellingen" in de editor (review FE-4): naam, slug, beschrijving, palet, tags. */
export interface ThemeSettingsForm {
  name: string;
  slug: string;
  description: string;
  /** Leeg = geen palet. */
  paletteId: string;
  /** Tags, gescheiden door komma's (R8-6); `#` ervoor mag. Ontbreekt = tags niet wijzigen. */
  tags?: string;
}

/** Zelfde regels als de server: kleine letters, spaties samengevoegd, geen dubbels, max. 40 tekens. */
export function parseTags(text: string): string[] {
  const tags: string[] = [];
  for (const part of text.split(",")) {
    const tag = part.trim().replace(/^#+/, "").split(/\s+/).join(" ").toLowerCase().slice(0, 40);
    if (tag && !tags.includes(tag)) tags.push(tag);
  }
  return tags;
}

/**
 * Tags van andere thema's die nog niet in het veld staan (R9-6), meest gebruikt eerst, en die
 * passen bij wat je na de laatste komma aan het typen bent.
 */
export function suggestTags(
  themes: readonly { tags: readonly string[] }[],
  text: string,
  max = 8,
): string[] {
  const counts = new Map<string, number>();
  for (const theme of themes) {
    for (const tag of theme.tags) counts.set(tag, (counts.get(tag) ?? 0) + 1);
  }
  const parts = text.split(",");
  const chosen = new Set(parseTags(parts.slice(0, -1).join(",")));
  let typing = parseTags(parts.at(-1) ?? "")[0] ?? "";
  // Een volledig getypte, bestaande tag telt als gekozen.
  if (counts.has(typing)) {
    chosen.add(typing);
    typing = "";
  }
  return [...counts]
    .filter(([tag]) => !chosen.has(tag) && tag.startsWith(typing))
    .sort(([a, x], [b, y]) => y - x || a.localeCompare(b))
    .slice(0, max)
    .map(([tag]) => tag);
}

/** Zet `tag` in het veld: vervangt het woord dat je na de laatste komma aan het typen bent. */
export function addTag(text: string, tag: string): string {
  const parts = text.split(",");
  const kept = parseTags(parts.slice(0, -1).join(","));
  const last = parseTags(parts.at(-1) ?? "")[0];
  const before = last && !tag.startsWith(last) ? [...kept, last] : kept;
  return [...before.filter((t) => t !== tag), tag].join(", ") + ", ";
}

export function themeSettingsForm(
  theme: Pick<Theme, "name" | "slug" | "description" | "palette_id"> & { tags?: string[] },
): ThemeSettingsForm {
  return {
    name: theme.name,
    slug: theme.slug,
    description: theme.description ?? "",
    paletteId: theme.palette_id ?? "",
    tags: (theme.tags ?? []).join(", "),
  };
}

/**
 * Formulier → `PATCH /themes/{id}`-body met alleen wat echt veranderde: `useUpdateTheme`
 * ververst hosts en paletten zodra `slug` of `palette_id` in de body staat, ook als de waarde
 * gelijk bleef. Een lege naam of slug laat het veld zoals het is (de dialoog meldt dat vooraf);
 * een lege beschrijving maakt hem leeg (`null`).
 */
export function themeSettingsPatch(
  theme: Pick<Theme, "name" | "slug" | "description" | "palette_id"> & { tags?: string[] },
  form: ThemeSettingsForm,
): ThemeUpdate {
  const patch: ThemeUpdate = {};
  const name = form.name.trim();
  if (name && name !== theme.name) patch.name = name;
  const slug = form.slug.trim();
  if (slug && slug !== theme.slug) patch.slug = slug;
  const description = form.description.trim() || null;
  if (description !== (theme.description?.trim() || null)) patch.description = description;
  const paletteId = form.paletteId || null;
  if (paletteId !== theme.palette_id) patch.palette_id = paletteId;
  if (form.tags !== undefined) {
    const tags = parseTags(form.tags);
    if (tags.join("\n") !== (theme.tags ?? []).join("\n")) patch.tags = tags;
  }
  return patch;
}
