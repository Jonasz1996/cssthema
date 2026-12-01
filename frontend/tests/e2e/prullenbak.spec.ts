import { expect, test, uniqueSlug } from "./support/fixtures";

/** R6-2: een selectie thema's in één keer naar de prullenbak, en er één terughalen. */
test("thema's in bulk naar de prullenbak", async ({ page, api }) => {
  const marker = uniqueSlug("bulkrm");
  for (const suffix of ["a", "b"]) {
    await api.createTheme({ name: `E2E ${marker} ${suffix}`, slug: `${marker}-${suffix}` });
  }
  await page.goto(`/themes?q=${marker}`);
  await expect(page.locator("[data-theme-card]")).toHaveCount(2);

  await page.getByRole("button", { name: "☑ Selecteren" }).click();
  await page.getByRole("button", { name: "Alle zichtbare", exact: true }).click();
  await expect(page.getByText("2 geselecteerd")).toBeVisible();
  await page.getByRole("button", { name: "Naar de prullenbak" }).click();
  const dialog = page.getByRole("dialog", { name: "2 thema's naar de prullenbak?" });
  await dialog.getByRole("button", { name: "Naar de prullenbak" }).click();
  await expect(page.getByText("2 thema's in de prullenbak")).toBeVisible();
  await expect(page.locator("[data-theme-card]")).toHaveCount(0);

  await page.goto(`/themes?q=${marker}&status=deleted`);
  await expect(page.locator("[data-theme-card]")).toHaveCount(2);
  await page.getByRole("button", { name: `E2E ${marker} a herstellen` }).click();
  // Eerst wachten tot het herstellen klaar is; anders breekt de navigatie de request af.
  await expect(page.getByText(`E2E ${marker} a hersteld.`)).toBeVisible();
  await page.goto(`/themes?q=${marker}`);
  await expect(page.locator("[data-theme-card]")).toHaveCount(1);
});
