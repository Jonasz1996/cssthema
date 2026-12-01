import type { Page } from "@playwright/test";
import { waitForEditor } from "./support/editor";
import { expect, test, uniqueSlug } from "./support/fixtures";

async function command(page: Page, text: string) {
  await page.keyboard.press("Control+k");
  await page.keyboard.type(text);
  await page.keyboard.press("Enter");
}

/** R15-4: Ctrl+K "Naar selector…" filtert de stijlregels en springt naar de gekozen regel. */
test("naar een selector springen", async ({ page, api }) => {
  const slug = uniqueSlug("r15sel");
  const theme = await api.createTheme({
    name: `E2E selector ${slug.slice(-6)}`,
    slug,
    css: ".kaart > h2 {\n  color: red;\n}\n@media (max-width: 600px) {\n  .menu a { top: 0; }\n}\n",
  });
  await page.goto(`/editor/${theme.id}`);
  await waitForEditor(page);
  await page.locator(".monaco-editor .view-lines").click();

  await command(page, "naar selector");
  const dialog = page.getByRole("dialog", { name: "Naar selector…" });
  await expect(dialog).toContainText("2 stijlregels");
  await dialog.getByRole("textbox", { name: "Selector zoeken" }).fill("menu");
  await page.keyboard.press("Enter");
  await expect(dialog).toBeHidden();
  await expect(page.getByText("Rg 5, Kol 3")).toBeVisible();
});

/** R15-5: de statusbalk toont "live vN, … geleden" en opent Versies. */
test("statusbalk toont de live versie", async ({ page, api }) => {
  const slug = uniqueSlug("r15live");
  const theme = await api.createTheme({
    name: `E2E live ${slug.slice(-6)}`,
    slug,
    css: "body { color: red; }\n",
  });
  await page.goto(`/editor/${theme.id}`);
  await waitForEditor(page);
  await expect(page.locator("[data-live-version]")).toHaveText("nog niet live");

  await api.publish(theme.id);
  await page.reload();
  await waitForEditor(page);
  const live = page.getByRole("button", { name: /^live v1, / });
  await expect(live).toBeVisible();
  await live.click();
  await expect(page).toHaveURL(new RegExp(`/editor/${theme.id}/versions`));
});

/** R15-6: het menu ⋯ van een themakaart kopieert de slug. */
test("slug kopiëren vanuit de themakaart", async ({ page, api, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const slug = uniqueSlug("r15slug");
  const name = `E2E slug ${slug.slice(-6)}`;
  await api.createTheme({ name, slug, css: "body { color: red; }\n" });
  await page.goto(`/themes?q=${slug}`);
  const card = page.locator(`[data-theme-card="${slug}"]`);
  await card.getByRole("button", { name: `Acties voor ${name}` }).click();
  await page.getByRole("menuitem", { name: /Slug kopiëren/ }).click();
  await expect(page.getByText(`Slug gekopieerd: ${slug}`)).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(slug);
});

/** R15-7: Ctrl+K "Palet-tokens kopiëren (:root)" zet de tokens op het klembord. */
test("palet-tokens kopiëren vanuit de editor", async ({ page, api, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const slug = uniqueSlug("r15pal");
  const theme = await api.createTheme({
    name: `E2E palet ${slug.slice(-6)}`,
    slug,
    css: "body { color: var(--ct-fg); }\n",
  });
  await page.goto(`/editor/${theme.id}`);
  await waitForEditor(page);
  await page.locator(".monaco-editor .view-lines").click();
  await command(page, "palet-tokens kopi");
  await expect(page.getByText(/gekopieerd als :root/)).toBeVisible();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied).toMatch(/^:root \{\n {2}--ct-bg: /);
  expect(copied).toContain("--ct-accent:");
});
