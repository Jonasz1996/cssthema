import { describe, expect, it } from "vitest";

import type { LintResult } from "@/api/types";

import { CONTRAST_RULE, lowContrastRules, withContrastWarnings } from "./contrast-lint";

describe("lowContrastRules", () => {
  it("meldt grijs op grijs in dezelfde regel", () => {
    const css = ".a { color: #777; }\n.b {\n  color: #777;\n  background-color: #666;\n}\n";
    const low = lowContrastRules(css);
    expect(low).toHaveLength(1);
    expect(low[0]).toMatchObject({ selector: ".b", line: 3, column: 3 });
    expect(low[0]!.ratio).toBeLessThan(4.5);
  });

  it("laat voldoende contrast, tokens en doorschijnende kleuren met rust", () => {
    const css = [
      ".ok { color: #fff; background: #000; }",
      ".tok { color: var(--ct-fg); background: #111; }",
      ".alfa { color: #333; background: rgba(0, 0, 0, 0.5); }",
      ".grad { color: #333; background: linear-gradient(#000, #111); }",
    ].join("\n");
    expect(lowContrastRules(css)).toEqual([]);
  });

  it("leest één kleur uit de shorthand, rgb() en white/black", () => {
    const css =
      ".x { background: #eee url(a.png) no-repeat; color: white !important; }\n" +
      "@media (min-width: 1px) { .y { color: rgb(20, 20, 20); background-color: black } }";
    expect(lowContrastRules(css).map((item) => item.selector)).toEqual([".x", ".y"]);
  });
});

describe("withContrastWarnings", () => {
  it("voegt waarschuwingen toe zonder de bestaande aan te raken", () => {
    const lint = { errors: [], warnings: [] } as unknown as LintResult;
    const merged = withContrastWarnings(
      lint,
      [{ selector: ".b", ratio: 1.3, line: 2, column: 3 }],
      (item) => `laag ${item.ratio}`,
    );
    expect(merged!.warnings).toEqual([
      { line: 2, column: 3, rule: CONTRAST_RULE, severity: "warning", message: "laag 1.3" },
    ]);
    expect(withContrastWarnings(lint, [], String)).toBe(lint);
  });
});
