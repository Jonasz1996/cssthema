import { expect, test } from "./support/fixtures";

/** Paletten (D8): een ingebouwd palet dupliceren, de kopie bewerken en weer verwijderen. */
test("palet dupliceren, bewerken en verwijderen", async ({ page }) => {
  await page.goto("/palettes");
  await page.getByTestId("palette-duplicate").click();
  const editor = page.locator("[data-palette-editor]");
  await expect(editor).toBeVisible();

  const name = `E2E palet ${Date.now().toString(36)}`;
  await editor.getByLabel("Naam", { exact: true }).fill(name);
  await editor.getByLabel("Waarde van --ct-bg").fill("#123456");
  await editor.getByRole("button", { name: "+ Token" }).click();
  const names = editor.getByLabel("Naam van het token");
  await names.last().fill("Fout");
  await expect(editor.getByRole("alert")).toContainText("Ongeldige tokennaam");
  await expect(editor.getByRole("button", { name: "Opslaan" })).toBeDisabled();
  await names.last().fill("extra-accent");
  await editor.getByLabel("Waarde van --ct-extra-accent").fill("rgb(1, 2, 3)");
  await editor.getByRole("button", { name: "Opslaan" }).click();
  await expect(page.getByText(`Palet ${name} opgeslagen`)).toBeVisible();

  const detail = page.locator("[data-palette-detail]");
  await expect(detail.getByRole("heading", { level: 2 })).toHaveText(name);
  await expect(detail.locator("[data-palette-css]")).toContainText("--ct-bg: #123456");
  await expect(detail.locator("[data-palette-css]")).toContainText("--ct-extra-accent");

  await page.getByTestId("palette-delete").click();
  await page.getByRole("dialog").getByRole("button", { name: "Verwijderen" }).click();
  await expect(page.getByText(`Palet ${name} verwijderd`)).toBeVisible();
  await expect(page.getByRole("navigation").getByText(name)).toHaveCount(0);
});
