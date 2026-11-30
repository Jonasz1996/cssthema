import { describe, expect, it } from "vitest";
import { themeColors } from "./theme-colors";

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
});
