import { describe, expect, it } from "vitest";
import { colorsToTokens, replaceColor, themeColors } from "./theme-colors";

describe("themeColors (R11-4)", () => {
  it("vindt hex-, rgb- en hsl-kleuren met hun eerste positie", () => {
    const css = [
      ".a { color: #FFF; background: rgb(0, 0, 0); }",
      "/* #123456 telt niet */",
      ".b { color: #fff; border-color: hsla(200 50% 40% / .5); }",
      ".c { color: var(--ct-fg); background: rgba(0,0,0); }",
    ].join("\n");
    const colors = themeColors(css);
    expect(colors.map((c) => [c.value, c.count])).toEqual([
      ["#fff", 2],
      ["rgb(0,0,0)", 1],
      ["hsla(200 50% 40%/.5)", 1],
      ["rgba(0,0,0)", 1],
    ]);
    expect(colors[0]).toMatchObject({ line: 1, column: 13 });
    expect(colors[2]).toMatchObject({ line: 3, column: 33 });
  });

  it("geeft niets voor CSS zonder kleuren", () => {
    expect(themeColors(".a { margin: 0 } #id { padding: 1px }")).toEqual([]);
  });

  it("vervangt een kleur overal, ook met andere schrijfwijze, maar niet in commentaar (R12-2)", () => {
    const css = "/* #FFF */ a { color: #fff; } b { background: #FFF; border: 1px solid #ffff00; }";
    expect(replaceColor(css, "#fff", "var(--ct-fg)")).toEqual({
      css: "/* #FFF */ a { color: var(--ct-fg); } b { background: var(--ct-fg); border: 1px solid #ffff00; }",
      count: 2,
    });
    expect(replaceColor("a { color: rgb( 1 , 2 , 3 ) }", "rgb(1,2,3)", "red").css).toBe(
      "a { color: red }",
    );
  });
});

describe("colorsToTokens (R16-4)", () => {
  const tokens = [
    ["bg", "#141414"],
    ["surface", "#1E1E1E"],
    ["fg", "rgb(221, 221, 221)"],
    ["accent", "#141414"],
    ["radius", "10px"],
  ] as const;

  it("vervangt exacte paletkleuren, ook met andere hoofdletters of spaties", () => {
    const css = "a { color: RGB(221,221,221); background: #1e1e1e; border-color: #141414; }";
    expect(colorsToTokens(css, tokens)).toEqual({
      css: "a { color: var(--ct-fg); background: var(--ct-surface); border-color: var(--ct-bg); }",
      count: 3,
      tokens: ["fg", "surface", "bg"],
    });
  });

  it("laat commentaar, andere kleuren en eigen variabelen staan", () => {
    const css = ":root { --ct-bg: #141414; --mijn: #1e1e1e }\n/* #141414 */ b { color: #141415; }";
    expect(colorsToTokens(css, tokens)).toEqual({ css, count: 0, tokens: [] });
  });

  it("negeert tokens die geen kleur zijn", () => {
    expect(colorsToTokens("a { margin: 10px; }", tokens).count).toBe(0);
  });
});
