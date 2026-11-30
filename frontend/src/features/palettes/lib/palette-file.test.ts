import { describe, expect, it } from "vitest";
import { paletteToFile, parsePaletteFile } from "./palette-file";

describe("palette-file", () => {
  it("leest een export terug", () => {
    const text = paletteToFile({
      name: "Nord",
      slug: "nord",
      tokens: { bg: "#2e3440", fg: "#eceff4" },
    });
    expect(parsePaletteFile(text, "x")).toEqual({
      ok: true,
      name: "Nord",
      tokens: { bg: "#2e3440", fg: "#eceff4" },
    });
  });

  it("aanvaardt een los tokens-object en gebruikt dan de bestandsnaam", () => {
    expect(parsePaletteFile('{"bg":"#000"}', "mijn-palet")).toEqual({
      ok: true,
      name: "mijn-palet",
      tokens: { bg: "#000" },
    });
  });

  it("weigert kapotte of vreemde bestanden", () => {
    expect(parsePaletteFile("{", "x")).toEqual({ ok: false, error: "json" });
    expect(parsePaletteFile('{"format":"iets-anders","tokens":{}}', "x")).toEqual({
      ok: false,
      error: "format",
    });
    expect(parsePaletteFile('{"tokens":{"bg":1}}', "x")).toEqual({ ok: false, error: "tokens" });
    expect(parsePaletteFile("[]", "x")).toEqual({ ok: false, error: "format" });
  });
});
