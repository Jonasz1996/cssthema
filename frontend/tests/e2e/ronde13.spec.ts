import type { Page } from "@playwright/test";
import { waitForEditor } from "./support/editor";
import { expect, test, uniqueSlug } from "./support/fixtures";

async function command(page: Page, text: string) {
  await page.locator(".monaco-editor .view-lines").click();
  await page.keyboard.press("Control+k");
  await page.keyboard.type(text);
  await page.keyboard.press("Enter");
}

/** R13-2, R13-5 en R13-7: lege regels opruimen, fallback-staal en CSS kopiëren. */
test("lege regels opruimen, fallback en CSS kopiëren", async ({ page, api, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const slug = uniqueSlug("r13");
  const theme = await api.createTheme({
    name: `E2E ronde 13 ${slug.slice(-6)}`,
    slug,
    css: "a { color: var(--ct-weg, #ff8800); }\n.leeg { }\n@media print { .x { } }\n",
  });
  await page.goto(`/editor/${theme.id}`);
  await waitForEditor(page);

  await command(page, "onbekende paletvariabelen");
  const unknown = page.getByRole("dialog", { name: "Onbekende paletvariabelen" });
  await expect(unknown).toContainText("#ff8800");
  await page.keyboard.press("Escape");

  await command(page, "lege stijlregels opruimen");
  await expect(page.getByText("3 lege stijlregels weg", { exact: false })).toBeVisible();
  await expect.poll(async () => (await api.draft(theme.id)).css).not.toContain(".leeg");

  await command(page, "css kopiëren");
  await expect(page.getByText("CSS gekopieerd", { exact: false })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toContain("--ct-weg");
});

/** R13-4, R13-6 en R13-8 (R13-3 zit in de unit-test van ThemesPage). */
test("hosts sorteren, laatst geopend wissen en gebruikers", async ({ page, api, request }) => {
  // Eén eigen host, zodat de tabel (en dus de sorteerknop) er ook op een lege database is.
  const host = await request.post("/api/v1/hosts", {
    data: {
      hostname: `e2e-sort-${Date.now().toString(36)}.example.be`,
      styles: [],
      scripts: [],
      enabled: true,
      note: null,
    },
  });
  expect(host.status()).toBe(201);
  const hostId = ((await host.json()) as { id: string }).id;
  const slug = uniqueSlug("tag13");
  const theme = await api.createTheme({ name: `E2E tag ${slug.slice(-6)}`, slug, css: "a{}" });
  await page.goto(`/editor/${theme.id}`);
  await waitForEditor(page);

  await page.goto("/");
  const nav = page.getByRole("navigation", { name: "Laatst geopend" });
  await nav.getByRole("button", { name: "Laatst geopend wissen" }).click();
  await expect(nav).toBeHidden();

  await page.goto("/hosts");
  const header = page.getByRole("columnheader", { name: "Thema's" });
  await header.getByRole("button").click();
  await expect(header).toHaveAttribute("aria-sort", "ascending");

  await request.delete(`/api/v1/hosts/${hostId}`);

  await page.goto("/users");
  const users = page.getByRole("table", { name: "Gebruikers" });
  await expect(users).toBeVisible();
  // Op een verse databank (CI) heeft nog niemand aangemeld: dan is er geen tijd om te tonen.
  // Wel een aanmelding: relatief ("3 dagen geleden"), de volledige datum als tooltip.
  const times = users.locator("time");
  if ((await times.count()) > 0) {
    await expect(times.first()).toHaveText(/geleden|zojuist|nu/);
    await expect(times.first()).toHaveAttribute("title", /\d/);
  }
});
