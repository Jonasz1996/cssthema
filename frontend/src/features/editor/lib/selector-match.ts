import type { LintIssue, LintResult } from "@/api/types";

/**
 * "Selector matcht niets" (fase 2.11): welke selectors uit de CSS geen enkel element vinden in
 * de snapshot waartegen de preview draait. Gebeurt in de browser, op het document dat de
 * preview al heeft (geen extra request), en loopt live mee met de lint.
 *
 * Wat niet geteld wordt (geen vals alarm):
 * - toestanden die in een snapshot niet bestaan: `:hover`, `:focus`, `:active`, `:visited`, …
 *   en pseudo-elementen (`::before`, `::placeholder`, …) worden weggelaten vóór het zoeken;
 * - selectors die de browser niet kent (`:-moz-…`) of met `&` (nesting);
 * - de inhoud van `@keyframes`, `@font-face`, `@page`, `@property`, `@counter-style`;
 * - `:root`, `html`, `body` en `*` (die zijn er altijd).
 * Declaratieve shadow roots (`<template shadowrootmode>`) worden ook doorzocht.
 */

export const SELECTOR_RULE = "selector-matcht-niets";
/** Meer meldingen helpen niet (een algemeen thema voor alle apps zou er duizenden geven). */
export const MAX_SELECTOR_WARNINGS = 100;
const MAX_SELECTORS = 5000;

export interface CssSelector {
  selector: string;
  /** 1-based regel en kolom (kolom in codepunten, zoals de lint van de server). */
  line: number;
  column: number;
}

/** At-rules waarvan de inhoud weer gewone regels is. */
const GROUPING = /^@(media|supports|layer|container|document|scope|-moz-document)\b/i;

/** Alle selectors van stijlregels, met hun positie (commentaar en strings overgeslagen). */
export function cssSelectors(css: string): CssSelector[] {
  const out: CssSelector[] = [];
  // Per open accolade: bevat dit blok regels (true) of declaraties/iets anders (false)?
  const stack: boolean[] = [];
  let preludeStart = 0;
  let i = 0;
  const lineStarts = [0];
  for (let k = 0; k < css.length; k++) if (css[k] === "\n") lineStarts.push(k + 1);
  const position = (index: number) => {
    let lo = 0;
    let hi = lineStarts.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (lineStarts[mid]! <= index) lo = mid;
      else hi = mid - 1;
    }
    const column = Array.from(css.slice(lineStarts[lo]!, index)).length + 1;
    return { line: lo + 1, column };
  };
  const inRules = () => stack.length === 0 || stack[stack.length - 1] === true;

  while (i < css.length && out.length < MAX_SELECTORS) {
    const ch = css[i]!;
    if (ch === "/" && css[i + 1] === "*") {
      const end = css.indexOf("*/", i + 2);
      i = end < 0 ? css.length : end + 2;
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
        const prelude = css.slice(preludeStart, i);
        const trimmed = prelude.trim();
        if (trimmed.startsWith("@")) {
          stack.push(GROUPING.test(trimmed));
        } else {
          stack.push(false);
          collect(prelude, preludeStart, out, position);
        }
      } else {
        stack.push(false);
      }
      i += 1;
      preludeStart = i;
      continue;
    }
    if (ch === "}") {
      stack.pop();
      i += 1;
      preludeStart = i;
      continue;
    }
    if (ch === ";" && inRules()) {
      // `@import …;`, `@charset …;`
      preludeStart = i + 1;
    }
    i += 1;
  }
  return out;
}

/** Splitst een prelude op komma's buiten haakjes en voegt elke selector met positie toe. */
function collect(
  prelude: string,
  offset: number,
  out: CssSelector[],
  position: (index: number) => { line: number; column: number },
): void {
  // Commentaar binnen de prelude telt niet mee.
  const text = prelude.replace(/\/\*[\s\S]*?\*\//g, (m) => " ".repeat(m.length));
  let depth = 0;
  let start = 0;
  const push = (end: number) => {
    const raw = text.slice(start, end);
    const lead = raw.length - raw.trimStart().length;
    const selector = raw.trim();
    if (selector) out.push({ selector, ...position(offset + start + lead) });
  };
  for (let k = 0; k < text.length; k++) {
    const c = text[k];
    if (c === "(" || c === "[") depth += 1;
    else if (c === ")" || c === "]") depth = Math.max(0, depth - 1);
    else if (c === "," && depth === 0) {
      push(k);
      start = k + 1;
    }
  }
  push(text.length);
}

const DYNAMIC =
  /:(?:hover|active|focus|focus-visible|focus-within|visited|link|any-link|target|target-within|user-invalid|user-valid|autofill|-webkit-autofill|playing|paused|fullscreen|modal|popover-open|picture-in-picture|current|past|future)\b/gi;
const PSEUDO_ELEMENT =
  /::?(?:before|after|first-line|first-letter|marker|placeholder|selection|backdrop|file-selector-button|cue|part\([^)]*\)|slotted\([^)]*\)|-webkit-[\w-]+(?:\([^)]*\))?|-moz-[\w-]+(?:\([^)]*\))?|-ms-[\w-]+(?:\([^)]*\))?)/gi;
const ALWAYS = /^(?::root|html|body|\*)$/i;

/** De selector zonder toestanden en pseudo-elementen, of `null` als hij niet te toetsen is. */
export function testableSelector(selector: string): string | null {
  if (selector.includes("&")) return null;
  let cleaned = selector.replace(PSEUDO_ELEMENT, "").replace(DYNAMIC, "");
  // `a:hover > b` → `a > b`; een losse combinator aan het eind (`a >`) weg.
  cleaned = cleaned
    .replace(/:(?:not|is|where)\(\s*\)/gi, "")
    .replace(/[>+~]\s*$/, "")
    .trim();
  if (!cleaned || ALWAYS.test(cleaned)) return null;
  return cleaned;
}

export interface SelectorDocument {
  matches: (selector: string) => boolean | null;
}

/** Het snapshot-document om in te zoeken (`DOMParser`: scripts lopen niet, niets laadt). */
export function selectorDocument(html: string): SelectorDocument {
  const doc = new DOMParser().parseFromString(html, "text/html");
  const roots: ParentNode[] = [doc];
  for (const template of Array.from(doc.querySelectorAll("template"))) {
    roots.push(template.content);
  }
  const cache = new Map<string, boolean | null>();
  return {
    matches(selector) {
      const known = cache.get(selector);
      if (known !== undefined) return known;
      let result: boolean | null = false;
      try {
        result = roots.some((root) => root.querySelector(selector) !== null);
      } catch {
        result = null; // onbekende syntax: niet melden
      }
      cache.set(selector, result);
      return result;
    },
  };
}

/** Selectors uit `css` die niets matchen in het document (hoogstens `limit`). */
export function unmatchedSelectors(
  css: string,
  doc: SelectorDocument,
  limit = MAX_SELECTOR_WARNINGS,
): { found: CssSelector[]; total: number } {
  const found: CssSelector[] = [];
  let total = 0;
  for (const item of cssSelectors(css)) {
    const testable = testableSelector(item.selector);
    if (testable === null) continue;
    if (doc.matches(testable) === false) {
      total += 1;
      if (found.length < limit) found.push(item);
    }
  }
  return { found, total };
}

/** Voegt de meldingen toe aan de lint van de server (waarschuwingen, onderaan). */
export function withSelectorWarnings(
  lint: LintResult | undefined,
  unmatched: { found: CssSelector[]; total: number } | null,
  message: (selector: string) => string,
): LintResult | undefined {
  if (!lint || !unmatched || unmatched.found.length === 0) return lint;
  const issues: LintIssue[] = unmatched.found.map((item) => ({
    line: item.line,
    column: item.column,
    rule: SELECTOR_RULE,
    severity: "warning",
    message: message(item.selector),
  }));
  return {
    ...lint,
    warnings: [...lint.warnings, ...issues],
    unmatched_selectors: unmatched.found.map((item) => item.selector),
  };
}
