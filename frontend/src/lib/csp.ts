/**
 * Content-Security-Policy van het dashboard zonder `'unsafe-inline'` (webcheck 14/12).
 *
 * nginx zet per request een nonce in de CSP-header (`'nonce-<request-id>'`) en vervangt in
 * `index.html` de plaatshouder van Vite (`html.cspNonce` in `vite.config.ts`) door dezelfde
 * waarde. De browser verbergt het `nonce`-attribuut daarna, maar de eigenschap `.nonce` van
 * `<meta property="csp-nonce">` blijft leesbaar.
 *
 * Wat de nonce nodig heeft:
 * - `<style>`-elementen die bibliotheken zelf in `<head>` zetten (Monaco): `installStyleNonce`
 *   geeft elk `<style>` zonder nonce de nonce vlak voor het invoegen.
 * - De srcdoc-iframes (preview, template, e-mails) erven de CSP van het dashboard: hun `<style>`-
 *   en `<script>`-blokken krijgen de nonce (`nonceAttribute`, `addStyleNonces`).
 *
 * `style="…"`-attributen blijven toegestaan (`style-src-attr 'unsafe-inline'`): Monaco tekent
 * zijn regels met `innerHTML` vol `style`-attributen, en vastgelegde pagina's hebben ze ook. Een
 * attribuut kan geen script laden en geen andere stylesheet; `<style>`-blokken en scripts
 * hebben wel altijd de nonce nodig.
 *
 * Zonder nonce (vite dev, unittests) verandert er niets aan de stijlblokken.
 */

/** Plaatshouder in de build; nginx vervangt hem. Staat hij er nog, dan is er geen nonce. */
export const NONCE_PLACEHOLDER = "__CSP_NONCE__";

let cached: string | null = null;

/** De nonce van deze paginalaad, of `""` als er geen is. */
export function cspNonce(): string {
  if (cached !== null) return cached;
  const meta = globalThis.document?.querySelector<HTMLMetaElement>('meta[property="csp-nonce"]');
  const value = meta?.nonce || meta?.getAttribute("nonce") || "";
  cached = /^[A-Za-z0-9+/=_-]{8,}$/.test(value) && value !== NONCE_PLACEHOLDER ? value : "";
  return cached;
}

/** ` nonce="…"` voor een `<style>`/`<script>` in een srcdoc, of `""` zonder nonce. */
export function nonceAttribute(): string {
  const nonce = cspNonce();
  return nonce ? ` nonce="${nonce}"` : "";
}

/** Alleen voor tests. */
export function resetCspNonce(value: string | null = null): void {
  cached = value;
}

/**
 * Geeft elk `<style>` dat zonder nonce in het document komt de nonce (Monaco maakt zijn
 * stijlblokken met `createElement("style")` + `appendChild`). Eén keer, vóór de eerste render.
 */
export function installStyleNonce(): void {
  const nonce = cspNonce();
  if (!nonce) return;
  const withNonce = (node: Node) => {
    if (node instanceof HTMLStyleElement && !node.nonce) node.nonce = nonce;
  };
  const proto = Node.prototype;
  const appendChild = proto.appendChild;
  const insertBefore = proto.insertBefore;
  proto.appendChild = function <T extends Node>(this: Node, node: T): T {
    withNonce(node);
    return appendChild.call(this, node) as T;
  };
  proto.insertBefore = function <T extends Node>(this: Node, node: T, child: Node | null): T {
    withNonce(node);
    return insertBefore.call(this, node, child) as T;
  };
}

/**
 * Geeft elk `<style>` in een opgeschoonde boom de nonce (ook in de inhoud van `<template>`,
 * waaruit de browser declaratieve shadow roots bouwt). Daarna mag de boom in een srcdoc.
 * Zonder nonce (geen CSP) verandert er niets.
 */
export function addStyleNonces(root: ParentNode): void {
  const nonce = cspNonce();
  if (!nonce) return;
  for (const element of Array.from(root.querySelectorAll("style, template"))) {
    if (element.localName === "style") element.setAttribute("nonce", nonce);
    else if ("content" in element) addStyleNonces((element as HTMLTemplateElement).content);
  }
}

/**
 * Maakt een volledig HTML-document (bv. een e-mail) geschikt voor een srcdoc onder deze CSP:
 * stijlblokken met nonce. Zonder nonce blijft het zoals het was.
 */
export function prepareSrcdocHtml(html: string): string {
  if (!cspNonce()) return html;
  const parsed = new DOMParser().parseFromString(html, "text/html");
  addStyleNonces(parsed);
  return `<!doctype html>\n${parsed.documentElement.outerHTML}`;
}
