/** Zoeken in het commandopalet (D8). */

/** Alle woorden van de zoekterm komen voor (in willekeurige volgorde), zonder hoofdletters. */
export function matchesQuery(query: string, ...texts: (string | undefined)[]): boolean {
  const haystack = texts.filter(Boolean).join(" ").toLowerCase();
  return query
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every((word) => haystack.includes(word));
}
