import { readFile } from "node:fs/promises";
import { waitForEditor } from "./support/editor";
import { expect, test, uniqueSlug } from "./support/fixtures";

async function csvLines(download: Promise<import("@playwright/test").Download>) {
  const file = await download;
  const text = (await readFile(await file.path())).toString("utf8").replace(/^\uFEFF/, "");
  return { name: file.suggestedFilename(), lines: text.trimEnd().split("\r\n") };
}

/** R9-2: `/` zet de cursor in het zoekveld; in een ander veld blijft het een gewone slash. */
test("sneltoets / naar het zoekveld", async ({ page }) => {
  await page.goto("/hosts");
  const search = page.getByLabel("Hosts zoeken");
  await expect(search).toBeVisible();
  await page.locator("h1").first().click();
  await page.keyboard.press("/");
  await expect(search).toBeFocused();
  await expect(search).toHaveValue("");
  await page.keyboard.type("a/b");
  await expect(search).toHaveValue("a/b");
});

/** R9-3 en R9-4: thema's en gebruikers als CSV. */
test("thema's en gebruikers als CSV", async ({ page, api }) => {
  const slug = uniqueSlug("csvthema");
  await api.createTheme({ name: `E2E csv ${slug.slice(-8)}`, slug, css: "a{}" });

  await page.goto(`/themes?q=${slug}`);
  const themes = await csvLines(
    Promise.all([
      page.waitForEvent("download"),
      page.getByRole("button", { name: /CSV \(1\)/ }).click(),
    ]).then(([download]) => download),
  );
  expect(themes.name).toMatch(/^cssthema-themas-\d{4}-\d{2}-\d{2}\.csv$/);
  expect(themes.lines[0]).toContain("naam;slug;status;tags");
  expect(themes.lines).toHaveLength(2);
  expect(themes.lines[1]).toContain(`;${slug};`);

  await page.goto("/users");
  const users = await csvLines(
    Promise.all([
      page.waitForEvent("download"),
      page.getByRole("button", { name: /CSV \(\d+\)/ }).click(),
    ]).then(([download]) => download),
  );
  expect(users.name).toMatch(/^cssthema-gebruikers-/);
  expect(users.lines[0]).toBe(
    "naam;email;rol;bron;rol_uit_groepen;actief;mfa;authentik_gekoppeld;laatst_aangemeld",
  );
  expect(users.lines.length).toBeGreaterThanOrEqual(2);
});

/** R9-5: paletten zoeken. */
test("paletten zoeken", async ({ page }) => {
  await page.goto("/palettes");
  const nav = page.getByRole("navigation", { name: "Paletten" });
  const search = page.getByLabel("Paletten zoeken");
  await search.fill("zzz-bestaat-niet");
  await expect(page.getByText("Geen paletten gevonden.")).toBeVisible();
  await expect(nav.getByRole("link")).toHaveCount(0);
  await search.fill("");
  await expect(nav.getByRole("link").first()).toBeVisible();
});

/** R9-8: "Ga naar regel" via het commandopalet. */
test("ga naar regel via Ctrl+K", async ({ page, api }) => {
  const slug = uniqueSlug("regel");
  const css = Array.from({ length: 30 }, (_, i) => `.r${i + 1} { color: red; }`).join("\n");
  const theme = await api.createTheme({ name: `E2E regel ${slug.slice(-8)}`, slug, css });
  await page.goto(`/editor/${theme.id}`);
  await waitForEditor(page);
  await page.locator(".monaco-editor .view-lines").click();
  await page.keyboard.press("Control+k");
  await page.keyboard.type("ga naar regel");
  await page.keyboard.press("Enter");
  const goTo = page.getByRole("textbox", { name: /Go to line/ });
  await expect(goTo).toBeFocused();
  // Typen zoals een mens: het eerste cijfer mag niet verloren gaan (Ctrl+K was een akkoord in Monaco).
  await page.keyboard.type("25", { delay: 50 });
  await expect(page.getByText(/go to line 25/)).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(goTo).toBeHidden();
  await expect(page.getByText(/^Rg 25, Kol \d+$/)).toBeVisible();
});
