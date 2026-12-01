import { describe, expect, it } from "vitest";
import { filterSelectors, selectorList } from "./selector-list";

describe("selectorList (R15-4)", () => {
  const css =
    "/* kop */\n.kaart > h2 {\n  color: red;\n}\n@media (max-width: 600px) {\n  .menu a { top: 0; }\n}\n";

  it("geeft elke stijlregel met regel en kolom, ook in @media", () => {
    expect(selectorList(css)).toEqual([
      { selector: ".kaart > h2", line: 2, column: 1 },
      { selector: ".menu a", line: 6, column: 3 },
    ]);
  });

  it("filtert op alle woorden, zonder hoofdletters", () => {
    const places = selectorList(css);
    expect(filterSelectors(places, "MENU a").map((p) => p.selector)).toEqual([".menu a"]);
    expect(filterSelectors(places, "")).toHaveLength(2);
    expect(filterSelectors(places, "bestaat-niet")).toEqual([]);
  });
});
