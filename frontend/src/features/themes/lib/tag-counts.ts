/** Alle tags met hun aantal thema's, meest gebruikt eerst, dan alfabetisch (R13-3). */
export function tagCounts(
  themes: readonly { tags?: readonly string[] | null }[],
): [string, number][] {
  const counts = new Map<string, number>();
  for (const theme of themes) {
    for (const tag of theme.tags ?? []) counts.set(tag, (counts.get(tag) ?? 0) + 1);
  }
  return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}
