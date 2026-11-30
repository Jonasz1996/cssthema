import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

/**
 * R3-8: toegankelijkheid (axe-core) op de hoofdpagina's. Alleen ernstige en kritieke fouten
 * tegen WCAG 2.1 A/AA maken de test rood; elke fout noemt de regel en het element.
 */
const PAGES: [string, string][] = [
  ["/", "Dashboard"],
  ["/themes", "Thema's"],
  ["/services", "Services"],
  ["/hosts", "Hosts"],
  ["/palettes", "Paletten"],
  ["/import", "Import"],
  ["/settings", "Beheer"],
];

for (const [path, name] of PAGES) {
  test(`toegankelijk: ${name}`, async ({ page }) => {
    await page.goto(path);
    await expect(page.getByRole("main")).toBeVisible();
    await page.waitForLoadState("networkidle");
    const result = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .analyze();
    const serious = result.violations
      .filter((v) => v.impact === "serious" || v.impact === "critical")
      .map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`);
    expect(serious, serious.join("\n")).toEqual([]);
  });
}
