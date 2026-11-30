import { waitForEditor } from "./support/editor";
import { expect, test, uniqueSlug } from "./support/fixtures";

/** Editor-comfort (D8): Ctrl+K commandopalet, Ctrl+P snel openen, voor/na in de preview. */
test("commandopalet, snel openen en de preview zonder thema", async ({ page, api }) => {
  const slug = uniqueSlug("comfort");
  const other = await api.createTheme({
    name: `E2E ander ${slug.slice(-8)}`,
    slug: `${slug}-ander`,
    css: "",
  });
  const theme = await api.createTheme({
    name: `E2E comfort ${slug.slice(-8)}`,
    slug,
    css: ".btn-primary { color: rgb(1, 2, 3); }\n",
  });
  await page.goto(`/editor/${theme.id}`);
  await waitForEditor(page);
  const button = page.frameLocator("iframe[title]").locator("button.btn-primary").first();
  await expect(button).toHaveCSS("color", "rgb(1, 2, 3)");

  // Ctrl+K vanuit Monaco: "zonder" + Enter zet de preview zonder thema.
  await page.locator(".monaco-editor .view-lines").click();
  await page.keyboard.press("Control+k");
  const palette = page.getByRole("dialog", { name: "Commando's" });
  await expect(palette).toBeVisible();
  await page.keyboard.type("zonder");
  await page.keyboard.press("Enter");
  await expect(palette).toBeHidden();
  await expect(page.getByTestId("preview-bare")).toHaveAttribute("aria-pressed", "true");
  await expect(button).not.toHaveCSS("color", "rgb(1, 2, 3)");
  await page.getByTestId("preview-bare").click();
  await expect(button).toHaveCSS("color", "rgb(1, 2, 3)");

  // Ctrl+P: een ander thema op zijn slug openen.
  await page.keyboard.press("Control+p");
  const quick = page.getByRole("dialog", { name: "Thema openen" });
  await expect(quick).toBeVisible();
  await page.keyboard.type(`${slug}-ander`);
  await expect(quick.getByRole("option", { name: new RegExp(other.name) })).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(new RegExp(`/editor/${other.id}`));
});
