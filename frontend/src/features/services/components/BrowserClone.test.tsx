import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import panel from "../../../../public/kloon/bladwijzer.js?raw";
import capture from "../../../../public/kloon/pagina.js?raw";
import { toastTexts } from "@/features/themes/testing";
import { setLocale } from "@/lib/i18n";
import { readStorage } from "@/lib/storage";
import {
  CAPTURE_KEY_STORAGE,
  CAPTURE_PANEL_URL,
  CAPTURE_SCRIPT_URL,
  resetCaptureScripts,
} from "../lib/bookmarklet";
import { BrowserClone } from "./BrowserClone";

/** `fetch` van het dashboard: `/kloon/pagina.js` en `/kloon/bladwijzer.js`, of een 404. */
function stubScripts(available = true) {
  const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
    const path = new URL(String(input)).pathname;
    if (available && path === CAPTURE_SCRIPT_URL) return new Response(capture);
    if (available && path === CAPTURE_PANEL_URL) return new Response(panel);
    return new Response("niet gevonden", { status: 404 });
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

/** Het script in de bladwijzer, zoals de browser het uitvoert. */
function scriptOf(link: HTMLElement): string {
  const href = link.getAttribute("href") ?? "";
  expect(href.startsWith("javascript:")).toBe(true);
  return decodeURIComponent(href.slice("javascript:".length));
}

afterEach(() => {
  resetCaptureScripts();
});

describe("BrowserClone", () => {
  it("maakt een bladwijzer voor dit dashboard, met de sleutel van deze browser", async () => {
    stubScripts();
    render(<BrowserClone />);
    expect(screen.getByText("De bladwijzer wordt gemaakt…")).toBeInTheDocument();
    const link = await screen.findByTestId("clone-bookmarklet");
    expect(link).toHaveTextContent("cssthema-kloon");
    const script = scriptOf(link);
    const key = readStorage(CAPTURE_KEY_STORAGE);
    expect(key).toMatch(/^[0-9a-f]{32}$/);
    expect(script).toContain(
      `cssthemaBladwijzer({"cssthema":"${window.location.origin}","sleutel":"${key}","taal":"nl"});`,
    );
    expect(() => new Function(script)).not.toThrow();
  });

  it("een klik op de knop legt niets vast maar zegt dat je hem moet slepen", async () => {
    stubScripts();
    render(<BrowserClone />);
    const link = await screen.findByTestId("clone-bookmarklet");
    const event = new MouseEvent("click", { bubbles: true, cancelable: true });
    link.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    expect(toastTexts()).toEqual([
      {
        tone: "mid",
        text: "Niet klikken: sleep de knop naar je bladwijzerbalk en klik hem daarna aan op de pagina van een app.",
      },
    ]);
  });

  it("kopieert hetzelfde script voor de console", async () => {
    stubScripts();
    const writeText = vi.fn<(text: string) => Promise<void>>(() => Promise.resolve());
    const clipboard = Object.getOwnPropertyDescriptor(navigator, "clipboard");
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
    try {
      render(<BrowserClone />);
      const link = await screen.findByTestId("clone-bookmarklet");
      fireEvent.click(screen.getByTestId("clone-copy"));
      await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1));
      expect(writeText.mock.calls[0]?.[0]).toBe(scriptOf(link));
      await waitFor(() =>
        expect(toastTexts()).toEqual([
          {
            tone: "ok",
            text: "Script gekopieerd: plak het in de console (F12) op de pagina van de app.",
          },
        ]),
      );
    } finally {
      if (clipboard) Object.defineProperty(navigator, "clipboard", clipboard);
      else delete (navigator as { clipboard?: unknown }).clipboard;
    }
  });

  it("volgt de taal van het dashboard", async () => {
    stubScripts();
    setLocale("en");
    render(<BrowserClone />);
    const link = await screen.findByTestId("clone-bookmarklet");
    expect(link).toHaveTextContent("cssthema clone");
    expect(scriptOf(link)).toContain('"taal":"en"});');
  });

  it("meldt het als de scripts niet te laden zijn en probeert opnieuw", async () => {
    stubScripts(false);
    render(<BrowserClone />);
    expect(await screen.findByText("De bladwijzer is niet te maken")).toBeInTheDocument();
    expect(screen.queryByTestId("clone-bookmarklet")).toBeNull();
    stubScripts();
    fireEvent.click(screen.getByRole("button", { name: /Opnieuw proberen/ }));
    expect(await screen.findByTestId("clone-bookmarklet")).toBeInTheDocument();
  });
});
