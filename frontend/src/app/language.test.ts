import { describe, expect, it } from "vitest";
import { pickLocale } from "./language";

describe("pickLocale", () => {
  it("account, dan browser, dan installatie; onbekende talen tellen niet", () => {
    expect(pickLocale("en", "nl", "nl")).toBe("en");
    expect(pickLocale(null, "nl", "en")).toBe("nl");
    expect(pickLocale(undefined, null, "en")).toBe("en");
    expect(pickLocale("xx", null, "nl")).toBe("nl");
    expect(pickLocale(null, null, "xx")).toBeNull();
  });
});
