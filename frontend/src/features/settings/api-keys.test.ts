import { describe, expect, it } from "vitest";
import { dateInDays, isStaleKey } from "./api-keys";

const now = new Date("2026-12-01T12:00:00Z");
const key = (overrides: Record<string, string | null>) => ({
  revoked_at: null,
  expires_at: null,
  last_used_at: null,
  created_at: "2026-11-01T00:00:00Z",
  ...overrides,
});

describe("isStaleKey (R6-4)", () => {
  it("markeert actieve keys die 90 dagen niet gebruikt zijn", () => {
    expect(isStaleKey(key({}), now)).toBe(false);
    expect(isStaleKey(key({ created_at: "2026-08-01T00:00:00Z" }), now)).toBe(true);
    expect(
      isStaleKey(
        key({ created_at: "2026-01-01T00:00:00Z", last_used_at: "2026-11-30T00:00:00Z" }),
        now,
      ),
    ).toBe(false);
  });

  it("niet voor ingetrokken of verlopen keys", () => {
    const old = { created_at: "2025-01-01T00:00:00Z" };
    expect(isStaleKey(key({ ...old, revoked_at: "2026-01-01T00:00:00Z" }), now)).toBe(false);
    expect(isStaleKey(key({ ...old, expires_at: "2026-06-01T00:00:00Z" }), now)).toBe(false);
  });
});

describe("dateInDays", () => {
  it("telt dagen bij de lokale datum, over maand- en jaargrenzen", () => {
    const now = new Date(2026, 11, 1, 23, 30);
    expect(dateInDays(30, now)).toBe("2026-12-31");
    expect(dateInDays(90, now)).toBe("2027-03-01");
    expect(dateInDays(365, now)).toBe("2027-12-01");
  });
});
