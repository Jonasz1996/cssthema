/**
 * Stijlregels in de CSS van de editor terugvinden (live editor): welke regel staat onder de
 * cursor (die licht op in de preview), en staat er al een regel voor een selector die in de
 * preview aangeklikt werd.
 */

import { testableSelector } from "./selector-match";

export interface StyleRule {
  /** De selectorlijst zoals ze in de tekst staat, zonder commentaar en overtollige witruimte. */
  selector: string;
  /** Offsets in de tekst: begin van de prelude, de `{` en het einde (na `}`, of tekstlengte). */
  start: number;
  open: number;
  end: number;
}

const GROUPING = /^@(media|supports|layer|container|document|scope|-moz-document)\b/i;

function clean(prelude: string): string {
  return prelude
    .replace(/\/\*[\s\S]*?\*\//g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Alle stijlregels (ook binnen `@media` e.d.), commentaar en strings overgeslagen. */
export function styleRules(css: string): StyleRule[] {
  const rules: StyleRule[] = [];
  // Per open accolade: de index in `rules` (stijlregel), "group" (bevat regels) of "other".
  const stack: (number | "group" | "other")[] = [];
  let preludeStart = 0;
  const inRules = () => {
    const top = stack[stack.length - 1];
    return top === undefined || top === "group";
  };
  let i = 0;
  while (i < css.length) {
    const ch = css[i]!;
    if (ch === "/" && css[i + 1] === "*") {
      const close = css.indexOf("*/", i + 2);
      i = close < 0 ? css.length : close + 2;
      continue;
    }
    if (ch === '"' || ch === "'") {
      i += 1;
      while (i < css.length && css[i] !== ch) i += css[i] === "\\" ? 2 : 1;
      i += 1;
      continue;
    }
    if (ch === "{") {
      if (inRules()) {
        const prelude = clean(css.slice(preludeStart, i));
        if (prelude.startsWith("@")) {
          stack.push(GROUPING.test(prelude) ? "group" : "other");
        } else {
          // Begin van de selector zelf: commentaar ervoor telt niet mee.
          const lead = css
            .slice(preludeStart, i)
            .replace(/\/\*[\s\S]*?\*\//g, (m) => " ".repeat(m.length))
            .search(/\S/);
          rules.push({
            selector: prelude,
            start: preludeStart + Math.max(0, lead),
            open: i,
            end: css.length,
          });
          stack.push(rules.length - 1);
        }
      } else {
        stack.push("other");
      }
      i += 1;
      preludeStart = i;
      continue;
    }
    if (ch === "}") {
      const top = stack.pop();
      if (typeof top === "number") rules[top]!.end = i + 1;
      i += 1;
      preludeStart = i;
      continue;
    }
    if (ch === ";" && inRules()) preludeStart = i + 1;
    i += 1;
  }
  return rules;
}

/** Offset van regel/kolom (1-based, UTF-16 zoals Monaco). */
export function offsetOf(css: string, line: number, column: number): number {
  let offset = 0;
  for (let current = 1; current < line; current++) {
    const next = css.indexOf("\n", offset);
    if (next < 0) return css.length;
    offset = next + 1;
  }
  return Math.min(css.length, offset + column - 1);
}

/** 1-based regel van een offset. */
export function lineOf(css: string, offset: number): number {
  let line = 1;
  for (let k = 0; k < offset && k < css.length; k++) if (css[k] === "\n") line += 1;
  return line;
}

/** De binnenste stijlregel waar de cursor in staat (in de selector of in het blok), of `null`. */
export function ruleAtCursor(css: string, line: number, column: number): StyleRule | null {
  const offset = offsetOf(css, line, column);
  let found: StyleRule | null = null;
  for (const rule of styleRules(css)) {
    if (rule.start <= offset && offset < rule.end) {
      if (!found || rule.start >= found.start) found = rule;
    }
  }
  return found;
}

/** De eerste regel met precies deze selectorlijst (witruimte genegeerd). */
export function findRule(css: string, selector: string): StyleRule | null {
  const wanted = clean(selector);
  return styleRules(css).find((rule) => rule.selector === wanted) ?? null;
}

export interface PickedElement {
  selector: string;
  /** Pad van boven naar het element, bv. `body > div.app > button.x-btn`. */
  path: string[];
  /** Een paar berekende waarden van het element (kleur, achtergrond, rand, lettertype). */
  styles: Record<string, string>;
}

/** De nieuwe regel voor een aangeklikt element, met de huidige waarden als commentaar. */
export function ruleForPick(pick: PickedElement): string {
  const now = Object.entries(pick.styles)
    .filter(([, value]) => value)
    .map(([name, value]) => `  /* nu: ${name}: ${value.replace(/\*\//g, "* /")} */`);
  return `${pick.selector} {\n${now.join("\n")}${now.length ? "\n" : ""}  \n}\n`;
}

/** De selectorlijst zoals de preview hem kan zoeken (zonder `:hover`, `::before`, …). */
export function previewSelector(selector: string): string | null {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (let k = 0; k <= selector.length; k++) {
    const c = selector[k];
    if (c === "(" || c === "[") depth += 1;
    else if (c === ")" || c === "]") depth = Math.max(0, depth - 1);
    else if ((c === "," && depth === 0) || c === undefined) {
      const testable = testableSelector(selector.slice(start, k).trim());
      if (testable) parts.push(testable);
      start = k + 1;
    }
  }
  return parts.length ? parts.join(", ") : null;
}
