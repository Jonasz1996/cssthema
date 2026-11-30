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
