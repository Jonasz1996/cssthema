import { describe, expect, it } from "vitest";
import { duplicateSelectors } from "./duplicate-selectors";

describe("duplicateSelectors (R12-3)", () => {
  it("vindt selectors die twee keer in hetzelfde blok staan", () => {
    const css = [
      "a, .b { color: red; }",
      "/* .b { } */",
      ".b { color: blue; }",
      "@media (max-width: 1px) { a { color: green; } }",
      "@keyframes x { from { opacity: 0 } from { opacity: 1 } }",
      ":is(.c, .d) { } .c { }",
    ].join("\n");
    expect(duplicateSelectors(css)).toEqual([
      {
        selector: ".b",
        context: "",
        places: [
          { line: 1, column: 1 },
          { line: 3, column: 1 },
        ],
      },
    ]);
  });

  it("onderscheidt at-rules", () => {
    const css = "@media print { a { } a { } }";
    expect(duplicateSelectors(css)).toEqual([
      {
        selector: "a",
        context: "@media print",
        places: [
          { line: 1, column: 16 },
          { line: 1, column: 22 },
        ],
      },
    ]);
  });
});
