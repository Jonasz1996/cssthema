/**
 * Contrast binnen één regel (R17-4): staan `color` en `background(-color)` met een vaste kleur
 * in dezelfde stijlregel, en is het contrast lager dan WCAG AA (4,5:1), dan komt er een
 * waarschuwing bij de lint. Tokens (`var(--…)`) en kleuren die we niet kunnen lezen tellen niet.
 */

import type { LintIssue, LintResult } from "@/api/types";
import { AA_TEXT, contrastRatio, parseColor } from "@/features/palettes/lib/contrast";

import { lineOf, styleRules } from "./rule-at-cursor";

export const CONTRAST_RULE = "contrast-te-laag";

export interface LowContrast {
  selector: string;
  ratio: number;
  line: number;
  column: number;
}

const NAMED: Readonly<Record<string, string>> = { white: "#fff", black: "#000" };
const COLOR_TOKEN = /#[0-9a-f]{3,8}\b|rgba?\([^)]*\)|\b(?:white|black)\b/gi;

function readColor(value: string): ReturnType<typeof parseColor> {
  const v = value
    .replace(/!important/i, "")
    .trim()
    .toLowerCase();
  if (/var\(|transparent|currentcolor|inherit|initial|unset|gradient\(/.test(v)) return null;
  const direct = parseColor(NAMED[v] ?? v);
  if (direct) return direct;
  // `background: #222 url(x) no-repeat`: precies één kleur in de shorthand.
  const tokens = v.match(COLOR_TOKEN) ?? [];
  if (tokens.length !== 1) return null;
  const token = tokens[0]!;
  return parseColor(NAMED[token] ?? token);
}

/** Alfa < 1 (rgba/8-cijferige hex) laat de achtergrond doorschijnen: niet te beoordelen. */
function translucent(value: string): boolean {
  const v = value.toLowerCase();
  if (/#[0-9a-f]{8}\b/.test(v) && !/#[0-9a-f]{6}ff\b/.test(v)) return true;
  const alpha = /rgba?\([^)]*[,/]\s*([\d.]+%?)\s*\)/.exec(v);
  if (!alpha) return false;
  const a = alpha[1]!.endsWith("%") ? Number(alpha[1]!.slice(0, -1)) / 100 : Number(alpha[1]);
  return a < 1;
}

/** De regels met een vaste tekst- en achtergrondkleur waarvan het contrast onder AA ligt. */
export function lowContrastRules(css: string): LowContrast[] {
  const found: LowContrast[] = [];
  for (const rule of styleRules(css)) {
    const bodyStart = rule.open + 1;
    const body = css.slice(bodyStart, Math.max(bodyStart, rule.end - 1));
    if (body.includes("{")) continue; // geneste regels: niet raden
    // Commentaar blanco maken met behoud van offsets.
    const plain = body.replace(/\/\*[\s\S]*?\*\//g, (m) => " ".repeat(m.length));
    let fg: { value: string; offset: number } | null = null;
    let bg: string | null = null;
    let offset = 0;
    for (const part of plain.split(";")) {
      const colon = part.indexOf(":");
      if (colon > 0) {
        const name = part.slice(0, colon).trim().toLowerCase();
        const value = part.slice(colon + 1);
        if (name === "color") {
          fg = { value, offset: bodyStart + offset + part.search(/\S/) };
        } else if (name === "background-color" || name === "background") {
          bg = value;
        }
      }
      offset += part.length + 1;
    }
    if (!fg || bg === null || translucent(fg.value) || translucent(bg)) continue;
    const a = readColor(fg.value);
    const b = readColor(bg);
    if (!a || !b) continue;
    const ratio = contrastRatio(a, b);
    if (ratio >= AA_TEXT) continue;
    const line = lineOf(css, fg.offset);
    const lineStart = css.lastIndexOf("\n", fg.offset - 1) + 1;
    found.push({
      selector: rule.selector,
      ratio: Math.round(ratio * 10) / 10,
      line,
      column: fg.offset - lineStart + 1,
    });
  }
  return found;
}

/** Voegt de contrastmeldingen toe aan de lint van de server (waarschuwingen, onderaan). */
export function withContrastWarnings(
  lint: LintResult | undefined,
  low: LowContrast[],
  message: (item: LowContrast) => string,
): LintResult | undefined {
  if (!lint || low.length === 0) return lint;
  const issues: LintIssue[] = low.map((item) => ({
    line: item.line,
    column: item.column,
    rule: CONTRAST_RULE,
    severity: "warning",
    message: message(item),
  }));
  return { ...lint, warnings: [...lint.warnings, ...issues] };
}
