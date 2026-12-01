/**
 * Haalt stijlregels zonder declaraties weg (`a { }`, ook met alleen commentaar of witruimte
 * erin), en daarna at-rules die daardoor leeg werden (R13-2). Geeft de nieuwe CSS en hoeveel
 * regels er weg zijn. Strings en commentaar buiten de lege blokken blijven zoals ze waren.
 */
export function removeEmptyRules(css: string): { css: string; removed: number } {
  let removed = 0;
  let current = css;
  // Een leeg blok: een prelude zonder { } ; en dan { alleen witruimte/commentaar }.
  const EMPTY = /(^|[;{}])(\s*)([^;{}"'/]|\/(?!\*))+\{(?:\s|\/\*[\s\S]*?\*\/)*\}/g;
  for (;;) {
    let changed = false;
    current = current.replace(EMPTY, (_match, before: string, space: string) => {
      removed++;
      changed = true;
      // Witruimte vóór het blok behouden tot en met de laatste regelovergang (inspringing weg).
      const newline = space.lastIndexOf("\n");
      return before + (newline >= 0 ? space.slice(0, newline) : "");
    });
    if (!changed) break;
  }
  return { css: current.replace(/\n{3,}/g, "\n\n"), removed };
}
