/**
 * ct-thema van het dashboard zelf (gedeelde themaset, 14/12): zet `<html data-ct-thema>`.
 *
 * Zelfde regels als `ct-thema.js` van de set: de keuze staat in de cookie `ct_thema` (gedeeld
 * met de andere eigen apps als die op hetzelfde domein draaien) en in localStorage. Zonder
 * keuze toont cssthema zijn eigen look (geen attribuut). De 6 thema's zitten in de bundel
 * (`styles/ct/`), dus dit werkt zonder netwerk en zonder de plugin.
 */
import { CT_THEME_EVENT } from "./particles";

export const CT_THEMES = ["auto", "donker", "licht", "hoog-contrast", "wolk", "terminal"] as const;
export type CtTheme = (typeof CT_THEMES)[number];

export const CT_COOKIE = "ct_thema";
export const CT_STORAGE_KEY = "ct-thema";

export function isCtTheme(value: unknown): value is CtTheme {
  return typeof value === "string" && (CT_THEMES as readonly string[]).includes(value);
}

function readCookie(doc: Document): string | null {
  const match = /(?:^|; )ct_thema=([^;]+)/.exec(doc.cookie);
  if (!match) return null;
  try {
    return decodeURIComponent(match[1]!);
  } catch {
    return null;
  }
}

function readStorage(): string | null {
  try {
    return localStorage.getItem(CT_STORAGE_KEY);
  } catch {
    return null;
  }
}

/**
 * Het gekozen thema: eerst de cookie, dan localStorage. Een thema dat deze bundel niet kent
 * (bv. een palet uit een andere app) telt niet: dan blijft de eigen look.
 */
export function currentCtTheme(doc: Document = document): CtTheme | null {
  const cookie = readCookie(doc);
  if (isCtTheme(cookie)) return cookie;
  const stored = readStorage();
  return isCtTheme(stored) ? stored : null;
}

export function applyCtTheme(theme: CtTheme | null, doc: Document = document): void {
  const root = doc.documentElement;
  if (theme) root.dataset.ctThema = theme;
  else delete root.dataset.ctThema;
  const meta = doc.querySelector<HTMLMetaElement>('meta[name="theme-color"]');
  const bg = getComputedStyle(root).getPropertyValue("--ct-bg").trim();
  if (meta && bg) meta.content = bg;
}

/** Kiezen (of met `null` terug naar de eigen look) en onthouden; seint `ct-thema`. */
export function setCtTheme(theme: CtTheme | null, doc: Document = document): void {
  const secure = location.protocol === "https:" ? "; Secure" : "";
  try {
    if (theme) localStorage.setItem(CT_STORAGE_KEY, theme);
    else localStorage.removeItem(CT_STORAGE_KEY);
  } catch {
    /* privémodus: alleen de cookie */
  }
  doc.cookie = theme
    ? `${CT_COOKIE}=${encodeURIComponent(theme)}; path=/; max-age=31536000; SameSite=Lax${secure}`
    : `${CT_COOKIE}=; path=/; max-age=0; SameSite=Lax${secure}`;
  applyCtTheme(theme, doc);
  window.dispatchEvent(new CustomEvent(CT_THEME_EVENT, { detail: theme }));
}

/** Bij het starten, vóór de eerste render: geen flits in de verkeerde kleuren. */
export function installCtTheme(doc: Document = document): void {
  applyCtTheme(currentCtTheme(doc), doc);
  // "auto" volgt het systeem: de achtergrond (canvas) moet dan ook mee.
  if (typeof matchMedia !== "function") return;
  matchMedia("(prefers-color-scheme: light)").addEventListener("change", () => {
    if (doc.documentElement.dataset.ctThema === "auto") {
      window.dispatchEvent(new CustomEvent(CT_THEME_EVENT, { detail: "auto" }));
    }
  });
}
