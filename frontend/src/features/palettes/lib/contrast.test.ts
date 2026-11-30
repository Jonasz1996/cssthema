import { describe, expect, it } from "vitest";
import { contrastChecks, contrastRatio, parseColor } from "./contrast";

describe("contrast (R6-3)", () => {
  it("leest hex en rgb()", () => {
    expect(parseColor("#fff")).toEqual([255, 255, 255]);
    expect(parseColor("#1E1E1E")).toEqual([30, 30, 30]);
    expect(parseColor("#11223344")).toEqual([17, 34, 51]);
    expect(parseColor("rgb(1, 2, 3)")).toEqual([1, 2, 3]);
    expect(parseColor("rgba(1 2 3 / 50%)")).toEqual([1, 2, 3]);
    expect(parseColor("var(--x)")).toBeNull();
    expect(parseColor("rgb(300, 0, 0)")).toBeNull();
  });

  it("berekent de WCAG-verhouding", () => {
    expect(contrastRatio([0, 0, 0], [255, 255, 255])).toBeCloseTo(21, 5);
    expect(contrastRatio([119, 119, 119], [255, 255, 255])).toBeCloseTo(4.48, 2);
  });

  it("controleert alleen paren met twee kleuren", () => {
    const checks = contrastChecks({ fg: "#dddddd", bg: "#141414", muted: "#444", surface: "x" });
    expect(checks.map(({ fg, bg, ok }) => [fg, bg, ok])).toEqual([
      ["fg", "bg", true],
      ["muted", "bg", false],
    ]);
  });
});
