import { readFile } from "node:fs/promises";
import { waitForEditor } from "./support/editor";
import { expect, test, uniqueSlug } from "./support/fixtures";

/** R10-3: thema's sorteren op grootte, grootste eerst. */
test("thema's sorteren op grootte", async ({ page, api }) => {
  const slug = uniqueSlug("maat");
  const small = await api.createTheme({ name: `E2E klein ${slug.slice(-6)}`, slug, css: "a{}" });
  const big = await api.createTheme({
    name: `E2E groot ${slug.slice(-6)}`,
    slug: `${slug}-groot`,
    css: "a { color: red; }\n".repeat(200),
  });
  await page.goto(`/themes?q=${slug}`);
  await page.getByLabel("Sorteren").selectOption("-size");
  await expect(page).toHaveURL(/sort=-size/);
  const cards = page.getByRole("heading", { level: 3 });
  await expect(cards.first()).toHaveText(big.name);
  await expect(cards.nth(1)).toHaveText(small.name);
});

/** R10-4: services als CSV (slaat over in een lege database; clusterforge.spec maakt er een aan). */
test("services als CSV", async ({ page }) => {
  await page.goto("/services");
  await page.locator("[data-services-empty], main ul[aria-label]").first().waitFor();
  const button = page.getByRole("button", { name: /CSV \(\d+\)/ });
  test.skip((await button.count()) === 0, "geen diensten in deze database");
  const [download] = await Promise.all([page.waitForEvent("download"), button.click()]);
  expect(download.suggestedFilename()).toMatch(/^cssthema-services-/);
  const text = (await readFile(await download.path())).toString("utf8").replace(/^\uFEFF/, "");
  expect(text.split("\r\n")[0]).toBe(
    "naam;slug;hostnaam;adres;paginas;van_clusterforge;app;pagina_veranderd",
  );
});

/** R10-5: gebruikers sorteren staat in de adresbalk. */
test("gebruikers sorteren", async ({ page }) => {
  await page.goto("/users");
  await page.getByLabel("Sorteren").selectOption("rol");
  await expect(page).toHaveURL(/sort=rol/);
  await expect(page.getByRole("table", { name: "Gebruikers" })).toBeVisible();
});

/** R10-6 en R10-7: een key hernoemen en het logboek op periode filteren. */
test("API-key hernoemen en logboek op periode", async ({ page }) => {
  const name = uniqueSlug("hernoem");
  await page.goto("/settings");
  await page.getByLabel("Naam").fill(name);
  await page.getByRole("button", { name: "Key maken" }).click();
  await expect(page.getByTestId("api-key-secret")).toBeVisible();

  await page.getByRole("button", { name: `${name} hernoemen` }).click();
  await page.getByLabel(`Nieuwe naam voor ${name}`).fill(`${name}-nieuw`);
  await page.getByRole("button", { name: "Bewaren" }).click();
  await expect(page.getByRole("row").filter({ hasText: `${name}-nieuw` })).toBeVisible();

  const today = new Date().toISOString().slice(0, 10);
  await page.locator("summary", { hasText: "Logboek" }).click();
  await page.getByLabel("Vanaf").fill(today);
  await expect(page).toHaveURL(new RegExp(`audit_van=${today}`));
  await expect(page.getByRole("table", { name: "Logboek" })).toContainText("api_key.rename");
  await page.getByLabel("Vanaf").fill("2099-01-01");
  await expect(page.getByRole("table", { name: "Logboek" })).not.toContainText("api_key.rename");
});

/** R10-2 en R10-8: minimap en lettergrootte via het commandopalet. */
test("minimap en lettergrootte via Ctrl+K", async ({ page, api }) => {
  const slug = uniqueSlug("letters");
  const theme = await api.createTheme({ name: `E2E letters ${slug.slice(-6)}`, slug, css: "a{}" });
  await page.goto(`/editor/${theme.id}`);
  await waitForEditor(page);
  await expect(page.locator(".monaco-editor .minimap")).toBeVisible();

  const run = async (text: string) => {
    await page.locator(".monaco-editor .view-lines").click();
    await page.keyboard.press("Control+k");
    await page.keyboard.type(text);
    await page.keyboard.press("Enter");
  };
  await run("minimap verbergen");
  await expect(page.locator(".monaco-editor .minimap")).toBeHidden();

  const fontSize = () =>
    page.locator(".monaco-editor .view-lines").evaluate((el) => getComputedStyle(el).fontSize);
  const before = parseFloat(await fontSize());
  await run("letters groter");
  await expect.poll(async () => parseFloat(await fontSize())).toBeGreaterThan(before);

  await page.reload();
  await waitForEditor(page);
  await expect(page.locator(".monaco-editor .minimap")).toBeHidden();
  await expect.poll(async () => parseFloat(await fontSize())).toBeGreaterThan(before);
  await run("minimap tonen");
  await run("lettergrootte standaard");
  await expect.poll(async () => parseFloat(await fontSize())).toBe(before);
});
