/** Lijst "a, b c" → ["a", "b", "c"] (extra CSS/JS op de pagina Themaset). */
export function splitNames(raw: string): string[] {
  return raw
    .split(/[\s,;]+/)
    .map((name) => name.trim())
    .filter(Boolean);
}
