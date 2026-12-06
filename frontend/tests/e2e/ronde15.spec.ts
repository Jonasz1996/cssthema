import type { Page } from "@playwright/test";
import { makeZip } from "../../src/features/import/testing";
import { waitForEditor } from "./support/editor";
import { expect, test, uniqueSlug } from "./support/fixtures";

async function command(page: Page, text: string) {
  await page.keyboard.press("Control+k");
  await page.keyboard.type(text);
  await page.keyboard.press("Enter");
}

/** R15-4: Ctrl+K "Naar selector…" filtert de stijlregels en springt naar de gekozen regel. */
test("naar een selector springen", async ({ page, api }) => {
  const slug = uniqueSlug("r15sel");
  const theme = await api.createTheme({
    name: `E2E selector ${slug.slice(-6)}`,
    slug,
    css: ".kaart > h2 {\n  color: red;\n}\n@media (max-width: 600px) {\n  .menu a { top: 0; }\n}\n",
  });
  await page.goto(`/editor/${theme.id}`);
  await waitForEditor(page);
  await page.locator(".monaco-editor .view-lines").click();

  await command(page, "naar selector");
  const dialog = page.getByRole("dialog", { name: "Naar selector…" });
  await expect(dialog).toContainText("2 stijlregels");
  await dialog.getByRole("textbox", { name: "Selector zoeken" }).fill("menu");
  await page.keyboard.press("Enter");
  await expect(dialog).toBeHidden();
  await expect(page.getByText("Rg 5, Kol 3")).toBeVisible();
});

/** R15-5: de statusbalk toont "live vN, … geleden" en opent Versies. */
test("statusbalk toont de live versie", async ({ page, api }) => {
  const slug = uniqueSlug("r15live");
  const theme = await api.createTheme({
    name: `E2E live ${slug.slice(-6)}`,
    slug,
    css: "body { color: red; }\n",
  });
  await page.goto(`/editor/${theme.id}`);
  await waitForEditor(page);
  await expect(page.locator("[data-live-version]")).toHaveText("nog niet live");

  await api.publish(theme.id);
  await page.reload();
  await waitForEditor(page);
  const live = page.getByRole("button", { name: /^live v1, / });
  await expect(live).toBeVisible();
  await live.click();
  await expect(page).toHaveURL(new RegExp(`/editor/${theme.id}/versions`));
});

/** R15-6: het menu ⋯ van een themakaart kopieert de slug. */
test("slug kopiëren vanuit de themakaart", async ({ page, api, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const slug = uniqueSlug("r15slug");
  const name = `E2E slug ${slug.slice(-6)}`;
  await api.createTheme({ name, slug, css: "body { color: red; }\n" });
  await page.goto(`/themes?q=${slug}`);
  const card = page.locator(`[data-theme-card="${slug}"]`);
  await card.getByRole("button", { name: `Acties voor ${name}` }).click();
  await page.getByRole("menuitem", { name: /Slug kopiëren/ }).click();
  await expect(page.getByText(`Slug gekopieerd: ${slug}`)).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(slug);
});

/** R15-7: Ctrl+K "Palet-tokens kopiëren (:root)" zet de tokens op het klembord. */
test("palet-tokens kopiëren vanuit de editor", async ({ page, api, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const slug = uniqueSlug("r15pal");
  const theme = await api.createTheme({
    name: `E2E palet ${slug.slice(-6)}`,
    slug,
    css: "body { color: var(--ct-fg); }\n",
  });
  await page.goto(`/editor/${theme.id}`);
  await waitForEditor(page);
  await page.locator(".monaco-editor .view-lines").click();
  await command(page, "palet-tokens kopi");
  await expect(page.getByText(/gekopieerd als :root/)).toBeVisible();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied).toMatch(/^:root \{\n {2}--ct-bg: /);
  expect(copied).toContain("--ct-accent:");
});

/** R15-8: Services sorteren op "Langst niet bijgewerkt": de oudste snapshot eerst. */
test("services sorteren op langst niet bijgewerkt", async ({ page }) => {
  const stamp = Date.now().toString(36);
  const hosts = [`e2e-oud-${stamp}.example.be`, `e2e-nieuw-${stamp}.example.be`];
  const zip = Buffer.from(
    await makeZip([{ name: "index.html", data: "<!DOCTYPE html><title>x</title><p>x</p>" }]),
  );
  for (const hostname of hosts) {
    const response = await page.request.post("/api/v1/agent-snapshots", {
      multipart: {
        file: { name: "index.zip", mimeType: "application/zip", buffer: zip },
        hostname,
        app: "e2e",
        app_version: "1",
        node: "node1",
      },
    });
    expect(response.status(), await response.text()).toBe(200);
    // Opnametijden op de seconde: de tweede is duidelijk nieuwer.
    await page.waitForTimeout(1100);
  }
  try {
    await page.goto(`/services?q=${stamp}&sort=changed`);
    await expect(page.getByRole("article").first()).toContainText(hosts[1]!);
    await page.getByTestId("services-sort").selectOption("stale");
    await expect(page).toHaveURL(/sort=stale/);
    await expect(page.getByRole("article").first()).toContainText(hosts[0]!);
  } finally {
    const services = (await (await page.request.get("/api/v1/services")).json()) as {
      id: string;
      hostname: string;
    }[];
    for (const service of services.filter((item) => hosts.includes(item.hostname)))
      await page.request.delete(`/api/v1/services/${service.id}`);
  }
});

/** R15-9: snelfilter "Aanmeldingen" in het logboek zet `?audit=account.`. */
test("logboek: snelfilter Aanmeldingen", async ({ page }) => {
  await page.goto("/settings?audit=theme.");
  const quick = page.getByRole("group", { name: "Snelfilters" });
  await expect(quick.getByRole("button", { name: "Thema's" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await quick.getByRole("button", { name: "Aanmeldingen" }).click();
  await expect(page).toHaveURL(/audit=account\./);
  await expect(page.getByRole("searchbox", { name: "Audit log filteren op actie" })).toHaveValue(
    "account.",
  );
  const table = page.getByRole("table", { name: "Logboek" });
  // Alleen account.*-acties (op een verse database kan de lijst ook leeg zijn).
  await expect(table).not.toContainText("theme.");
  for (const cell of await table.locator("td code").allTextContents())
    expect(cell.startsWith("account.")).toBe(true);
  await quick.getByRole("button", { name: "Aanmeldingen" }).click();
  await expect(page).not.toHaveURL(/audit=account/);
});

/** R15-10: `j`/`k` kiezen in Versies de volgende/vorige versie. */
test("versies doorlopen met j en k", async ({ page, api }) => {
  const slug = uniqueSlug("r15jk");
  const theme = await api.createTheme({
    name: `E2E jk ${slug.slice(-6)}`,
    slug,
    css: ".v1 { color: red; }\n",
  });
  await api.publish(theme.id);
  await api.putDraft(theme.id, ".v2 { color: blue; }\n");
  await api.publish(theme.id);
  await page.goto(`/editor/${theme.id}/versions`);
  const row = (ref: string) => page.locator(`[data-version-ref="${ref}"]`);
  await expect(row("2")).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("j");
  await expect(row("1")).toHaveAttribute("aria-pressed", "true");
  await expect(row("1")).toBeFocused();
  await page.keyboard.press("j");
  await expect(row("1")).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("k");
  await expect(row("2")).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("k");
  await expect(row("draft")).toHaveAttribute("aria-pressed", "true");
  await expect(page).toHaveURL(/to=draft/);
});

/** R15-1: een lokaal account dat aan Authentik gekoppeld is, toont de bron "Lokaal + Authentik". */
test("gebruikers: bron Lokaal + Authentik", async ({ page }) => {
  await page.route("**/api/v1/users", async (route) => {
    const response = await route.fetch();
    const body = (await response.json()) as unknown;
    const list = (Array.isArray(body) ? body : (body as { items: unknown[] }).items) as {
      source: string;
      sso_linked?: boolean;
    }[];
    const local = list.find((user) => user.source === "lokaal");
    if (local) local.sso_linked = true;
    // Op een verse database staat er misschien nog geen lokaal account: maak er één bij.
    else if (list[0])
      list.push({ ...list[0], id: "e2e-lokaal", source: "lokaal", sso_linked: true } as never);
    await route.fulfill({ response, json: body });
  });
  await page.goto("/users");
  await expect(page.getByRole("table").getByText("Lokaal + Authentik").first()).toBeVisible();
});

/** R15-3: Beheer › Systeem zegt of Authentik bereikbaar is. */
test("systeem: Authentik niet bereikbaar", async ({ page }) => {
  await page.route("**/api/v1/system", async (route) => {
    const response = await route.fetch();
    const body = (await response.json()) as Record<string, unknown>;
    await route.fulfill({
      response,
      json: {
        ...body,
        sso_enabled: true,
        sso_reachable: false,
        sso_ms: null,
        sso_error: "timeout",
      },
    });
  });
  await page.goto("/settings");
  await page.locator("summary", { hasText: "Systeem" }).click();
  await expect(page.getByTestId("system-sso")).toHaveText(
    "niet bereikbaar (timeout); lokaal aanmelden werkt gewoon",
  );
});
