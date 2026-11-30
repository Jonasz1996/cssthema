import { describe, expect, it } from "vitest";
import {
  findRule,
  lineOf,
  previewSelector,
  ruleAtCursor,
  ruleForPick,
  styleRules,
} from "../lib/rule-at-cursor";
import { parseBridgeMessage } from "../preview/channel";

const CSS = `/* kop { } */
.x-btn, .x-tool:hover {
  color: red; /* } */
  content: "}";
}
@media (max-width: 600px) {
  #app > .card { padding: 0 }
}
@font-face { font-family: X; }
`;

describe("styleRules", () => {
  it("vindt regels, ook in @media, en slaat commentaar, strings en @font-face over", () => {
    expect(styleRules(CSS).map((rule) => rule.selector)).toEqual([
      ".x-btn, .x-tool:hover",
      "#app > .card",
    ]);
  });
});

describe("ruleAtCursor", () => {
  it("geeft de regel onder de cursor, in de selector of in het blok", () => {
    expect(ruleAtCursor(CSS, 2, 3)?.selector).toBe(".x-btn, .x-tool:hover");
    expect(ruleAtCursor(CSS, 4, 5)?.selector).toBe(".x-btn, .x-tool:hover");
    expect(ruleAtCursor(CSS, 7, 20)?.selector).toBe("#app > .card");
  });

  it("geeft niets buiten een regel", () => {
    expect(ruleAtCursor(CSS, 1, 4)).toBeNull();
    expect(ruleAtCursor(CSS, 9, 3)).toBeNull();
  });
});

describe("previewSelector", () => {
  it("haalt toestanden en pseudo-elementen weg", () => {
    expect(previewSelector(".x-btn, .x-tool:hover")).toBe(".x-btn, .x-tool");
    expect(previewSelector("a::before")).toBe("a");
    expect(previewSelector(":root")).toBeNull();
    expect(previewSelector(":is(.a, .b) .c")).toBe(":is(.a, .b) .c");
  });
});

describe("findRule en ruleForPick", () => {
  it("vindt een bestaande regel met dezelfde selector (witruimte telt niet)", () => {
    const rule = findRule(CSS, "#app  >  .card");
    expect(rule).not.toBeNull();
    expect(lineOf(CSS, rule!.open)).toBe(7);
    expect(findRule(CSS, ".x-btn")).toBeNull();
  });

  it("maakt een nieuwe regel met de huidige waarden als commentaar", () => {
    const text = ruleForPick({
      selector: ".x-btn",
      path: ["body", ".x-btn"],
      styles: { color: "rgb(0, 0, 0)", "font-family": "a */ b" },
    });
    expect(text).toBe(
      ".x-btn {\n  /* nu: color: rgb(0, 0, 0) */\n  /* nu: font-family: a * / b */\n  \n}\n",
    );
    expect(findRule(CSS + text, ".x-btn")).not.toBeNull();
  });
});

describe("bridgeberichten van de elementkiezer", () => {
  it("neemt een gekozen element over en laat rommel weg", () => {
    expect(
      parseBridgeMessage({
        type: "cssthema:picked",
        selector: ".a",
        path: ["body", 3, ".a"],
        styles: { color: "red", "bad name": "x", width: 5 },
      }),
    ).toEqual({
      type: "cssthema:picked",
      selector: ".a",
      path: ["body", ".a"],
      styles: { color: "red" },
    });
    expect(parseBridgeMessage({ type: "cssthema:picked", selector: "", path: [] })).toBeNull();
    expect(
      parseBridgeMessage({ type: "cssthema:picked", selector: "x".repeat(3000), path: [] }),
    ).toBeNull();
  });

  it("kent het einde van de kiezer en het aantal opgelichte elementen", () => {
    expect(parseBridgeMessage({ type: "cssthema:inspect", on: false })).toEqual({
      type: "cssthema:inspect",
      on: false,
    });
    expect(parseBridgeMessage({ type: "cssthema:inspect", on: true })).toBeNull();
    expect(parseBridgeMessage({ type: "cssthema:highlighted", selector: ".a", count: 3 })).toEqual({
      type: "cssthema:highlighted",
      selector: ".a",
      count: 3,
    });
  });
});
