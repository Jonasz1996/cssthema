import { afterEach, describe, expect, it, vi } from "vitest";
import panel from "../../../../public/kloon/bladwijzer.js?raw";
import receiver from "../../../../public/kloon/ontvang.js?raw";
import capture from "../../../../public/kloon/pagina.js?raw";
import { readStorage, STORAGE_PREFIX, writeStorage } from "@/lib/storage";
import {
  bookmarkletHref,
  CAPTURE_KEY_STORAGE,
  CAPTURE_PANEL_URL,
  CAPTURE_SCRIPT_URL,
  captureKey,
  captureSnippet,
  compactScript,
  fetchCaptureScripts,
  loadCaptureScripts,
  MAX_BOOKMARKLET_LENGTH,
  resetCaptureScripts,
} from "./bookmarklet";

const KEY = "0123456789abcdef0123456789abcdef";

function snippet(locale = "nl"): string {
  return captureSnippet({ capture, panel, origin: "https://css.example", key: KEY, locale });
}

/** `fetch` dat de twee scripts levert (of wat `overrides` zegt). */
function scriptFetch(overrides: Record<string, Response> = {}) {
  return vi.fn(async (input: RequestInfo | URL) => {
    const path = new URL(String(input)).pathname;
    const override = overrides[path];
    if (override) return override;
    if (path === CAPTURE_SCRIPT_URL) return new Response(capture);
    if (path === CAPTURE_PANEL_URL) return new Response(panel);
    return new Response("niet gevonden", { status: 404 });
  });
}

afterEach(() => {
  resetCaptureScripts();
});

describe("bookmarklet", () => {
  it("compactScript haalt commentaar, inspringing en lege regels weg", () => {
    const source = [
      "/**",
      " * uitleg",
      " */",
      "/* exported f */",
      "function f() {",
      "  // regel commentaar",
      "",
      '  return "a // b"; // blijft',
      "}",
    ].join("\n");
    expect(compactScript(source)).toBe('function f() {\nreturn "a // b"; // blijft\n}');
  });

  it("maakt één script dat nog geldig is, met het adres, de sleutel en de taal", () => {
    const script = snippet("en");
    expect(() => new Function(script)).not.toThrow();
    expect(script.startsWith("(function () {\n")).toBe(true);
    expect(script.endsWith("\n})();")).toBe(true);
    expect(script).toContain("async function cssthemaVastleggen(opts) {");
    expect(script).toContain("function cssthemaBladwijzer(instelling) {");
    expect(script).toContain(
      `cssthemaBladwijzer({"cssthema":"https://css.example","sleutel":"${KEY}","taal":"en"});`,
    );
    // Geen commentaar meer en geen inspringing.
    expect(script).not.toMatch(/^\s*(\/\/|\/\*|\*)/m);
    expect(script).not.toMatch(/^[ \t]+\S/m);
  });

  it("de scripts hebben geen `/*` buiten commentaar (dat zou compactScript wegknippen)", () => {
    // Een reguliere expressie mag op `*/` eindigen; alleen `/*` begint een commentaar.
    for (const source of [capture, panel]) {
      expect(compactScript(source)).not.toContain("/*");
    }
  });

  it("blijft kort genoeg voor de bladwijzers van Firefox", () => {
    expect(bookmarkletHref(snippet()).length).toBeLessThan(MAX_BOOKMARKLET_LENGTH);
  });

  it("bookmarkletHref codeert alleen wat een URL anders verminkt", () => {
    const script = "a = 100 % b;\nc = '#fff';\td()";
    const href = bookmarkletHref(script);
    expect(href).toBe("javascript:a = 100 %25 b;%0Ac = '#fff';%09d()");
    // De browser leest `%xx` terug als het teken.
    expect(decodeURIComponent(href.slice("javascript:".length))).toBe(script);
    expect(decodeURIComponent(bookmarkletHref(snippet()).slice("javascript:".length))).toBe(
      snippet(),
    );
  });

  it("captureKey maakt één sleutel per browser en houdt hem", () => {
    expect(readStorage(CAPTURE_KEY_STORAGE)).toBeNull();
    const key = captureKey();
    expect(key).toMatch(/^[0-9a-f]{32}$/);
    expect(readStorage(CAPTURE_KEY_STORAGE)).toBe(key);
    expect(captureKey()).toBe(key);
    // Rommel in de opslag wordt vervangen.
    writeStorage(CAPTURE_KEY_STORAGE, "<script>");
    expect(captureKey()).toMatch(/^[0-9a-f]{32}$/);
  });

  it("het venster leest de sleutel en de taal waar het dashboard ze bewaart", () => {
    expect(receiver).toContain(`"${STORAGE_PREFIX}${CAPTURE_KEY_STORAGE}"`);
    expect(receiver).toContain(`"${STORAGE_PREFIX}locale"`);
    expect(receiver).toContain('fetch("/api/v1/pages"');
    // Paneel en venster praten met hetzelfde kenmerk.
    expect(panel).toContain('var BRON = "cssthema-kloon";');
    expect(receiver).toContain('var BRON = "cssthema-kloon";');
    expect(panel).toContain('CSSTHEMA + "/kloon/ontvang.html"');
  });

  it("haalt de twee scripts op bij het dashboard", async () => {
    const fetchMock = scriptFetch();
    await expect(fetchCaptureScripts(fetchMock)).resolves.toEqual({ capture, panel });
    expect(fetchMock.mock.calls.map(([input]) => new URL(String(input)).pathname).sort()).toEqual([
      CAPTURE_PANEL_URL,
      CAPTURE_SCRIPT_URL,
    ]);
  });

  it("weigert de SPA-fallback of een fout in plaats van het script", async () => {
    const html = new Response("<!doctype html><title>cssthema</title>");
    await expect(fetchCaptureScripts(scriptFetch({ [CAPTURE_SCRIPT_URL]: html }))).rejects.toThrow(
      "/kloon/pagina.js: onverwachte inhoud",
    );
    await expect(
      fetchCaptureScripts(
        scriptFetch({ [CAPTURE_PANEL_URL]: new Response("weg", { status: 404 }) }),
      ),
    ).rejects.toThrow("/kloon/bladwijzer.js: HTTP 404");
  });

  it("loadCaptureScripts haalt één keer op en probeert na een fout opnieuw", async () => {
    const failing = scriptFetch({ [CAPTURE_SCRIPT_URL]: new Response("weg", { status: 502 }) });
    vi.stubGlobal("fetch", failing);
    await expect(loadCaptureScripts()).rejects.toThrow("HTTP 502");
    const working = scriptFetch();
    vi.stubGlobal("fetch", working);
    await expect(loadCaptureScripts()).resolves.toEqual({ capture, panel });
    await loadCaptureScripts();
    expect(working).toHaveBeenCalledTimes(2);
  });
});
