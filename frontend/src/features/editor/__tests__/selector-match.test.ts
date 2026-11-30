import { describe, expect, it } from "vitest";
import type { LintResult } from "@/api/types";
import {
  cssSelectors,
  selectorDocument,
  testableSelector,
  unmatchedSelectors,
  withSelectorWarnings,
} from "../lib/selector-match";

const HTML = `<html><body class="x-body"><div id="app" class="card">
<button class="btn">Ok</button><input placeholder="a"></div>
<my-el><template shadowrootmode="open"><span class="inner"></span></template></my-el></body></html>`;

describe("cssSelectors", () => {
  it("finds selectors with their position, skipping comments, strings and at-rule bodies", () => {
    const css = [
      "/* .weg { } */",
      ".card, #app > .btn:hover {",
      '  content: "{ .nee }";',
      "}",
      "@media (max-width: 600px) {",
      "  .mobiel { color: red }",
      "}",
      "@keyframes spin { from { opacity: 0 } to { opacity: 1 } }",
      "@font-face { font-family: x; src: url(a.woff2) }",
    ].join("\n");
    expect(cssSelectors(css)).toEqual([
      { selector: ".card", line: 2, column: 1 },
      { selector: "#app > .btn:hover", line: 2, column: 8 },
      { selector: ".mobiel", line: 6, column: 3 },
    ]);
  });

  it("keeps commas inside :is() and attribute selectors together", () => {
    expect(cssSelectors(':is(.a, .b) [data-x="1,2"] {}').map((s) => s.selector)).toEqual([
      ':is(.a, .b) [data-x="1,2"]',
    ]);
  });
});

describe("testableSelector", () => {
  it("drops states and pseudo-elements, skips what is always there", () => {
    expect(testableSelector(".btn:hover::before")).toBe(".btn");
    expect(testableSelector("input::placeholder")).toBe("input");
    expect(testableSelector(":root")).toBeNull();
    expect(testableSelector("&:hover")).toBeNull();
  });
});

describe("unmatchedSelectors", () => {
  it("reports only selectors without any element in the snapshot", () => {
    const doc = selectorDocument(HTML);
    const css = `.card .btn:focus {} .bestaat-niet {} .inner {} :-moz-onbekend {} body {} #app {}`;
    const result = unmatchedSelectors(css, doc);
    expect(result.found.map((s) => s.selector)).toEqual([".bestaat-niet"]);
    expect(result.total).toBe(1);
  });

  it("caps the list but counts everything", () => {
    const doc = selectorDocument(HTML);
    const css = Array.from({ length: 5 }, (_, i) => `.nee-${i} {}`).join("\n");
    const result = unmatchedSelectors(css, doc, 2);
    expect(result.found).toHaveLength(2);
    expect(result.total).toBe(5);
  });
});

describe("withSelectorWarnings", () => {
  it("adds the selectors as warnings to the server lint", () => {
    const lint: LintResult = { ok: true, errors: [], warnings: [], size_bytes: 10 };
    const merged = withSelectorWarnings(
      lint,
      { found: [{ selector: ".x", line: 3, column: 2 }], total: 1 },
      (s) => `${s} matcht niets`,
    );
    expect(merged?.warnings).toEqual([
      {
        line: 3,
        column: 2,
        rule: "selector-matcht-niets",
        severity: "warning",
        message: ".x matcht niets",
      },
    ]);
    expect(merged?.unmatched_selectors).toEqual([".x"]);
    expect(withSelectorWarnings(lint, null, String)).toBe(lint);
  });
});
