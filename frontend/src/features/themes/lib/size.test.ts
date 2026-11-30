import { describe, expect, it } from "vitest";
import { isLargeTheme, LARGE_THEME_BYTES } from "./size";

describe("isLargeTheme", () => {
  it("waarschuwt pas vanaf 500 KB", () => {
    expect(isLargeTheme(LARGE_THEME_BYTES - 1)).toBe(false);
    expect(isLargeTheme(LARGE_THEME_BYTES)).toBe(true);
  });
});
