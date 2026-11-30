import { waitForEditor } from "./support/editor";
import { expect, test, uniqueSlug } from "./support/fixtures";

/** R11-2 en R11-3: g-sneltoetsen en het ?-venster. */
test("g t naar Thema's en ? toont de sneltoetsen", async ({ page }) => {
  await page.goto("/");
  await page.locator("main").waitFor();
  await page.keyboard.press("g");
  await page.keyboard.press("t");
  await expect(page).toHaveURL(/\/themes$/);
  await page.locator("body").click({ position: { x: 1, y: 1 } });
  await page.keyboard.press("Shift+?");
  const dialog = page.getByRole("dialog", { name: "Sneltoetsen" });
  await expect(dialog).toContainText("g h");
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
});

/** R11-4 en R11-7: kleuren in dit thema en de tellers in de statusbalk. */
test("kleuren in dit thema en stijlregels in de statusbalk", async ({ page, api }) => {
  const slug = uniqueSlug("kleur");
  const theme = await api.createTheme({
    name: `E2E kleuren ${slug.slice(-6)}`,
    slug,
    css: "a, b { color: #ff0000; }\n.c { background: #ff0000; border-color: rgb(0, 0, 255); }\n",
  });
  await page.goto(`/editor/${theme.id}`);
  await waitForEditor(page);
  await expect(page.locator("[data-css-stats]")).toHaveText("2 stijlregels · 3 selectors");

  await page.locator(".monaco-editor .view-lines").click();
  await page.keyboard.press("Control+k");
  await page.keyboard.type("kleuren in dit thema");
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog", { name: "Kleuren in dit thema" });
  const rows = dialog.getByRole("listitem");
  await expect(rows).toHaveCount(2);
  await expect(rows.first()).toContainText("#ff0000");
  await expect(rows.first()).toContainText("2×");
  await rows.nth(1).getByRole("button").first().click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText(/^Rg 2, Kol/)).toBeVisible();
});

/** R11-6: hostnaam kopiëren. */
test("hostnaam met één klik kopiëren", async ({ page, request, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const hostname = `e2e-${Date.now().toString(36)}.example.be`;
  const created = await request.post("/api/v1/hosts", {
    data: { hostname, styles: [], scripts: [], enabled: true, note: null },
  });
  expect(created.status()).toBe(201);
  const host = (await created.json()) as { id: string };
  try {
    await page.goto("/hosts");
    await page.getByLabel("Hosts zoeken").fill(hostname);
    await page.getByRole("button", { name: `Kopieer ${hostname}` }).click();
    await expect(page.getByText(`${hostname} gekopieerd`)).toBeVisible();
  } finally {
    await request.delete(`/api/v1/hosts/${host.id}`);
  }
});

/** R11-8: de 404-pagina heeft knoppen naar de hoofdpagina's. */
test("404-pagina met knoppen", async ({ page }) => {
  await page.goto("/bestaat-niet");
  const nav = page.getByRole("navigation", { name: "Naar een andere pagina" });
  await nav.getByRole("link", { name: /Hosts/ }).click();
  await expect(page).toHaveURL(/\/hosts$/);
});
