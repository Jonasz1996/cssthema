import { useEffect } from "react";
import { useNavigate } from "react-router";
import { isEditable } from "./slash-search";

/** `g` en dan een letter: naar die pagina (R11-2), zoals op GitHub. */
export const GO_KEYS: Readonly<Record<string, string>> = {
  d: "/",
  t: "/themes",
  p: "/palettes",
  h: "/hosts",
  s: "/services",
  i: "/import",
  b: "/settings",
  u: "/users",
};

/** Zo lang (ms) na `g` telt de tweede toets nog. */
export const GO_WINDOW_MS = 1500;

/**
 * Eén toetsaanslag verwerken. `pendingSince` is het moment van de vorige `g` (of `null`).
 * Geeft de nieuwe `pendingSince` en, als de reeks af is, het pad om naartoe te gaan.
 */
export function goStep(
  event: Pick<KeyboardEvent, "key" | "ctrlKey" | "metaKey" | "altKey" | "target">,
  pendingSince: number | null,
  now: number,
  root: ParentNode = document,
): { pendingSince: number | null; to: string | null } {
  if (event.ctrlKey || event.metaKey || event.altKey || isEditable(event.target)) {
    return { pendingSince: null, to: null };
  }
  if (root.querySelector('[role="dialog"]')) return { pendingSince: null, to: null };
  const key = event.key.toLowerCase();
  if (pendingSince !== null && now - pendingSince <= GO_WINDOW_MS) {
    return { pendingSince: null, to: GO_KEYS[key] ?? null };
  }
  return { pendingSince: key === "g" ? now : null, to: null };
}

/** Of `?` het overzicht moet openen: niet in een veld, niet met Ctrl/Alt, geen dialoog open. */
export function isHelpKey(
  event: Pick<KeyboardEvent, "key" | "ctrlKey" | "metaKey" | "altKey" | "target">,
  root: ParentNode = document,
): boolean {
  if (event.key !== "?" || event.ctrlKey || event.metaKey || event.altKey) return false;
  if (isEditable(event.target)) return false;
  return !root.querySelector('[role="dialog"]');
}

/** Luistert op het hele document; één keer in de app-schil. */
export function useGoKeys(): void {
  const navigate = useNavigate();
  useEffect(() => {
    let pending: number | null = null;
    const onKey = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.repeat) return;
      const step = goStep(event, pending, Date.now());
      pending = step.pendingSince;
      if (step.to) {
        event.preventDefault();
        void navigate(step.to);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [navigate]);
}
