import { expect, test } from "./support/fixtures";

/**
 * Snel typen in een zoekveld dat in de adresbalk staat, mag geen letters verliezen (voorheen
 * bleef bij Playwright-tempo alleen de laatste letter over).
 */
for (const [path, label] of [
  ["/hosts", "Hosts zoeken"],
  ["/themes", "Thema's zoeken"],
  ["/services", "Services zoeken"],
  ["/users", "Gebruikers zoeken"],
] as const) {
  test(`snel typen in ${path}`, async ({ page }) => {
    await page.goto(path);
    const search = page.getByLabel(label, { exact: true });
    await search.click();
    await page.keyboard.type("abcdef");
    await expect(search).toHaveValue("abcdef");
    await expect(page).toHaveURL(/q=abcdef/);
  });
}
