import { afterEach, describe, expect, it, vi } from "vitest";
import { currentCtTheme, setCtTheme } from "./ct-thema";
import { CT_THEME_EVENT, rgbTriplet } from "./particles";

function clearCookie() {
  document.cookie = "ct_thema=; path=/; max-age=0";
}

describe("ct-thema van het dashboard", () => {
  afterEach(() => {
    clearCookie();
    localStorage.clear();
    delete document.documentElement.dataset.ctThema;
  });

  it("zonder keuze: de eigen look (geen thema)", () => {
    expect(currentCtTheme()).toBeNull();
  });

  it("de cookie gaat voor localStorage", () => {
    localStorage.setItem("ct-thema", "licht");
    expect(currentCtTheme()).toBe("licht");
    document.cookie = "ct_thema=wolk; path=/";
    expect(currentCtTheme()).toBe("wolk");
  });

  it("een onbekend thema (bv. een palet van een andere app) telt niet", () => {
    document.cookie = "ct_thema=gruvbox-dark; path=/";
    localStorage.setItem("ct-thema", "<script>");
    expect(currentCtTheme()).toBeNull();
  });

  it("kiezen zet het attribuut, de cookie en seint het event; null wist alles", () => {
    const seen = vi.fn();
    window.addEventListener(CT_THEME_EVENT, seen);
    setCtTheme("hoog-contrast");
    expect(document.documentElement.dataset.ctThema).toBe("hoog-contrast");
    expect(document.cookie).toContain("ct_thema=hoog-contrast");
    expect(localStorage.getItem("ct-thema")).toBe("hoog-contrast");
    setCtTheme(null);
    expect(document.documentElement.dataset.ctThema).toBeUndefined();
    expect(document.cookie).not.toContain("ct_thema=");
    expect(localStorage.getItem("ct-thema")).toBeNull();
    expect(seen).toHaveBeenCalledTimes(2);
    window.removeEventListener(CT_THEME_EVENT, seen);
  });

  it("rgbTriplet leest een berekende kleur", () => {
    expect(rgbTriplet("rgb(1, 22, 255)")).toBe("1,22,255");
    expect(rgbTriplet("rgba(10, 20, 30, 0.5)")).toBe("10,20,30");
    expect(rgbTriplet("oklab(0.5 0 0)")).toBeNull();
  });
});
