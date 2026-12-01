import { describe, expect, it } from "vitest";

import { withAddedTags } from "./bulk-tag";

describe("withAddedTags", () => {
  it("voegt nieuwe tags achteraan toe, genormaliseerd", () => {
    expect(withAddedTags(["media"], "#Donker,  Thuis  Lab ")).toEqual([
      "media",
      "donker",
      "thuis lab",
    ]);
  });

  it("geeft null als er niets bij komt", () => {
    expect(withAddedTags(["media"], "Media, ")).toBeNull();
    expect(withAddedTags([], "  ")).toBeNull();
  });
});
