import { describe, expect, it } from "vitest";
import { removeEmptyRules } from "./empty-rules";

describe("removeEmptyRules (R13-2)", () => {
  it("haalt lege regels en daardoor lege at-rules weg", () => {
    const css = [
      "a { color: red; }",
      ".leeg { }",
      "@media print {",
      "  .x { /* later */ }",
      "}",
      "b { color: blue; }",
      "",
    ].join("\n");
    expect(removeEmptyRules(css)).toEqual({
      css: "a { color: red; }\nb { color: blue; }\n",
      removed: 3,
    });
  });

  it("laat volle regels en strings met accolades staan", () => {
    const css = 'a { content: "{ }"; }\n';
    expect(removeEmptyRules(css)).toEqual({ css, removed: 0 });
  });
});
