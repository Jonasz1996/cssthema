/**
 * Contrastcontrole van een palet (R6-3, WCAG 2.1): voor elk paar tekst/achtergrond de
 * contrastverhouding; AA vraagt minstens 4,5:1 voor gewone tekst.
 */

export const AA_TEXT = 4.5;

/** Paren die in elk thema als tekst op een achtergrond voorkomen. */
export const CONTRAST_PAIRS: readonly (readonly [fg: string, bg: string])[] = [
  ["fg", "bg"],
  ["fg", "surface"],
  ["muted", "bg"],
  ["muted", "surface"],
  ["accent-fg", "accent"],
  ["accent", "bg"],
  ["danger", "bg"],
];

type Rgb = readonly [number, number, number];

/** `#abc`, `#aabbcc`, `#aabbccdd` (alfa genegeerd) of `rgb(1, 2, 3)`; anders `null`. */
export function parseColor(value: string): Rgb | null {
  const v = value.trim().toLowerCase();
  const short = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/.exec(v);
  if (short) return [1, 2, 3].map((i) => parseInt(short[i]!.repeat(2), 16)) as unknown as Rgb;
  const long = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})(?:[0-9a-f]{2})?$/.exec(v);
  if (long) return [1, 2, 3].map((i) => parseInt(long[i]!, 16)) as unknown as Rgb;
  const rgb = /^rgba?\(\s*(\d{1,3})[\s,]+(\d{1,3})[\s,]+(\d{1,3})\s*(?:[,/].*)?\)$/.exec(v);
  if (rgb) {
    const parts = [1, 2, 3].map((i) => Number(rgb[i]));
    return parts.every((part) => part <= 255) ? (parts as unknown as Rgb) : null;
  }
  return null;
}

function luminance([r, g, b]: Rgb): number {
  const channel = (c: number) => {
    const s = c / 255;
    return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

/** Contrastverhouding (1 tot 21) tussen twee kleuren. */
export function contrastRatio(a: Rgb, b: Rgb): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (light + 0.05) / (dark + 0.05);
}

export interface ContrastCheck {
  fg: string;
  bg: string;
  ratio: number;
  ok: boolean;
}

/** Voor de gedeelde themaset ook de statuskleuren en info op de achtergrond. */
export const CT_CONTRAST_PAIRS: readonly (readonly [fg: string, bg: string])[] = [
  ...CONTRAST_PAIRS,
  ["success", "bg"],
  ["warning", "bg"],
  ["info", "bg"],
];

/** De controles voor de paren waarvan beide tokens een leesbare kleur zijn. */
export function contrastChecks(
  tokens: Readonly<Record<string, string>>,
  pairs: readonly (readonly [fg: string, bg: string])[] = CONTRAST_PAIRS,
): ContrastCheck[] {
  const checks: ContrastCheck[] = [];
  for (const [fg, bg] of pairs) {
    const a = tokens[fg] !== undefined ? parseColor(tokens[fg]) : null;
    const b = tokens[bg] !== undefined ? parseColor(tokens[bg]) : null;
    if (!a || !b) continue;
    const ratio = contrastRatio(a, b);
    checks.push({ fg, bg, ratio, ok: ratio >= AA_TEXT });
  }
  return checks;
}
