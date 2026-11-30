import { makeZip } from "../../src/features/import/testing";
import { waitForEditor } from "./support/editor";
import { expect, test, uniqueSlug } from "./support/fixtures";

/** Zoals de ClusterForge-agent hem maakt: index.html + de gelinkte CSS op hun eigen pad. */
async function agentZip(color: string, classes = "kaart"): Promise<Buffer> {
  const html =
    '<!DOCTYPE html><html><head><meta charset="utf-8"><title>CF-app</title>' +
    '<link rel="stylesheet" href="static/app.css"></head>' +
    `<body><main class="${classes}">Inhoud</main></body></html>`;
  const zip = await makeZip([
    { name: "index.html", data: html },
    { name: "static/app.css", data: `.kaart{color:${color};padding:4px}` },
  ]);
  return Buffer.from(zip);
}

/**
 * Pagina's uit ClusterForge: de agent levert ze aan via `/api/v1/agent-snapshots`. Services
 * toont ze met het label en de filter, "Wat veranderde" het CSS-verschil na een app-update, en
 * de editor meldt dat de pagina veranderde na de publicatie van het thema.
 */
test("pagina's uit ClusterForge: filter, verschil en melding in de editor", async ({
  page,
  api,
}) => {
  const host = `${uniqueSlug("cf")}.example.be`;
  const push = async (color: string, version: string, classes?: string) => {
    const zip = await agentZip(color, classes);
    const response = await page.request.post("/api/v1/agent-snapshots", {
      multipart: {
        file: { name: "index.zip", mimeType: "application/zip", buffer: zip },
        hostname: host,
        app: "cf-app",
        app_version: version,
        node: "node1",
      },
    });
    expect(response.status(), await response.text()).toBe(200);
  };

  await push("rgb(200, 0, 0)", "1.0.0");
  const services = (await (await page.request.get("/api/v1/services")).json()) as {
    id: string;
    slug: string;
    hostname: string;
  }[];
  const service = services.find((item) => item.hostname === host)!;
  expect(service).toBeDefined();

  // Een thema voor deze dienst, gepubliceerd vóór de app-update.
  const theme = await api.createTheme({ name: `E2E ${service.slug}`, slug: service.slug });
  await api.publish(theme.id);
  // De agent noteert de wijziging op de seconde: de update komt duidelijk na de publicatie.
  await page.waitForTimeout(1100);
  await push("rgb(0, 0, 200)", "1.1.0", "kaart kaart-v2");

  await page.goto(`/services?q=${encodeURIComponent(host)}&filter=clusterforge`);
  const card = page.getByRole("article");
  await expect(card).toHaveCount(1);
  await expect(card.getByTestId("agent-tag")).toContainText("ClusterForge · cf-app 1.1.0");
  await card.getByRole("button", { name: /Wat veranderde/ }).click();
  const dialog = page.getByRole("dialog", { name: /Wat veranderde/ });
  await expect(dialog).toContainText("Versie 1.0.0 → 1.1.0");
  await expect(dialog).toContainText("+color:rgb(0, 0, 200);");
  await expect(dialog).toContainText("-color:rgb(200, 0, 0);");
  // De app hernoemde ook klassen in de HTML.
  await expect(dialog.getByTestId("changes-classes")).toContainText(".kaart-v2");
  await page.keyboard.press("Escape");

  // Aantallen in de filterknoppen, zoeken op node en sorteren op "laatst veranderd".
  await expect(page.getByTestId("filter-count-clusterforge")).toHaveText(/^[1-9]\d*$/);
  await page.goto(`/services?q=node1&filter=clusterforge`);
  await expect(page.getByRole("article").filter({ hasText: host })).toHaveCount(1);
  await page.getByTestId("services-sort").selectOption("changed");
  await expect(page).toHaveURL(/sort=changed/);
  await expect(page.getByRole("article").first()).toContainText(host);

  // Filter "veranderd na publicatie" en de tag op de themakaart.
  await page.goto(`/services?q=${encodeURIComponent(host)}&filter=changed`);
  await expect(page.getByRole("article")).toHaveCount(1);
  await page.goto(`/themes?q=${encodeURIComponent(service.slug)}`);
  await expect(page.getByTestId("theme-page-changed")).toHaveCount(1);

  await page.goto(`/editor/${theme.id}`);
  await waitForEditor(page);
  await expect(page.getByTestId("page-changed")).toContainText(
    "De app-pagina veranderde na de publicatie",
  );
  // De snapshotkeuze markeert de pagina die na de publicatie veranderde.
  await expect(
    page.locator("select option", { hasText: "· veranderd na publicatie" }),
  ).not.toHaveCount(0);
  await page.getByTestId("page-changed-diff").click();
  const diff = page.getByRole("dialog", { name: /Wat veranderde/ });
  await expect(diff).toContainText("+color:rgb(0, 0, 200);");
  // Het verschil als .diff downloaden.
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    diff.getByTestId("changes-download").click(),
  ]);
  expect(download.suggestedFilename()).toMatch(/\.diff$/);
  await page.keyboard.press("Escape");

  // Met één klik de preview op de vorige versie van de pagina, en terug.
  await page.getByTestId("version-switch").click();
  await expect(page.getByTestId("viewing-previous")).toBeVisible();
  await page.getByTestId("version-switch").click();
  await expect(page.getByTestId("viewing-previous")).toHaveCount(0);

  // Dashboard: tegel "Van ClusterForge" met een link naar wat veranderde na publicatie.
  await page.goto("/");
  const kpi = page.getByRole("link", { name: /veranderd na publicatie/ });
  await expect(kpi).toBeVisible();
  await kpi.click();
  await expect(page).toHaveURL(/filter=changed/);
  await page.screenshot({ path: "test-results/e2e/clusterforge.png" });
  expect((await page.request.delete(`/api/v1/services/${service.id}`)).status()).toBe(204);
});
