/**
 * ct-thema.js van de gedeelde set (backend/src/cssthema/ctset/files): de voorrang
 * vast > gebruiker > NPM > app, ook als NPM en de app het script allebei laden.
 */
import { afterEach, describe, expect, it } from "vitest";
import source from "../../../../backend/src/cssthema/ctset/files/ct-thema.js?raw";

type Ct = { zet: (t: string) => void; huidig: () => string; vast: boolean };

function load(attrs: Record<string, string>): Ct {
  const script = document.createElement("script");
  for (const [key, value] of Object.entries(attrs)) script.dataset[key] = value;
  document.head.append(script);
  Object.defineProperty(document, "currentScript", { value: script, configurable: true });
  new Function(source)();
  return (window as unknown as { CTThema: Ct }).CTThema;
}

afterEach(() => {
  document.cookie = "ct_thema=; path=/; max-age=0";
  localStorage.clear();
  document.documentElement.removeAttribute("data-ct-thema");
  Reflect.deleteProperty(window, "CTThema");
  document.head.innerHTML = "";
});

describe("ct-thema.js", () => {
  it("zonder keuze: standaard van de app, anders auto", () => {
    expect(load({}).huidig()).toBe("auto");
    Reflect.deleteProperty(window, "CTThema");
    load({ standaard: "terminal" });
    expect(document.documentElement.dataset.ctThema).toBe("terminal");
  });

  it("NPM gaat voor de app, in welke volgorde ze ook laden", () => {
    load({ standaard: "terminal" });
    load({ bron: "npm", standaard: "wolk" });
    expect(document.documentElement.dataset.ctThema).toBe("wolk");
    Reflect.deleteProperty(window, "CTThema");
    load({ bron: "npm", standaard: "wolk" });
    load({ standaard: "terminal" });
    expect(document.documentElement.dataset.ctThema).toBe("wolk");
  });

  it("de keuze van de gebruiker gaat voor NPM; vast wint altijd", () => {
    document.cookie = "ct_thema=licht; path=/";
    load({ bron: "npm", standaard: "wolk" });
    expect(document.documentElement.dataset.ctThema).toBe("licht");
    Reflect.deleteProperty(window, "CTThema");
    const ct = load({ bron: "npm", standaard: "hoog-contrast", vast: "1" });
    expect(document.documentElement.dataset.ctThema).toBe("hoog-contrast");
    ct.zet("licht");
    expect(document.documentElement.dataset.ctThema).toBe("hoog-contrast");
  });

  it("zet bewaart in cookie en localStorage en weigert rommel", () => {
    const ct = load({ bron: "npm" });
    ct.zet("nord");
    expect(document.cookie).toContain("ct_thema=nord");
    expect(localStorage.getItem("ct-thema")).toBe("nord");
    ct.zet('"><script>');
    expect(document.documentElement.dataset.ctThema).toBe("nord");
  });
});
