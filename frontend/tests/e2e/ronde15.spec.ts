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
