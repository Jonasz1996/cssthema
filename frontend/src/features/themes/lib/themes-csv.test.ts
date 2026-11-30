import { describe, expect, it } from "vitest";
import { makeTheme } from "@/api/testing/fixtures";
import { themesToCsv } from "./themes-csv";

describe("themesToCsv (R9-3)", () => {
  it("geeft een kop en één regel per thema, met tags en het aantal hosts", () => {
    const csv = themesToCsv(
      [
        makeTheme({ name: "Jellyfin; donker", slug: "alg-jellyfin", tags: ["media", "donker"] }),
        makeTheme({ name: "=SOM(1)", slug: "leeg", tags: [], published_version: null }),
      ],
      (slug) => (slug === "alg-jellyfin" ? 3 : 0),
    );
    const lines = csv.trimEnd().split("\r\n");
    expect(lines[0]).toBe(
      "naam;slug;status;tags;grootte_bytes;live_versie;draft_gewijzigd;hosts;bijgewerkt;url",
    );
    expect(lines).toHaveLength(3);
    expect(lines[1]).toMatch(/^"Jellyfin; donker";alg-jellyfin;[a-z]+;media donker;\d+;/);
    expect(lines[1]!.split(";")[8]).toBe("3");
    expect(lines[2]).toMatch(/^'=SOM\(1\);leeg;[a-z]+;;\d+;;/);
  });
});
