/** Een selector die in meer dan één stijlregel staat, binnen dezelfde at-rule (R12-3). */
export interface DuplicateSelector {
  selector: string;
  /** De omringende at-rules, bv. `@media (max-width: 600px)`; leeg op het hoogste niveau. */
  context: string;
  /** Waar elke regel begint (1-based, UTF-16-kolom zoals Monaco). */
  places: { line: number; column: number }[];
}

/** Vervangt commentaar en strings door spaties van dezelfde lengte (posities blijven kloppen). */
function blank(css: string): string {
  return css
    .replace(/\/\*[\s\S]*?(?:\*\/|$)/g, (part) => part.replace(/[^\n]/g, " "))
    .replace(/"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'/g, (part) => " ".repeat(part.length));
}

function splitSelectors(prelude: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let current = "";
  for (const char of prelude) {
    if (char === "(" || char === "[") depth++;
    else if ((char === ")" || char === "]") && depth > 0) depth--;
    if (char === "," && depth === 0) {
      parts.push(current);
      current = "";
    } else current += char;
  }
  parts.push(current);
  return parts.map((part) => part.trim().replace(/\s+/g, " ")).filter(Boolean);
}

/**
 * Selectors die meer dan eens voorkomen in hetzelfde blok (zelfde `@media`/`@supports`-keten).
 * Vaak een overblijfsel van kopiëren; de laatste wint, dus de eerste is (deels) dood. Stappen in
 * `@keyframes` tellen niet.
 */
export function duplicateSelectors(css: string): DuplicateSelector[] {
  const text = blank(css);
  const seen = new Map<string, DuplicateSelector>();
  const stack: { at: string | null; keyframes: boolean }[] = [];
  let prelude = "";
  let preludeStart = -1;
  let line = 1;
  let lineStart = 0;
  let startLine = 1;
  let startColumn = 1;
  for (let i = 0; i < text.length; i++) {
    const char = text[i]!;
    if (char === "\n") {
      line++;
      lineStart = i + 1;
    }
    if (char === "{") {
      const head = prelude.trim().replace(/\s+/g, " ");
      const inKeyframes = stack.at(-1)?.keyframes === true;
      if (head.startsWith("@")) {
        stack.push({ at: head, keyframes: /^@(?:-\w+-)?keyframes\b/i.test(head) });
      } else {
        stack.push({ at: null, keyframes: false });
        if (head && !inKeyframes) {
          const context = stack
            .map((entry) => entry.at)
            .filter(Boolean)
            .join(" › ");
          for (const selector of splitSelectors(head)) {
            const key = `${context}\u0000${selector}`;
            const entry = seen.get(key) ?? { selector, context, places: [] };
            entry.places.push({ line: startLine, column: startColumn });
            seen.set(key, entry);
          }
        }
      }
      prelude = "";
      preludeStart = -1;
    } else if (char === "}" || char === ";") {
      if (char === "}") stack.pop();
      prelude = "";
      preludeStart = -1;
    } else {
      if (preludeStart < 0 && !/\s/.test(char)) {
        preludeStart = i;
        startLine = line;
        startColumn = i - lineStart + 1;
      }
      prelude += char;
    }
  }
  return [...seen.values()].filter((entry) => entry.places.length > 1);
}
