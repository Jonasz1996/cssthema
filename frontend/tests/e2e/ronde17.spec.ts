import { makeZip } from "../../src/features/import/testing";
import { expect, test } from "./support/fixtures";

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
