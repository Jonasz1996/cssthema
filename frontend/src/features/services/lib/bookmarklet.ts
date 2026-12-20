import { readStorage, writeStorage } from "@/lib/storage";

/**
 * De bladwijzer "Kloon met je browser" (Services): één `javascript:`-URL met alles erin. De
 * pagina van een app laat door haar Content-Security-Policy vaak geen script van een andere
 * host toe; code uit de bladwijzer zelf loopt wel. Daarom komen `public/kloon/pagina.js` (de
 * pagina vastleggen) en `public/kloon/bladwijzer.js` (het paneel) er in hun geheel in, samen
 * met het adres van dit dashboard, de sleutel van deze browser en de taal.
 */

/** In localStorage als `cssthema.kloon.sleutel`; `public/kloon/ontvang.js` leest dezelfde. */
export const CAPTURE_KEY_STORAGE = "kloon.sleutel";

/** Adressen van de twee scripts op het dashboard (nginx: `location ^~ /kloon/`). */
export const CAPTURE_SCRIPT_URL = "/kloon/pagina.js";
export const CAPTURE_PANEL_URL = "/kloon/bladwijzer.js";

/**
 * Firefox bewaart geen bladwijzer met een adres boven 65 536 tekens; daaronder blijven laat
 * ruimte voor een langer adres van het dashboard.
 */
export const MAX_BOOKMARKLET_LENGTH = 60_000;

const KEY_PATTERN = /^[0-9a-f]{32}$/;

/**
 * Commentaar, inspringing en lege regels eruit. Dat mag regel per regel omdat de twee scripts
 * geen tekst of reguliere expressie over meerdere regels hebben en geen `/*` in een tekst (de
 * test van dit bestand bewaakt dat).
 */
export function compactScript(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "" && !line.startsWith("//"))
    .join("\n");
}

export interface CaptureSnippetInput {
  /** Inhoud van `public/kloon/pagina.js`: de functie `cssthemaVastleggen`. */
  capture: string;
  /** Inhoud van `public/kloon/bladwijzer.js`: de functie `cssthemaBladwijzer`. */
  panel: string;
  /** Origin van dit dashboard, bv. `https://cssthema.example.com`. */
  origin: string;
  /** Sleutel van deze browser (`captureKey()`). */
  key: string;
  /** Taal van het paneel (`nl`, anders Engels). */
  locale: string;
}

/**
 * Het script dat de bladwijzer uitvoert. Hetzelfde script plak je in de console (F12) op
 * pagina's waar een bladwijzer niet werkt.
 */
export function captureSnippet({
  capture,
  panel,
  origin,
  key,
  locale,
}: CaptureSnippetInput): string {
  const settings = JSON.stringify({ cssthema: origin, sleutel: key, taal: locale });
  return [
    "(function () {",
    compactScript(capture),
    compactScript(panel),
    `cssthemaBladwijzer(${settings});`,
    "})();",
  ].join("\n");
}

/**
 * De `javascript:`-URL van een script. De browser haalt regeleinden en tabs uit een URL en
 * leest `%xx` als één teken, dus precies die krijgen een `%`-code; al de rest blijft staan,
 * anders wordt de bladwijzer anderhalve keer zo lang.
 */
export function bookmarkletHref(snippet: string): string {
  return `javascript:${snippet.replace(/[%\n\r\t]/g, (character) => encodeURIComponent(character))}`;
}

function randomKey(): string {
  const bytes = new Uint8Array(16);
  globalThis.crypto.getRandomValues(bytes);
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

/**
 * De sleutel van deze browser: het venster `/kloon/ontvang.html` bewaart een pagina alleen
 * zonder vragen als de bladwijzer deze sleutel meestuurt. Een andere site die dat venster
 * opent, kent hem niet en moet wachten op een klik. Hij staat alleen in localStorage (per
 * browser) en in je bladwijzer; de server kent hem niet.
 */
export function captureKey(): string {
  const stored = readStorage(CAPTURE_KEY_STORAGE);
  if (stored !== null && KEY_PATTERN.test(stored)) return stored;
  const key = randomKey();
  writeStorage(CAPTURE_KEY_STORAGE, key);
  return key;
}

export interface CaptureScripts {
  capture: string;
  panel: string;
}

async function fetchScript(path: string, marker: string, fetchImpl: typeof fetch): Promise<string> {
  const url = new URL(path, globalThis.location?.origin ?? "http://localhost").href;
  const response = await fetchImpl(url, { credentials: "same-origin", cache: "no-cache" });
  if (!response.ok) throw new Error(`${path}: HTTP ${response.status}`);
  const source = await response.text();
  // Bv. de SPA-fallback (index.html) of een oude nginx-configuratie zonder `/kloon/`.
  if (!source.includes(marker)) throw new Error(`${path}: onverwachte inhoud`);
  return source;
}

export async function fetchCaptureScripts(
  fetchImpl: typeof fetch = globalThis.fetch,
): Promise<CaptureScripts> {
  const [capture, panel] = await Promise.all([
    fetchScript(CAPTURE_SCRIPT_URL, "function cssthemaVastleggen(", fetchImpl),
    fetchScript(CAPTURE_PANEL_URL, "function cssthemaBladwijzer(", fetchImpl),
  ]);
  return { capture, panel };
}

let pending: Promise<CaptureScripts> | null = null;

/** De twee scripts, één keer per pagina opgehaald; een mislukte poging wordt herhaald. */
export function loadCaptureScripts(): Promise<CaptureScripts> {
  pending ??= fetchCaptureScripts().catch((error: unknown) => {
    pending = null;
    throw error;
  });
  return pending;
}

/** Alleen voor tests. */
export function resetCaptureScripts(): void {
  pending = null;
}
