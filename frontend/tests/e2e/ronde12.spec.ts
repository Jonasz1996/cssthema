import type { Page } from "@playwright/test";
import { waitForEditor } from "./support/editor";
import { expect, test, uniqueSlug } from "./support/fixtures";

async function command(page: Page, text: string, click = true) {
  if (click) await page.locator(".monaco-editor .view-lines").click();
  await page.keyboard.press("Control+k");
  await page.keyboard.type(text);
  await page.keyboard.press("Enter");
}

/** R12-2, R12-3, R12-6 en R12-8: de nieuwe paletcommando's van de editor. */
test("kleur vervangen, dubbele selectors, onbekende tokens en commentaar", async ({
  page,
  api,
}) => {
  const slug = uniqueSlug("r12");
  const theme = await api.createTheme({
    name: `E2E ronde 12 ${slug.slice(-6)}`,
    slug,
    css: ".x { color: #ff0000; }\n.x { background: #FF0000; border-color: var(--ct-bestaatniet); }\n",
  });
  await page.goto(`/editor/${theme.id}`);
  await waitForEditor(page);

  await command(page, "kleuren in dit thema");
  const colors = page.getByRole("dialog", { name: "Kleuren in dit thema" });
  await colors.getByRole("button", { name: "#ff0000 overal vervangen" }).click();
  await colors.getByLabel("Nieuwe kleur voor #ff0000").fill("#00ff00");
  await colors.getByRole("button", { name: "Vervangen" }).click();
  await expect(page.getByText("#ff0000 → #00ff00 (2×)", { exact: false })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect.poll(async () => (await api.draft(theme.id)).css).toContain("#00ff00");

  await command(page, "dubbele selectors");
  const duplicates = page.getByRole("dialog", { name: "Dubbele selectors" });
  await expect(duplicates).toContainText(".x");
  await duplicates.getByRole("button", { name: "regel 2" }).click();
  await expect(page.getByText(/^Rg 2, Kol/)).toBeVisible();

  await command(page, "onbekende paletvariabelen");
  const unknown = page.getByRole("dialog", { name: "Onbekende paletvariabelen" });
  await expect(unknown).toContainText("--ct-bestaatniet");
  await page.keyboard.press("Escape");

  await page.locator(".monaco-editor .view-lines").click();
  await page.keyboard.press("Control+Home");
  // Zonder klik: die zou de cursor weer naar de lege laatste regel zetten.
  await command(page, "commentaar aan/uit", false);
  await expect.poll(async () => (await api.draft(theme.id)).css).toMatch(/^\/\*/);
});

/** R12-4 en R12-5: filters op Hosts en Thema's staan in de adresbalk. */
test("hosts zonder thema en thema's door mij gewijzigd", async ({ page, api }) => {
  await page.goto("/hosts");
  await page.getByRole("button", { name: /Zonder thema/ }).click();
  await expect(page).toHaveURL(/zonder=1/);

  const slug = uniqueSlug("mijn");
  const theme = await api.createTheme({ name: `E2E mijn ${slug.slice(-6)}`, slug, css: "a{}" });
  await page.goto(`/themes?q=${slug}`);
  await page.getByRole("button", { name: /Door mij gewijzigd/ }).click();
  await expect(page).toHaveURL(/door=ik/);
  await expect(page.getByRole("heading", { level: 3, name: theme.name })).toBeVisible();
});

/** R12-7: laatst geopend op het dashboard. */
test("laatst geopende thema's op het dashboard", async ({ page, api }) => {
  const slug = uniqueSlug("recent");
  const theme = await api.createTheme({ name: `E2E recent ${slug.slice(-6)}`, slug, css: "a{}" });
  await page.goto(`/editor/${theme.id}`);
  await waitForEditor(page);
  await page.goto("/");
  const nav = page.getByRole("navigation", { name: "Laatst geopend" });
  await nav.getByRole("link", { name: new RegExp(theme.name) }).click();
  await expect(page).toHaveURL(new RegExp(`/editor/${theme.id}`));
});
