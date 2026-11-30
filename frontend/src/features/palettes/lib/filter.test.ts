import { describe, expect, it } from "vitest";
import type { Palette } from "@/api/types";
import { filterPalettes } from "./filter";

const palette = (name: string, slug: string) => ({ name, slug }) as Palette;

describe("filterPalettes (R9-5)", () => {
  const list = [
    palette("Nord", "nord"),
    palette("Café crème", "cafe"),
    palette("Oceaan", "oceaan"),
  ];

  it("geeft alles zonder zoekterm", () => {
    expect(filterPalettes(list, "  ")).toHaveLength(3);
  });

  it("zoekt op naam zonder hoofdletters of accenten, en op slug", () => {
    expect(filterPalettes(list, "CAFE").map((p) => p.slug)).toEqual(["cafe"]);
    expect(filterPalettes(list, "oce").map((p) => p.slug)).toEqual(["oceaan"]);
    expect(filterPalettes(list, "xyz")).toEqual([]);
  });
});
