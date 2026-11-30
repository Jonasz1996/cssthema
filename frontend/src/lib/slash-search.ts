import { useEffect } from "react";

/** Attribuut op het zoekveld van een lijstpagina; `/` zet de cursor erin (R9-2). */
export const SLASH_SEARCH_ATTR = "data-slash-search";

/** Typt de gebruiker in een veld, dan is `/` gewoon een teken. */
export function isEditable(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  return ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName);
}

/** Behandelt één toetsaanslag; geeft true als het zoekveld de focus kreeg. */
export function handleSlashKey(event: KeyboardEvent, root: ParentNode = document): boolean {
  if (event.key !== "/" || event.ctrlKey || event.metaKey || event.altKey) return false;
  if (event.defaultPrevented || isEditable(event.target)) return false;
  if (root.querySelector('[role="dialog"]')) return false;
  const input = root.querySelector<HTMLInputElement>(`input[${SLASH_SEARCH_ATTR}]`);
  if (!input || input.disabled) return false;
  event.preventDefault();
  input.focus();
  input.select();
  return true;
}

/** Luistert op het hele document; één keer in de app-schil. */
export function useSlashSearch(): void {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => void handleSlashKey(event);
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);
}
