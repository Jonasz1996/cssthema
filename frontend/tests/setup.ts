import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach, vi } from "vitest";
import { useUiStore } from "@/app/ui-store";
import { useToastStore } from "@/components/ui/toast";
import { fx } from "@/lib/fx";
import { setLocale } from "@/lib/i18n";
import { installMatchMedia, setReducedMotion } from "./helpers";

// fetch en Request komen van Node (undici), Blob/File/FormData van jsdom. Sinds Node 24.20 leest
// undici een Blob van jsdom niet meer: een upload werd `filename="blob"` zonder inhoud. Daarom
// gebruiken de tests de klassen van Node zelf, zodat alles bij een upload van dezelfde soort is.
const nodeBuffer = (
  globalThis as unknown as {
    process: { getBuiltinModule(id: string): { Blob: typeof Blob; File: typeof File } };
  }
).process.getBuiltinModule("node:buffer");
// Eerst Blob en File: anders blijft het Request hieronder hangen op de Blob van jsdom.
Object.assign(globalThis, { Blob: nodeBuffer.Blob, File: nodeBuffer.File });
// FormData van Node staat niet in een module; een formulier dat undici zelf leest is er een.
globalThis.FormData = (
  await new Request("http://localhost/", {
    method: "POST",
    body: "a=1",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
  }).formData()
).constructor as typeof FormData;

installMatchMedia();

// De tests lezen Nederlandse teksten; de app start zonder keuze in het Engels (DEFAULT_LOCALE).
setLocale("nl");

// ScrollRestoration van React Router scrolt na elke navigatie; jsdom kent geen scrollTo.
window.scrollTo = (() => {}) as typeof window.scrollTo;

// jsdom heeft geen canvas; zonder deze stub logt elke getContext() "Not implemented".
// Tests die tekenen gebruiken mockCanvasContext().
HTMLCanvasElement.prototype.getContext = function getContext() {
  return null;
} as typeof HTMLCanvasElement.prototype.getContext;

afterEach(() => {
  cleanup();
  fx.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  setReducedMotion(false);
  localStorage.clear();
  useToastStore.getState().clear();
  setLocale("nl");
  useUiStore.setState({ backgroundEnabled: true, commandOverride: null });
  document.getElementById("fx-top")?.remove();
  document.getElementById("fx-flash")?.remove();
  Reflect.deleteProperty(document, "hidden");
});
