/**
 * Aantal `!important`-declaraties in een stylesheet, zonder die in commentaar (R7-5). Veel
 * `!important` maakt een thema moeilijk te overschrijven (huisstijl, per-app-thema's).
 */
let lastCss: string | null = null;
let lastCount = 0;

export function countImportant(css: string): number {
  // Eén vorige uitkomst onthouden: de statusbalk vraagt dezelfde tekst meerdere keren per render.
  if (css === lastCss) return lastCount;
  const withoutComments = css.replace(/\/\*[\s\S]*?(?:\*\/|$)/g, "");
  lastCss = css;
  lastCount = withoutComments.match(/!\s*important\b/gi)?.length ?? 0;
  return lastCount;
}

/** Vanaf zoveel `!important` kleurt de teller als waarschuwing. */
export const IMPORTANT_WARN_FROM = 50;

export interface ImportantPosition {
  /** 1-gebaseerd, zoals Monaco. */
  line: number;
  /** 1-gebaseerd, in UTF-16-eenheden zoals Monaco; wijst naar het `!`. */
  column: number;
}

/** Waar elke `!important` staat, zonder die in commentaar (R14-7). */
export function importantPositions(css: string): ImportantPosition[] {
  // Commentaar vervangen door spaties (regeleinden blijven), zodat posities blijven kloppen.
  const masked = css.replace(/\/\*[\s\S]*?(?:\*\/|$)/g, (comment) =>
    comment.replace(/[^\n]/g, " "),
  );
  const positions: ImportantPosition[] = [];
  const pattern = /!\s*important\b/gi;
  let line = 1;
  let lineStart = 0;
  let scanned = 0;
  for (let match = pattern.exec(masked); match; match = pattern.exec(masked)) {
    for (let index = scanned; index < match.index; index++) {
      if (masked.charCodeAt(index) === 10) {
        line++;
        lineStart = index + 1;
      }
    }
    scanned = match.index;
    positions.push({ line, column: match.index - lineStart + 1 });
  }
  return positions;
}

/** De eerste `!important` na de cursor; na de laatste weer de eerste (rondgaan). */
export function nextImportant(
  positions: readonly ImportantPosition[],
  cursor: ImportantPosition | null,
): ImportantPosition | null {
  if (positions.length === 0) return null;
  if (!cursor) return positions[0]!;
  return (
    positions.find(
      (place) =>
        place.line > cursor.line || (place.line === cursor.line && place.column > cursor.column),
    ) ?? positions[0]!
  );
}
