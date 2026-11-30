import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";
import { waitForEditor } from "./support/editor";
import { test as themeTest, uniqueSlug } from "./support/fixtures";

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

/**
 * R6-8: ook de editor en de versiepagina. Monaco zelf (een eigen widget met een verborgen
 * textarea) en de preview-iframe (de pagina van de app) laten we buiten beschouwing.
 */
themeTest("toegankelijk: Editor en Versies", async ({ page, api }) => {
  const slug = uniqueSlug("axe");
  const theme = await api.createTheme({
    name: `E2E axe ${slug.slice(-8)}`,
    slug,
    css: ".a { color: red; }\n",
  });
  await api.publish(theme.id);
  for (const path of [`/editor/${theme.id}`, `/editor/${theme.id}/versions`]) {
    await page.goto(path);
    if (path.endsWith(theme.id)) await waitForEditor(page);
    await expect(page.getByRole("main")).toBeVisible();
    await page.waitForLoadState("networkidle");
    const result = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .exclude(".monaco-editor")
      .exclude("iframe")
      .analyze();
    const serious = result.violations
      .filter((v) => v.impact === "serious" || v.impact === "critical")
      .map((v) => `${path} ${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`);
    expect(serious, serious.join("\n")).toEqual([]);
  }
});

/** R7-7: ook met een open dialoog (focusval, labels, contrast in de overlay). */
async function seriousIn(page: import("@playwright/test").Page, label: string) {
  const result = await new AxeBuilder({ page })
    .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
    .include('[role="dialog"]')
    .analyze();
  return result.violations
    .filter((v) => v.impact === "serious" || v.impact === "critical")
    .map((v) => `${label} ${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`);
}

test("toegankelijk: dialogen Nieuwe host en Nieuw thema", async ({ page }) => {
  const all: string[] = [];
  for (const [path, button, label] of [
    ["/hosts", "+ Nieuwe host", "Nieuwe host"],
    ["/themes", "+ Nieuw", "Nieuw thema"],
  ] as const) {
    await page.goto(path);
    await page.getByRole("button", { name: button, exact: true }).first().click();
    await expect(page.getByRole("dialog")).toBeVisible();
    all.push(...(await seriousIn(page, label)));
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
  }
  expect(all, all.join("\n")).toEqual([]);
});
