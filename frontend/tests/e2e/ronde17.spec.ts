import { readFile } from "node:fs/promises";
import { makeZip } from "../../src/features/import/testing";
import { waitForEditor } from "./support/editor";
import { expect, test, uniqueSlug } from "./support/fixtures";

/** Een dienst aanleveren zoals de ClusterForge-agent het doet; geeft het id. */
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

/** R17-1: filter "Zonder thema"; een `alg-<app>`-thema telt mee, ook zonder koppeling. */
test("services: filter zonder thema", async ({ page, request, api }) => {
  const app = `r17${Date.now().toString(36)}`;
  const hostname = `${app}.example.be`;
  const serviceId = await pushService(request, hostname);
  try {
    await page.goto(`/services?q=${app}&filter=notheme`);
    await expect(page.getByRole("article").filter({ hasText: hostname })).toHaveCount(1);
    await api.createTheme({ name: `Huisstijl ${app}`, slug: `alg-${app}` });
    await page.reload();
    await expect(page.getByRole("article").filter({ hasText: hostname })).toHaveCount(0);
    await page.goto(`/services?q=${app}`);
    await expect(page.getByTestId("service-theme")).toContainText(`Huisstijl ${app}`);
  } finally {
    await request.delete(`/api/v1/services/${serviceId}`);
  }
});

/** R17-2: het dashboard telt de diensten zonder thema en linkt naar het filter. */
test("dashboard: diensten zonder thema", async ({ page, request }) => {
  const app = `r17d${Date.now().toString(36)}`;
  const serviceId = await pushService(request, `${app}.example.be`);
  try {
    await page.goto("/");
    const link = page.getByTestId("kpi-services-no-theme");
    await expect(link).toHaveAttribute("href", "/services?filter=notheme");
    await link.click();
    await expect(page).toHaveURL(/filter=notheme/);
  } finally {
    await request.delete(`/api/v1/services/${serviceId}`);
  }
});

/** R17-3: de themakaart toont de app van het thema en linkt naar Services. */
test("themakaart toont de app", async ({ page, request, api }) => {
  const app = `r17k${Date.now().toString(36)}`;
  const hostname = `${app}.example.be`;
  const serviceId = await pushService(request, hostname);
  try {
    await api.createTheme({ name: `Thema ${app}`, slug: `alg-${app}` });
    await page.goto(`/themes?q=alg-${app}`);
    const link = page.locator(`[data-theme-card="alg-${app}"]`).getByTestId("theme-service");
    await expect(link).toBeVisible();
    await link.click();
    await expect(page).toHaveURL(new RegExp(`/services\\?q=${app}`));
  } finally {
    await request.delete(`/api/v1/services/${serviceId}`);
  }
});

/** R17-4: te laag contrast tussen color en achtergrond in één regel staat bij de lint. */
test("editor: waarschuwing bij te laag contrast", async ({ page, api }) => {
  const slug = uniqueSlug("r17con");
  const theme = await api.createTheme({
    name: `E2E contrast ${slug.slice(-6)}`,
    slug,
    css: ".grijs {\n  color: #777;\n  background-color: #666;\n}\n",
  });
  await page.goto(`/editor/${theme.id}`);
  await waitForEditor(page);
  await page.getByRole("button", { name: "1 waarschuwing" }).click();
  await expect(page.getByText(/Te laag contrast \(1,\d:1.*in \.grijs/)).toBeVisible();
});

/** R17-5: een tag toevoegen aan een selectie thema's. */
test("thema's: tag toevoegen aan een selectie", async ({ page, api }) => {
  const marker = uniqueSlug("r17tag");
  const ids: string[] = [];
  for (const suffix of ["a", "b"]) {
    const theme = await api.createTheme({
      name: `E2E ${marker} ${suffix}`,
      slug: `${marker}-${suffix}`,
    });
    ids.push(theme.id);
  }
  await page.goto(`/themes?q=${marker}`);
  await expect(page.locator("[data-theme-card]")).toHaveCount(2);
  await page.getByRole("button", { name: "☑ Selecteren" }).click();
  await page.getByRole("button", { name: "Alle zichtbare", exact: true }).click();
  await page.getByRole("button", { name: "Tag toevoegen", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Tag toevoegen aan 2 thema's" });
  await dialog.getByLabel("Tag").fill(`#${marker}`);
  await dialog.getByRole("button", { name: "Tag toevoegen" }).click();
  await expect(page.getByText("Tag toegevoegd aan 2 thema's")).toBeVisible();
  for (const id of ids) expect((await api.theme(id)).tags).toEqual([marker]);
});

/** R17-6: het verschil tussen twee versies downloaden als `.diff`. */
test("versies: verschil downloaden als .diff", async ({ page, api }) => {
  const slug = uniqueSlug("r17diff");
  const theme = await api.createTheme({ name: `E2E diff ${slug.slice(-6)}`, slug, css: "a{}" });
  await api.putDraft(theme.id, ".a { color: red; }\n");
  await api.publish(theme.id);
  await api.putDraft(theme.id, ".a { color: blue; }\n");
  await api.publish(theme.id);
  await page.goto(`/editor/${theme.id}/versions`);
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "⤓ Verschil downloaden (.diff)" }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe(`${slug}-v1-v2.diff`);
  const text = await readFile((await file.path())!, "utf8");
  expect(text).toContain("-.a { color: red; }");
  expect(text).toContain("+.a { color: blue; }");
});

/** R17-7: een dienst die ook als host bestaat, linkt naar die host op Hosts. */
test("services: link naar de host", async ({ page, request }) => {
  const app = `r17h${Date.now().toString(36)}`;
  const hostname = `${app}.example.be`;
  const serviceId = await pushService(request, hostname);
  const created = await request.post("/api/v1/hosts", {
    data: { hostname, styles: ["alg-kern"], scripts: [], enabled: true, note: null },
  });
  expect(created.status()).toBe(201);
  const host = (await created.json()) as { id: string };
  try {
    await page.goto(`/services?q=${app}`);
    await page.getByRole("link", { name: "⇢ Op Hosts" }).click();
    await expect(page).toHaveURL(new RegExp(`/hosts\\?q=${app}`));
    await expect(page.getByText(hostname).first()).toBeVisible();
  } finally {
    await request.delete(`/api/v1/hosts/${host.id}`);
    await request.delete(`/api/v1/services/${serviceId}`);
  }
});

/** R17-8: snelkeuze 30, 90 of 365 dagen vult de vervaldatum van een nieuwe API-key in. */
test("API-keys: snelkeuze voor de vervaldatum", async ({ page }) => {
  await page.goto("/settings");
  const field = page.getByLabel("Vervalt op (optioneel)");
  await page.getByRole("button", { name: "90 dagen" }).click();
  const value = await field.inputValue();
  const days = Math.round((new Date(`${value}T12:00:00`).getTime() - Date.now()) / 86_400_000);
  expect(days).toBeGreaterThanOrEqual(89);
  expect(days).toBeLessThanOrEqual(90);
  await expect(page.getByRole("button", { name: "90 dagen" })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
});

/** R17-9: filter "Zonder MFA" op Gebruikers (`/users?mfa=nee`). */
test("gebruikers: filter zonder MFA", async ({ page }) => {
  await page.goto("/users");
  const box = page.getByRole("checkbox", { name: "Zonder MFA" });
  await box.click();
  await expect(page).toHaveURL(/mfa=nee/);
  await page.reload();
  await expect(box).toBeChecked();
  await box.click();
  await expect(page).not.toHaveURL(/mfa=nee/);
  await expect(box).not.toBeChecked();
});

test("hosts: thema in de stapel linkt naar de editor (R17-10)", async ({ page, request, api }) => {
  const theme = await api.createTheme({ name: "E2E R17-10", slug: uniqueSlug("r1710") });
  const hostname = `${uniqueSlug("r1710")}.example.be`;
  const created = await request.post("/api/v1/hosts", {
    data: { hostname, styles: [theme.slug], scripts: [], enabled: true },
  });
  expect(created.status(), await created.text()).toBe(201);
  const host = (await created.json()) as { id: string };
  await page.goto(`/hosts?q=${encodeURIComponent(hostname)}`);
  const link = page.getByTestId("host-theme-link").filter({ hasText: theme.slug });
  await expect(link).toHaveAttribute("href", `/editor/${theme.id}`);
  await link.click();
  await expect(page).toHaveURL(new RegExp(`/editor/${theme.id}`));
  expect((await request.delete(`/api/v1/hosts/${host.id}`)).status()).toBe(204);
});
