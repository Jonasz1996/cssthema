import { describe, expect, it } from "vitest";
import { countImportant, importantPositions, nextImportant } from "./important";

describe("countImportant", () => {
  it("telt !important buiten commentaar, ook met spatie en hoofdletters", () => {
    const css = `a { color: red !important; }
/* b { color: blue !important } */
c { margin: 0 ! IMPORTANT; padding: 0 }`;
    expect(countImportant(css)).toBe(2);
    expect(countImportant(css)).toBe(2);
    expect(countImportant("")).toBe(0);
  });
});

describe("importantPositions en nextImportant (R14-7)", () => {
  const css =
    "a { color: red !important; }\n/* b { x: y !important } */\nc {\n  top: 0 ! important;\n}\n";

  it("vindt elke !important buiten commentaar, met regel en kolom", () => {
    expect(importantPositions(css)).toEqual([
      { line: 1, column: 16 },
      { line: 4, column: 10 },
    ]);
  });

  it("springt naar de volgende na de cursor en gaat rond", () => {
    const places = importantPositions(css);
    expect(nextImportant(places, null)).toEqual({ line: 1, column: 16 });
    expect(nextImportant(places, { line: 1, column: 1 })).toEqual({ line: 1, column: 16 });
    expect(nextImportant(places, { line: 1, column: 16 })).toEqual({ line: 4, column: 10 });
    expect(nextImportant(places, { line: 5, column: 1 })).toEqual({ line: 1, column: 16 });
    expect(nextImportant([], { line: 1, column: 1 })).toBeNull();
  });
});
