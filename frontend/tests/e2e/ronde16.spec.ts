import { makeZip } from "../../src/features/import/testing";
import { waitForEditor } from "./support/editor";
import { expect, test } from "./support/fixtures";

/** Een dienst aanleveren zoals de ClusterForge-agent het doet. */
async function pushService(
  request: import("@playwright/test").APIRequestContext,
  hostname: string,
): Promise<string> {
  const zip = Buffer.from(
    await makeZip([{ name: "index.html", data: "<!DOCTYPE html><title>x</title><p>x</p>" }]),
  );
  const response = await request.post("/api/v1/agent-snapshots", {
    multipart: {
      file: { name: "index.zip", mimeType: "application/zip", buffer: zip },
      hostname,
      app: "e2e",
      app_version: "1",
      node: "node1",
    },
  });
  expect(response.status(), await response.text()).toBe(200);
  const services = (await (await request.get("/api/v1/services")).json()) as {
    id: string;
    hostname: string;
  }[];
  return services.find((service) => service.hostname === hostname)!.id;
}

/** R16-1: vanuit Services een thema voor de dienst maken, daarna staat het op de kaart. */
test("thema maken vanuit Services", async ({ page, request, api }) => {
  const stamp = Date.now().toString(36);
  const hostname = `e2e-dienst-${stamp}.example.be`;
  const serviceId = await pushService(request, hostname);
  let themeId: string | undefined;
  try {
    await page.goto(`/services?q=${stamp}`);
    const card = page.getByRole("article").filter({ hasText: hostname });
    await card.getByTestId("service-new-theme").click();
    const dialog = page.getByRole("dialog", { name: "Nieuw thema" });
    await expect(dialog.getByTestId("new-theme-service")).toBeVisible();
    await expect(dialog.getByLabel("Naam")).not.toHaveValue("");
    await dialog.getByRole("button", { name: "Aanmaken" }).click();
    await waitForEditor(page);
    themeId = page.url().split("/editor/")[1]?.split(/[/?]/)[0];
    expect((await api.theme(themeId!)).service_id).toBe(serviceId);

    await page.goto(`/services?q=${stamp}`);
    await card.getByTestId("service-theme").click();
    await expect(page).toHaveURL(new RegExp(`/editor/${themeId}`));
  } finally {
    if (themeId) await api.hardDelete(themeId);
    await request.delete(`/api/v1/services/${serviceId}`);
  }
});

/** R16-2: het dashboard telt de hosts zonder thema en linkt naar het filter. */
test("dashboard: hosts zonder thema", async ({ page, request }) => {
  const hostname = `e2e-kaal-${Date.now().toString(36)}.example.be`;
  const created = await request.post("/api/v1/hosts", {
    data: { hostname, styles: [], scripts: [], enabled: true, note: null },
  });
  expect(created.status()).toBe(201);
  const id = ((await created.json()) as { id: string }).id;
  try {
    await page.goto("/");
    const link = page.getByTestId("kpi-bare-hosts");
    await expect(link).toHaveAttribute("href", "/hosts?zonder=1");
    await link.click();
    await expect(page).toHaveURL(/zonder=1/);
    await expect(page.getByText(hostname)).toBeVisible();
  } finally {
    await request.delete(`/api/v1/hosts/${id}`);
  }
});

/** R16-3: Hosts filtert op uitgeschakelde hosts (`?uit=1`). */
test("hosts: filter uitgeschakeld", async ({ page, request }) => {
  const stamp = Date.now().toString(36);
  const ids: string[] = [];
  for (const [name, enabled] of [
    [`e2e-uit-${stamp}.example.be`, false],
    [`e2e-aan-${stamp}.example.be`, true],
  ] as const) {
    const created = await request.post("/api/v1/hosts", {
      data: { hostname: name, styles: [], scripts: [], enabled, note: null },
    });
    expect(created.status()).toBe(201);
    ids.push(((await created.json()) as { id: string }).id);
  }
  try {
    await page.goto(`/hosts?q=${stamp}`);
    await page.getByRole("button", { name: /^⏻ Uitgeschakeld/ }).click();
    await expect(page).toHaveURL(/uit=1/);
    await expect(page.getByText(`e2e-uit-${stamp}.example.be`)).toBeVisible();
    await expect(page.getByText(`e2e-aan-${stamp}.example.be`)).toBeHidden();
  } finally {
    for (const id of ids) await request.delete(`/api/v1/hosts/${id}`);
  }
});

/** R16-4: Ctrl+K "Vaste kleuren → palet-tokens" zet paletkleuren om naar `var(--ct-…)`. */
test("vaste kleuren naar palet-tokens", async ({ page, request, api }) => {
  const palettes = (await (await request.get("/api/v1/palettes")).json()) as {
    id: string;
    slug: string;
    tokens: Record<string, string>;
  }[];
  const palette = palettes.find((item) => item.slug === "terminal")!;
  const slug = `r16tok-${Date.now().toString(36)}`;
  const created = await request.post("/api/v1/themes", {
    data: {
      name: `E2E tokens ${slug.slice(-6)}`,
      slug,
      palette_id: palette.id,
      css: `body { background: ${palette.tokens.bg}; color: #123456; }\n`,
    },
  });
  expect(created.status(), await created.text()).toBe(201);
  const theme = (await created.json()) as { id: string };
  api.track(theme.id);
  await page.goto(`/editor/${theme.id}`);
  await waitForEditor(page);
  await page.locator(".monaco-editor .view-lines").click();
  await page.keyboard.press("Control+k");
  await page.keyboard.type("vaste kleuren");
  await page.keyboard.press("Enter");
  await expect(page.getByText(/1 kleur vervangen door --ct-bg/)).toBeVisible();
  await expect(page.locator(".monaco-editor .view-lines")).toContainText("var(--ct-bg)");
  await expect(page.locator(".monaco-editor .view-lines")).toContainText("#123456");
});

/** R16-5: een admin ontkoppelt Authentik voor een ander account (na bevestiging). */
test("gebruikers: Authentik ontkoppelen voor een ander", async ({ page }) => {
  type Row = {
    id: string;
    display_name: string;
    source: string;
    sso_linked: boolean;
    is_me: boolean;
  };
  let linked: Row | undefined;
  await page.route("**/api/v1/users", async (route) => {
    const response = await route.fetch();
    const list = (await response.json()) as Row[];
    const base = list.find((user) => !user.is_me) ?? list[0]!;
    linked ??= {
      ...base,
      id: "e2e-gekoppeld",
      display_name: "E2E Gekoppeld",
      is_me: false,
      source: "lokaal",
      sso_linked: true,
    };
    await route.fulfill({ response, json: [...list, linked] });
  });
  let called = "";
  await page.route("**/api/v1/users/*/sso-unlink", async (route) => {
    called = route.request().url();
    linked = { ...linked!, sso_linked: false };
    await route.fulfill({ json: linked });
  });
  await page.goto("/users");
  await page.getByRole("button", { name: "Authentik ontkoppelen voor E2E Gekoppeld" }).click();
  const dialog = page.getByRole("dialog", { name: "Authentik ontkoppelen voor E2E Gekoppeld?" });
  await dialog.getByRole("button", { name: "Authentik ontkoppelen" }).click();
  await expect(page.getByText("Authentik ontkoppeld voor E2E Gekoppeld.")).toBeVisible();
  expect(called).toContain("/api/v1/users/e2e-gekoppeld/sso-unlink");
  await expect(
    page.getByRole("button", { name: "Authentik ontkoppelen voor E2E Gekoppeld" }),
  ).toBeHidden();
});

/** R16-7: het logboek toont de details (`changes`) van een regel. */
test("logboek: details van een regel", async ({ page, api }) => {
  const slug = `r16log-${Date.now().toString(36)}`;
  await api.createTheme({ name: `E2E log ${slug.slice(-6)}`, slug });
  await page.goto("/settings?audit=theme.create");
  const table = page.getByRole("table", { name: "Logboek" });
  const details = table.locator("[data-audit-changes]").first();
  await details.locator("summary").click();
  await expect(details.locator("pre")).toContainText("{");
});

/** R16-8: Beheer › Systeem kopieert de systeeminfo voor een bugmelding. */
test("systeeminfo kopiëren", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.goto("/settings");
  await page.locator("summary", { hasText: "Systeem" }).click();
  await page.getByTestId("system-copy").click();
  await expect(page.getByText("Systeeminfo gekopieerd; plak ze in je bugmelding.")).toBeVisible();
  const text = await page.evaluate(() => navigator.clipboard.readText());
  expect(text).toMatch(/^cssthema \S+ \(/);
  expect(text).toContain("PostgreSQL");
  expect(text).toContain("Browser ");
});

/** R16-9: in Versies zoeken op bericht. */
test("versies zoeken op bericht", async ({ page, api }) => {
  const slug = `r16ver-${Date.now().toString(36)}`;
  const theme = await api.createTheme({ name: `E2E zoek ${slug.slice(-6)}`, slug, css: ".a{}\n" });
  await api.publish(theme.id, "eerste opzet");
  await api.putDraft(theme.id, ".b{}\n");
  await api.publish(theme.id, "knoppen donkerder");
  await page.goto(`/editor/${theme.id}/versions`);
  await page.getByRole("searchbox", { name: "Versies zoeken" }).fill("knoppen");
  await expect(page.locator('[data-version-ref="2"]')).toBeVisible();
  await expect(page.locator('[data-version-ref="1"]')).toBeHidden();
  await page.getByRole("searchbox", { name: "Versies zoeken" }).fill("bestaat niet");
  await expect(page.getByText(/Geen versie met “bestaat niet”/)).toBeVisible();
});

/** R16-10: een thema als favoriet; de balk op Thema's en het dashboard blijft na herladen. */
test("thema's als favoriet", async ({ page, api }) => {
  const slug = `r16fav-${Date.now().toString(36)}`;
  const name = `E2E favoriet ${slug.slice(-6)}`;
  const theme = await api.createTheme({ name, slug });
  await page.goto(`/themes?q=${slug}`);
  const card = page.locator(`[data-theme-card="${slug}"]`);
  await card.getByRole("button", { name: `${name} als favoriet` }).click();
  await expect(
    card.getByRole("button", { name: `${name} niet meer als favoriet` }),
  ).toHaveAttribute("aria-pressed", "true");
  const bar = page.getByTestId("favorites");
  await expect(bar.getByRole("link", { name })).toBeVisible();
  await page.goto("/");
  await page.getByTestId("favorites").getByRole("link", { name }).click();
  await expect(page).toHaveURL(new RegExp(`/editor/${theme.id}`));
});

/** R16-11: de nieuwe onderdelen van ronde 16 zonder ernstige axe-fouten. */
test("toegankelijk: favorieten, filters en systeem", async ({ page, api }) => {
  const { default: AxeBuilder } = await import("@axe-core/playwright");
  const slug = `r16axe-${Date.now().toString(36)}`;
  const name = `E2E axe ${slug.slice(-6)}`;
  await api.createTheme({ name, slug });
  const check = async () => {
    await page.waitForLoadState("networkidle");
    const result = await new AxeBuilder({ page })
      .withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"])
      .exclude(".monaco-editor")
      .analyze();
    const serious = result.violations
      .filter((v) => v.impact === "serious" || v.impact === "critical")
      .map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`);
    expect(serious, serious.join("\n")).toEqual([]);
  };
  await page.goto(`/themes?q=${slug}`);
  await page.getByRole("button", { name: `${name} als favoriet` }).click();
  await expect(page.getByTestId("favorites")).toBeVisible();
  await check();
  await page.goto("/hosts?uit=1");
  await check();
  await page.goto("/settings?audit=theme.");
  await page.locator("summary", { hasText: "Systeem" }).click();
  await expect(page.getByTestId("system-copy")).toBeVisible();
  await check();
});
