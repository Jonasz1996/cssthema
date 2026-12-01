import { test, expect, uniqueSlug } from "./support/fixtures";
import { waitForEditor } from "./support/editor";
import type { Page } from "@playwright/test";

async function command(page: Page, text: string) {
  await page.keyboard.press("Control+k");
  await page.keyboard.type(text);
  await page.keyboard.press("Enter");
}

/** R14-3: Ctrl+K "Selector kopiëren" kopieert de selector van de regel onder de cursor. */
test("selector van de regel onder de cursor kopiëren", async ({ page, api, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const slug = uniqueSlug("r14");
  const theme = await api.createTheme({
    name: `E2E ronde 14 ${slug.slice(-6)}`,
    slug,
    css: ".kaart > h2 {\n  color: red;\n}\n",
  });
  await page.goto(`/editor/${theme.id}`);
  await waitForEditor(page);

  await page.locator(".monaco-editor .view-lines").getByText("color").click();
  await command(page, "selector kopiëren");
  await expect(page.getByText(".kaart > h2 gekopieerd", { exact: false })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(".kaart > h2");
});

/** R14-7: klik op de !important-teller springt naar de volgende `!important`. */
test("!important-teller springt naar de volgende", async ({ page, api }) => {
  const slug = uniqueSlug("r14imp");
  const theme = await api.createTheme({
    name: `E2E important ${slug.slice(-6)}`,
    slug,
    css: "a {\n  color: red !important;\n}\nb {\n  top: 0 !important;\n}\n",
  });
  await page.goto(`/editor/${theme.id}`);
  await waitForEditor(page);

  const counter = page.getByRole("button", { name: /2 × !important/ });
  await counter.click();
  await expect(page.getByText("Rg 2, Kol 14")).toBeVisible();
  await counter.click();
  await expect(page.getByText("Rg 5, Kol 10")).toBeVisible();
  await counter.click();
  await expect(page.getByText("Rg 2, Kol 14")).toBeVisible();
});
