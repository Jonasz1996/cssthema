import { PALETTE_PREFIX } from "../palette";

/** Een `var(--ct-…)` die nergens vandaan komt: niet in het palet, niet in het thema (R12-6). */
export interface UnknownToken {
  variable: string;
  count: number;
  line: number;
  column: number;
  /** De fallback van het eerste gebruik (`var(--ct-x, #000)` → `#000`), als die er is (R13-5). */
  fallback: string | null;
}

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** De fallback na `var(--naam` vanaf `from` (`, #000)` → `#000`), met geneste haakjes. */
function fallbackAt(text: string, from: number): string | null {
  let i = from;
  while (i < text.length && /\s/.test(text[i]!)) i++;
  if (text[i] !== ",") return null;
  let depth = 0;
  for (let j = i + 1; j < text.length; j++) {
    const char = text[j]!;
    if (char === "(") depth++;
    else if (char === ")") {
      if (depth === 0) return text.slice(i + 1, j).trim() || null;
      depth--;
    } else if (char === ";" || char === "{" || char === "}") return null;
  }
  return null;
}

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
  const usage = new RegExp(`var\\(\\s*(${prefix}[\\w-]+)`, "g");
  for (const match of text.matchAll(usage)) {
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
    const fallback = fallbackAt(text, (match.index ?? 0) + match[0].length);
    found.set(variable, {
      variable,
      count: 1,
      line: line + 1,
      column: index - starts[line]! + 1,
      fallback,
    });
  }
  return [...found.values()];
}
