/**
 * "Naar selector…" (R15-4): alle stijlregels met hun plek, om er vanuit het Ctrl+K-palet
 * naartoe te springen.
 */
import { styleRules } from "./rule-at-cursor";

export interface SelectorPlace {
  selector: string;
  /** 1-gebaseerd, UTF-16 zoals Monaco; wijst naar het eerste teken van de selector. */
  line: number;
  column: number;
}

export function selectorList(css: string): SelectorPlace[] {
  const rules = styleRules(css).filter((rule) => rule.selector);
  const places: SelectorPlace[] = [];
  let line = 1;
  let lineStart = 0;
  let scanned = 0;
  for (const rule of [...rules].sort((a, b) => a.start - b.start)) {
    let at = rule.start;
    while (at < rule.open && /\s/.test(css[at]!)) at++;
    for (; scanned < at; scanned++) {
      if (css.charCodeAt(scanned) === 10) {
        line++;
        lineStart = scanned + 1;
      }
    }
    places.push({ selector: rule.selector, line, column: at - lineStart + 1 });
  }
  return places;
}

/** Zoeken zonder hoofdletters; alle woorden moeten erin staan. */
export function filterSelectors(places: readonly SelectorPlace[], query: string): SelectorPlace[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [...places];
  return places.filter((place) => {
    const text = place.selector.toLowerCase();
    return words.every((word) => text.includes(word));
  });
}
