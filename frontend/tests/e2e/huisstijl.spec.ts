import { expect, test } from "./support/fixtures";

/**
 * "Huisstijl op alle hosts" (Hosts): het venster opent met een droge run, wisselt naar
 * "weghalen" (ook een droge run) en terug, en sluiten zonder Toepassen verandert niets aan de
 * koppelingen. Toepassen zelf zit in de integratietests van de backend: hier zou het de
 * koppelingen van de andere e2e-tests raken.
 */
test("huisstijl: droge run, weghalen-modus en annuleren veranderen niets", async ({
  page,
  request,
}) => {
  const before = await (await request.get("/api/v1/hosts")).json();

  await page.goto("/hosts");
  await page.getByRole("button", { name: "Huisstijl op alle hosts" }).click();

  const dialog = page.getByRole("dialog", { name: "Huisstijl op alle hosts" });
  await expect(dialog).toBeVisible();
  await expect(
    dialog.getByText(/\d+ nieuw, \d+ aangepast, \d+ al goed, \d+ overgeslagen/),
  ).toBeVisible();
  await expect(dialog.getByRole("alert")).toHaveCount(0);

  // Alles tonen: ook overgeslagen hosts komen in de lijst.
  await dialog.getByLabel("Toon ook de hosts die al goed staan of overgeslagen worden").check();

  // Naar weghalen en terug: telkens een nieuwe droge run, nog altijd niets toegepast.
  await dialog.getByRole("button", { name: "Huisstijl weer weghalen…" }).click();
  const remove = page.getByRole("dialog", { name: "Huisstijl weghalen" });
  await expect(remove).toBeVisible();
  await expect(
    remove.getByText(/\d+ nieuw, \d+ aangepast, \d+ al goed, \d+ overgeslagen/),
  ).toBeVisible();
  await remove.getByRole("button", { name: "← Terug naar huisstijl zetten" }).click();
  await expect(dialog).toBeVisible();

  await dialog.getByRole("button", { name: "Annuleren" }).click();
  await expect(dialog).toHaveCount(0);

  const after = await (await request.get("/api/v1/hosts")).json();
  expect(after).toEqual(before);
});
