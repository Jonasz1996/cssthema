import { describe, expect, it } from "vitest";
import { cssStats } from "./css-stats";

describe("cssStats (R11-7)", () => {
  it("telt regels, stijlregels en selectors", () => {
    const css = [
      "/* a, b { } */",
      "a, b:is(.x, .y) { color: red; }",
      '@media (min-width: 1px) { .c { content: "{ }"; } }',
      "@keyframes spin { from { opacity: 0 } 50% { opacity: 1 } }",
      "@font-face { font-family: x; }",
    ].join("\n");
    expect(cssStats(css)).toEqual({ lines: 5, rules: 2, selectors: 3 });
  });

  it("een lege stylesheet is één regel zonder stijlregels", () => {
    expect(cssStats("")).toEqual({ lines: 1, rules: 0, selectors: 0 });
  });
});
