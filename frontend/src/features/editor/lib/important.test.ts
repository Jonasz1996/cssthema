import { describe, expect, it } from "vitest";
import { countImportant } from "./important";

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
