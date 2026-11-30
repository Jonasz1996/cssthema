import { describe, expect, it } from "vitest";
import { lowDisks } from "./disks";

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
