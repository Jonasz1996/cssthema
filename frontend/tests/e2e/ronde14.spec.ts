import { test, expect, uniqueSlug } from "./support/fixtures";
import { waitForEditor } from "./support/editor";
import type { Page } from "@playwright/test";

async function command(page: Page, text: string) {
  await page.keyboard.press("Control+k");
  await page.keyboard.type(text);
  await page.keyboard.press("Enter");
}

/** R14-3: Ctrl+K "Selector kopiëren" kopieert de selector van de regel onder de cursor. */
test("selector van de regel onder de cursor kopiëren", async ({ page, api, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const slug = uniqueSlug("r14");
  const theme = await api.createTheme({
    name: `E2E ronde 14 ${slug.slice(-6)}`,
    slug,
    css: ".kaart > h2 {\n  color: red;\n}\n",
  });
  await page.goto(`/editor/${theme.id}`);
  await waitForEditor(page);

  await page.locator(".monaco-editor .view-lines").getByText("color").click();
  await command(page, "selector kopiëren");
  await expect(page.getByText(".kaart > h2 gekopieerd", { exact: false })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(".kaart > h2");
});

/** R14-7: klik op de !important-teller springt naar de volgende `!important`. */
test("!important-teller springt naar de volgende", async ({ page, api }) => {
  const slug = uniqueSlug("r14imp");
  const theme = await api.createTheme({
    name: `E2E important ${slug.slice(-6)}`,
    slug,
    css: "a {\n  color: red !important;\n}\nb {\n  top: 0 !important;\n}\n",
  });
  await page.goto(`/editor/${theme.id}`);
  await waitForEditor(page);

  const counter = page.getByRole("button", { name: /2 × !important/ });
  await counter.click();
  await expect(page.getByText("Rg 2, Kol 14")).toBeVisible();
  await counter.click();
  await expect(page.getByText("Rg 5, Kol 10")).toBeVisible();
  await counter.click();
  await expect(page.getByText("Rg 2, Kol 14")).toBeVisible();
});

/** R14-5: de CSS van een versie kopiëren (R14-2 zit in de unit-test van ThemesPage). */
test("CSS van een versie kopiëren", async ({ page, api, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const slug = uniqueSlug("r14v");
  const theme = await api.createTheme({ name: `E2E versie ${slug.slice(-6)}`, slug, css: "a{}" });
  await api.putDraft(theme.id, ".v1 { color: red; }\n");
  await api.publish(theme.id);
  await page.goto(`/editor/${theme.id}/versions`);
  await page.getByRole("button", { name: "⧉ CSS van v1 kopiëren" }).click();
  await expect(page.getByText("CSS van v1 gekopieerd.")).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(".v1 { color: red; }\n");
});

/** R14-6: hostnamen uit de gefilterde lijst kopiëren, één per regel. */
test("hostnamen van de gefilterde lijst kopiëren", async ({ page, request, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const stamp = Date.now().toString(36);
  const names = [`e2e-a-${stamp}.example.be`, `e2e-b-${stamp}.example.be`];
  const ids: string[] = [];
  for (const hostname of names) {
    const created = await request.post("/api/v1/hosts", {
      data: { hostname, styles: [], scripts: [], enabled: true, note: null },
    });
    expect(created.status()).toBe(201);
    ids.push(((await created.json()) as { id: string }).id);
  }
  try {
    await page.goto("/hosts");
    await page.getByLabel("Hosts zoeken").fill(stamp);
    await page.getByRole("button", { name: "⧉ Hostnamen kopiëren (2)" }).click();
    await expect(page.getByText("2 hostnamen gekopieerd.")).toBeVisible();
    const copied = await page.evaluate(() => navigator.clipboard.readText());
    expect(copied.split("\n").sort()).toEqual(names);
  } finally {
    for (const id of ids) await request.delete(`/api/v1/hosts/${id}`);
  }
});

/** R14-4: het statusfilter "Draft ligt al een week" bestaat en staat in de URL. */
test("statusfilter voor drafts die al een week liggen", async ({ page }) => {
  await page.goto("/themes?status=stale");
  await expect(page.getByRole("combobox", { name: /Status/ })).toHaveValue("stale");
});

/** S3: met Authentik erbij staan beide aanmeldwegen meteen op het loginscherm. */
test("loginscherm toont Authentik en het lokale formulier samen", async ({ page }) => {
  await page.route("**/api/v1/auth/me", (route) =>
    route.fulfill({
      json: {
        mode: "lokaal",
        user: null,
        must_change_password: false,
        mfa_setup_required: false,
        sso_available: true,
        sso_linked: false,
        local_login: false,
      },
    }),
  );
  await page.goto("/");
  await expect(page.getByRole("button", { name: "Aanmelden met Authentik" })).toBeVisible();
  const form = page.getByRole("form", { name: "Lokaal aanmelden" });
  await expect(form.getByLabel("E-mailadres")).toBeVisible();
  await expect(form.getByRole("button", { name: "Aanmelden" })).toBeVisible();
});
