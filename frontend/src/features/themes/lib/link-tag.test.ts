import { describe, expect, it } from "vitest";
import { linkTag } from "./link-tag";

describe("linkTag", () => {
  it("maakt een stylesheet-link en escapet de URL", () => {
    expect(linkTag("https://css.example/proxmox.css")).toBe(
      '<link rel="stylesheet" href="https://css.example/proxmox.css">',
    );
    expect(linkTag('https://x/a.css?v=1&b="2"')).toBe(
      '<link rel="stylesheet" href="https://x/a.css?v=1&amp;b=&quot;2&quot;">',
    );
  });
});
