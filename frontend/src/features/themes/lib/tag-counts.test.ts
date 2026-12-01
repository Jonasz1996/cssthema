import { describe, expect, it } from "vitest";
import { tagCounts } from "./tag-counts";

describe("tagCounts (R13-3)", () => {
  it("telt per tag, meest gebruikt eerst", () => {
    expect(
      tagCounts([
        { tags: ["media", "arr"] },
        { tags: ["media"] },
        { tags: [] },
        { tags: ["auth"] },
      ]),
    ).toEqual([
      ["media", 2],
      ["arr", 1],
      ["auth", 1],
    ]);
  });
});
