import { PALETTE_PREFIX } from "../palette";

/** Een `var(--ct-…)` die nergens vandaan komt: niet in het palet, niet in het thema (R12-6). */
export interface UnknownToken {
  variable: string;
  count: number;
  line: number;
  column: number;
}

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * `var(--ct-…)`-verwijzingen naar een token dat het palet niet heeft en het thema zelf ook niet
 * declareert: meestal een tikfout, en dan valt de browser terug op de fallback of op niets.
 * Commentaar telt niet. `tokens`: de namen uit het palet zonder voorvoegsel (`bg`, `fg`, …).
 */
export function unknownTokens(css: string, tokens: readonly string[]): UnknownToken[] {
  const text = css.replace(/\/\*[\s\S]*?(?:\*\/|$)/g, (part) => part.replace(/[^\n]/g, " "));
  const known = new Set(tokens.map((name) => `${PALETTE_PREFIX}${name}`));
  const prefix = escape(PALETTE_PREFIX);
  for (const match of text.matchAll(new RegExp(`(${prefix}[\\w-]+)\\s*:`, "g"))) {
    known.add(match[1]!);
  }
  const starts = [0];
  for (let i = 0; i < text.length; i++) if (text[i] === "\n") starts.push(i + 1);
  const found = new Map<string, UnknownToken>();
  for (const match of text.matchAll(new RegExp(`var\\(\\s*(${prefix}[\\w-]+)`, "g"))) {
    const variable = match[1]!;
    if (known.has(variable)) continue;
    const existing = found.get(variable);
    if (existing) {
      existing.count++;
      continue;
    }
    const index = (match.index ?? 0) + match[0].indexOf(variable);
    let line = 0;
    while (line + 1 < starts.length && starts[line + 1]! <= index) line++;
    found.set(variable, { variable, count: 1, line: line + 1, column: index - starts[line]! + 1 });
  }
  return [...found.values()];
}
