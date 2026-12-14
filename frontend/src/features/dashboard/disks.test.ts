import { describe, expect, it } from "vitest";
import { backupTooOld, lowDisks } from "./disks";

const disk = (name: string, free: number | null, total: number | null, exists = true) => ({
  name,
  path: `/var/lib/cssthema/${name}`,
  exists,
  free_bytes: free,
  total_bytes: total,
});

describe("lowDisks (R5-5)", () => {
  it("geeft de mappen met minder dan 10 % vrij", () => {
    const info = {
      disks: [
        disk("storage", 5, 100),
        disk("css-files", 10, 100),
        disk("weg", 0, 100, false),
        disk("onbekend", null, null),
      ],
    } as Parameters<typeof lowDisks>[0];
    expect(lowDisks(info).map((item) => item.name)).toEqual(["storage"]);
    expect(lowDisks(undefined)).toEqual([]);
  });
});

describe("backupTooOld (R6-6)", () => {
  const now = new Date("2026-12-01T12:00:00Z");
  const info = (extra: Record<string, unknown>) =>
    ({ disks: [], backup_expected: true, ...extra }) as unknown as Parameters<
      typeof backupTooOld
    >[0];

  it("waarschuwt na 36 uur of als er nog nooit een back-up was", () => {
    expect(backupTooOld(info({ backup_at: "2026-12-01T03:00:00Z" }), now)).toBe(false);
    expect(backupTooOld(info({ backup_at: "2026-11-29T23:00:00Z" }), now)).toBe(true);
    expect(backupTooOld(info({ backup_at: null }), now)).toBe(true);
  });

  it("niet op een verse installatie die de eerste nachtelijke back-up nog niet had", () => {
    const fresh = { backup_at: null, installed_at: "2026-12-01T06:00:00Z" };
    expect(backupTooOld(info(fresh), now)).toBe(false);
    const old = { backup_at: null, installed_at: "2026-11-29T23:00:00Z" };
    expect(backupTooOld(info(old), now)).toBe(true);
    // Een oude back-up blijft een melding, ook op een jonge installatie.
    const stale = { backup_at: "2026-11-29T23:00:00Z", installed_at: "2026-12-01T06:00:00Z" };
    expect(backupTooOld(info(stale), now)).toBe(true);
  });

  it("niet zonder cssthema-backup (Docker)", () => {
    expect(backupTooOld(info({ backup_expected: false, backup_at: null }), now)).toBe(false);
    expect(backupTooOld(undefined, now)).toBe(false);
  });
});
