import { describe, expect, it } from "vitest";
import { unknownTokens } from "./unknown-tokens";

describe("unknownTokens (R12-6)", () => {
  it("vindt var(--ct-…) die niet in het palet of het thema staat", () => {
    const css = [
      ":root { --ct-eigen: red; }",
      "a { color: var(--ct-fg); background: var(--ct-bgg); }",
      "/* var(--ct-commentaar) */ b { color: var( --ct-bgg, #000); border-color: var(--ct-eigen); }",
    ].join("\n");
    expect(unknownTokens(css, ["fg", "bg"])).toEqual([
      { variable: "--ct-bgg", count: 2, line: 2, column: 42, fallback: null },
    ]);
  });

  it("zonder palet is elke niet-gedeclareerde --ct- onbekend", () => {
    expect(unknownTokens("a { color: var(--ct-fg) }", []).map((item) => item.variable)).toEqual([
      "--ct-fg",
    ]);
  });

  it("geeft de fallback van het eerste gebruik mee (R13-5)", () => {
    const css =
      "a { color: var(--ct-x, rgb(1, 2, 3)); background: var(--ct-y); border: var(--ct-z, var(--a, red)) }";
    expect(unknownTokens(css, []).map((item) => item.fallback)).toEqual([
      "rgb(1, 2, 3)",
      null,
      "var(--a, red)",
    ]);
  });
});
