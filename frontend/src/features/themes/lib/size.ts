/**
 * Vanaf deze grootte waarschuwt de themakaart: elke app laadt het thema bij elke pagina, dus een
 * groot thema maakt alle apps trager (de prestatietest van #62 gaat tot 500 KB).
 */
export const LARGE_THEME_BYTES = 500 * 1024;

export function isLargeTheme(bytes: number): boolean {
  return bytes >= LARGE_THEME_BYTES;
}
