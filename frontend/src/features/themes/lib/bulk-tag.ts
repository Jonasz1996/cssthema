import { parseTags } from "@/features/editor/lib/theme-settings";

/**
 * Tags toevoegen aan een thema (R17-5): de nieuwe achteraan, zonder dubbels; `null` als het
 * thema ze al allemaal heeft (dan hoeft er niets naar de server).
 */
export function withAddedTags(current: readonly string[], text: string): string[] | null {
  const extra = parseTags(text).filter((tag) => !current.includes(tag));
  return extra.length > 0 ? [...current, ...extra] : null;
}
