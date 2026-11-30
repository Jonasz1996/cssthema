/** Een kleur uit de CSS met waar ze voor het eerst staat (regel en kolom, vanaf 1). */
export interface ThemeColor {
  /** Zoals in de CSS, in kleine letters en zonder dubbele spaties (sleutel voor "dezelfde kleur"). */
  value: string;
  count: number;
  line: number;
  column: number;
}

// #rgb, #rgba, #rrggbb, #rrggbbaa en rgb()/rgba()/hsl()/hsla() zonder geneste haakjes.
const COLOR_RE = /#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})\b|\b(?:rgba?|hsla?)\([^()]*\)/gi;

/** Vervangt commentaar door spaties, zodat posities kloppen maar kleuren in commentaar niet tellen. */
function blankComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, (comment) => comment.replace(/[^\n]/g, " "));
}

/**
 * Alle kleuren in de CSS (R11-4), meest gebruikt eerst (bij gelijkstand in volgorde van eerste
 * gebruik). `var(--…)` telt niet: dat is een verwijzing, geen kleur.
 */
function normalize(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/\s+/g, " ")
    .replace(/\s*([(),/])\s*/g, "$1");
}

/**
 * Vervangt elk gebruik van een kleur (zelfde schrijfwijze als in `themeColors`, dus ook met
 * andere hoofdletters of spaties) door `to` (R12-2). Commentaar blijft zoals het was.
 */
export function replaceColor(
  css: string,
  from: string,
  to: string,
): { css: string; count: number } {
  const text = blankComments(css);
  const key = normalize(from);
  let out = "";
  let last = 0;
  let count = 0;
  for (const match of text.matchAll(COLOR_RE)) {
    if (normalize(match[0]) !== key) continue;
    const index = match.index ?? 0;
    out += css.slice(last, index) + to;
    last = index + match[0].length;
    count++;
  }
  return { css: out + css.slice(last), count };
}

export function themeColors(css: string): ThemeColor[] {
  const found = new Map<string, ThemeColor>();
  const text = blankComments(css);
  // Begin van elke regel, om een positie om te zetten naar regel en kolom.
  const starts = [0];
  for (let i = 0; i < text.length; i++) if (text[i] === "\n") starts.push(i + 1);
  let order = 0;
  const firstSeen = new Map<string, number>();
  for (const match of text.matchAll(COLOR_RE)) {
    const value = normalize(match[0]);
    const existing = found.get(value);
    if (existing) {
      existing.count += 1;
      continue;
    }
    const index = match.index ?? 0;
    let line = 0;
    while (line + 1 < starts.length && starts[line + 1]! <= index) line++;
    found.set(value, { value, count: 1, line: line + 1, column: index - starts[line]! + 1 });
    firstSeen.set(value, order++);
  }
  return [...found.values()].sort(
    (a, b) => b.count - a.count || firstSeen.get(a.value)! - firstSeen.get(b.value)!,
  );
}
