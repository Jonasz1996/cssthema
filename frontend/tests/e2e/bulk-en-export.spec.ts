import { expect, test, uniqueSlug } from "./support/fixtures";

/**
 * Backlog B11: drafts in bulk publiceren (#61, met selectie zodat andere thema's niet geraakt
 * worden) en alle thema's exporteren (B13, #76).
 */
test("drafts in bulk publiceren op een selectie", async ({ page, api }) => {
  const prefix = uniqueSlug("bulk");
  const themes = [];
  for (const n of [1, 2]) {
    const slug = `${prefix}-${n}`;
    const theme = await api.createTheme({ name: `E2E bulk ${n} ${slug.slice(-6)}`, slug });
    await api.putDraft(theme.id, `body { color: #00000${n}; }\n`);
    themes.push(await api.theme(theme.id));
  }
  expect(themes.every((theme) => theme.draft_dirty)).toBe(true);

  await page.goto(`/themes?q=${prefix}`);
  for (const theme of themes) {
    await expect(page.locator(`[data-theme-card="${theme.slug}"]`)).toBeVisible();
  }
  await page.getByRole("button", { name: "Selecteren" }).click();
  await page.getByRole("button", { name: "Alle zichtbare drafts" }).click();
  await expect(page.getByText("2 geselecteerd")).toBeVisible();
  await page.getByRole("button", { name: "Bulk-actie op selectie" }).click();

  const dialog = page.getByRole("dialog", { name: "Drafts in bulk publiceren of opruimen" });
  await expect(dialog.getByText("2 thema's worden gepubliceerd.")).toBeVisible();
  await dialog.getByRole("button", { name: "⬆ 2 thema's publiceren" }).click();
  await expect(dialog.getByText("Klaar")).toBeVisible();

  for (const theme of themes) {
    const after = await api.theme(theme.id);
    expect(after.published_version?.version_number).toBe(1);
    expect(after.draft_dirty).toBe(false);
  }
});

test("alle thema's exporteren als één zip", async ({ page, api }) => {
  const slug = uniqueSlug("alles");
  const theme = await api.createTheme({ name: `E2E alles ${slug.slice(-6)}`, slug });
  await api.publish(theme.id);

  await page.goto("/themes");
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Alles exporteren" }).click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/^cssthema-alle-themas-\d{8}-\d{4}\.zip$/);
  const path = await file.path();
  const { readFile } = await import("node:fs/promises");
  const bytes = await readFile(path);
  // Zip-handtekening en de bundel van ons thema in de inhoudsopgave.
  expect(bytes.subarray(0, 2).toString()).toBe("PK");
  expect(bytes.includes(Buffer.from(`${slug}.cssthema.zip`))).toBe(true);
});
