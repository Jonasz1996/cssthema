/** Grootte van een stylesheet in regels, stijlregels en selectors (R11-7). */
export interface CssStats {
  lines: number;
  rules: number;
  selectors: number;
}

let lastCss: string | null = null;
let lastStats: CssStats = { lines: 1, rules: 0, selectors: 0 };

/** Splitst een selectorlijst op komma's buiten haakjes (`:is(a, b)` telt als één). */
function countSelectors(prelude: string): number {
  let depth = 0;
  let count = 1;
  for (const char of prelude) {
    if (char === "(" || char === "[") depth++;
    else if ((char === ")" || char === "]") && depth > 0) depth--;
    else if (char === "," && depth === 0) count++;
  }
  return count;
}

/**
 * Telt regels, stijlregels (`selector { … }`) en selectors. At-rules (`@media`, `@font-face`)
 * zelf tellen niet, de regels erin wel; stappen in `@keyframes` (`from`, `50%`) tellen niet.
 * Commentaar en strings worden overgeslagen.
 */
export function cssStats(css: string): CssStats {
  if (css === lastCss) return lastStats;
  const text = css
    .replace(/\/\*[\s\S]*?(?:\*\/|$)/g, " ")
    .replace(/"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'/g, '""');
  let rules = 0;
  let selectors = 0;
  let prelude = "";
  // Per open blok: is het een @keyframes (dan zijn de blokken erin geen stijlregels)?
  const stack: boolean[] = [];
  for (const char of text) {
    if (char === "{") {
      const head = prelude.trim();
      const inKeyframes = stack.at(-1) === true;
      if (head && !head.startsWith("@") && !inKeyframes) {
        rules++;
        selectors += countSelectors(head);
      }
      stack.push(/^@(?:-\w+-)?keyframes\b/i.test(head));
      prelude = "";
    } else if (char === "}") {
      stack.pop();
      prelude = "";
    } else if (char === ";") {
      prelude = "";
    } else {
      prelude += char;
    }
  }
  let lines = 1;
  for (let i = 0; i < css.length; i++) if (css[i] === "\n") lines++;
  lastCss = css;
  lastStats = { lines, rules, selectors };
  return lastStats;
}
