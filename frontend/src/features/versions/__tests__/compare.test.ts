import { describe, expect, it } from "vitest";
import { makeVersionSummary } from "@/api/testing/fixtures";
import {
  comparisonSearch,
  defaultFrom,
  liveVersionOf,
  parseCompareRef,
  refLabel,
  resolveComparison,
  filterVersions,
  stepRef,
  diffFileName,
} from "../compare";

describe("version comparison (URL ⇄ state)", () => {
  it("parses refs: numbers, draft, live", () => {
    expect(parseCompareRef("7", 3)).toBe(7);
    expect(parseCompareRef("draft", 3)).toBe("draft");
    expect(parseCompareRef("live", 3)).toBe(3);
    expect(parseCompareRef("live", null)).toBeUndefined();
    expect(parseCompareRef("0", 3)).toBeUndefined();
    expect(parseCompareRef("-1", 3)).toBeUndefined();
    expect(parseCompareRef("abc", 3)).toBeUndefined();
    expect(parseCompareRef(null, 3)).toBeUndefined();
  });

  it("defaults: previous version, or live for the draft", () => {
    expect(defaultFrom(5, { liveVersion: 5, latestVersion: 5 })).toBe(4);
    expect(defaultFrom(1, { liveVersion: 1, latestVersion: 1 })).toBeNull();
    expect(defaultFrom("draft", { liveVersion: 3, latestVersion: 5 })).toBe(3);
    expect(defaultFrom("draft", { liveVersion: null, latestVersion: 2 })).toBe(2);
    expect(defaultFrom("draft", { liveVersion: null, latestVersion: 0 })).toBeNull();
  });

  it("resolves the URL with sensible fallbacks", () => {
    const info = { liveVersion: 3, latestVersion: 5 };
    expect(resolveComparison({ from: null, to: null }, info)).toEqual({ from: 2, to: 3 });
    expect(resolveComparison({ from: "live", to: "draft" }, info)).toEqual({
      from: 3,
      to: "draft",
    });
    expect(resolveComparison({ from: "empty", to: "1" }, info)).toEqual({ from: null, to: 1 });
    expect(resolveComparison({ from: "4", to: "4" }, info)).toEqual({ from: null, to: 4 });
    expect(resolveComparison({ from: "bogus", to: "bogus" }, info)).toEqual({ from: 2, to: 3 });
    expect(
      resolveComparison({ from: null, to: null }, { liveVersion: null, latestVersion: 0 }),
    ).toEqual({
      from: null,
      to: "draft",
    });
  });

  it("round-trips through the query string", () => {
    expect(comparisonSearch({ from: null, to: 1 })).toBe("?from=empty&to=1");
    expect(comparisonSearch({ from: 3, to: "draft" })).toBe("?from=3&to=draft");
    const params = new URLSearchParams(comparisonSearch({ from: 2, to: 5 }));
    expect(
      resolveComparison(
        { from: params.get("from"), to: params.get("to") },
        {
          liveVersion: 5,
          latestVersion: 5,
        },
      ),
    ).toEqual({ from: 2, to: 5 });
  });

  it("labels and finds the live version", () => {
    expect(refLabel(7, "draft", "(leeg)")).toBe("v7");
    expect(refLabel("draft", "draft", "(leeg)")).toBe("draft");
    expect(refLabel(null, "draft", "(leeg)")).toBe("(leeg)");
    const versions = [
      makeVersionSummary({ version_number: 2, is_live: false }),
      makeVersionSummary({ version_number: 1, is_live: true }),
    ];
    expect(liveVersionOf(versions)?.version_number).toBe(1);
    expect(liveVersionOf([])).toBeNull();
  });
});

describe("stepRef (R15-10)", () => {
  const order = ["draft", 3, 2, 1] as const;
  it("gaat met j naar beneden en met k naar boven", () => {
    expect(stepRef(order, "draft", 1)).toBe(3);
    expect(stepRef(order, 2, 1)).toBe(1);
    expect(stepRef(order, 2, -1)).toBe(3);
    expect(stepRef(order, 3, -1)).toBe("draft");
  });
  it("blijft aan de rand staan", () => {
    expect(stepRef(order, 1, 1)).toBeNull();
    expect(stepRef(order, "draft", -1)).toBeNull();
  });
  it("begint bovenaan of onderaan als de keuze niet in de lijst staat", () => {
    expect(stepRef(order, 9, 1)).toBe("draft");
    expect(stepRef(order, 9, -1)).toBe(1);
  });
});

describe("filterVersions (R16-9)", () => {
  const list = [
    { version_number: 12, message: "Knoppen donkerder", created_by: { display_name: "Jonas" } },
    { version_number: 3, message: null, created_by: null },
    { version_number: 1, message: "Eerste versie", created_by: { display_name: "Admin" } },
  ];
  it("zoekt op bericht, nummer en naam", () => {
    expect(filterVersions(list, "KNOPPEN").map((v) => v.version_number)).toEqual([12]);
    expect(filterVersions(list, "v3").map((v) => v.version_number)).toEqual([3]);
    expect(filterVersions(list, "1").map((v) => v.version_number)).toEqual([1]);
    expect(filterVersions(list, "jonas").map((v) => v.version_number)).toEqual([12]);
  });
  it("geeft alles terug zonder zoekterm", () => {
    expect(filterVersions(list, "  ")).toHaveLength(3);
  });
});

describe("diffFileName", () => {
  it("noemt beide kanten", () => {
    expect(diffFileName("proxmox", 3, 5)).toBe("proxmox-v3-v5.diff");
    expect(diffFileName("proxmox", 5, "draft")).toBe("proxmox-v5-draft.diff");
  });
});
