/**
 * Kant-en-klare `<link>`-tag voor de live-URL van een thema (R8-4): voor apps waar je zelf de
 * HTML (of een "custom head"-veld) aanpast in plaats van via NPM te injecteren.
 */
export function linkTag(url: string): string {
  const safe = url.replaceAll("&", "&amp;").replaceAll('"', "&quot;");
  return `<link rel="stylesheet" href="${safe}">`;
}
