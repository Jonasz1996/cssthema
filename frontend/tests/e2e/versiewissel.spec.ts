import { makeZip } from "../../src/features/import/testing";
import { waitForEditor } from "./support/editor";
import { expect, test, uniqueSlug } from "./support/fixtures";

/** Een agent-zip zoals ClusterForge hem maakt, met de CSS van de app. */
async function agentZip(css: string, body: string): Promise<Buffer> {
  const html =
    '<!DOCTYPE html><html><head><meta charset="utf-8"><title>Monitor</title>' +
    `<link rel="stylesheet" href="static/app.css"></head><body>${body}</body></html>`;
  const zip = await makeZip([
    { name: "index.html", data: html },
    { name: "static/app.css", data: css },
  ]);
  return Buffer.from(zip);
}

/**
 * V7: de hele keten van een app-update. Versie 1 → thema → versie 2 met een nieuwe witte tabel:
 * cssthema meldt de versiewissel op Dashboard en Services en schrijft een voorstel in de draft
 * (niet gepubliceerd).
 */
test("een app-update zet een voorstel in de draft en meldt het", async ({ page, api }) => {
  const host = `${uniqueSlug("vw")}.example.be`;
  const push = async (css: string, body: string, version: string) => {
    const response = await page.request.post("/api/v1/agent-snapshots", {
      multipart: {
        file: {
          name: "index.zip",
          mimeType: "application/zip",
          buffer: await agentZip(css, body),
        },
        hostname: host,
        app: "monitor",
        app_version: version,
        node: "node1",
      },
    });
    expect(response.status(), await response.text()).toBe(200);
    return (await response.json()) as {
      service_id: string;
      version_changed: boolean;
      version_proposal: { themes: { id: string; rules: number; changed: boolean }[] } | null;
    };
  };

  const first = await push(".tabel{background:#222}", '<div class="tabel">x</div>', "7.4.2");
  expect(first.version_changed).toBe(false);
  const theme = await api.createTheme({
    name: `E2E ${host}`,
    slug: uniqueSlug("vw"),
    css: ".tabel{background:#111}",
    service_id: first.service_id,
  });
  await api.publish(theme.id);

  const second = await push(
    ".tabel{background:#222} .list-table{background-color:#fff;color:#1f2c33}",
    '<div class="tabel list-table">x</div>',
    "8.0.0",
  );
  expect(second.version_changed).toBe(true);
  expect(second.version_proposal?.themes).toEqual([
    expect.objectContaining({ id: theme.id, rules: 2, changed: true }),
  ]);
  const draft = (await (await page.request.get(`/api/v1/themes/${theme.id}/draft`)).json()) as {
    css: string;
  };
  expect(draft.css).toContain("/* cssthema: automatisch na monitor 8.0.0 */");

  // Dashboard: melding met een link naar het voorstel in de editor.
  await page.goto("/");
  await expect(page.getByTestId("version-changes")).toBeVisible();
  const mine = page
    .getByTestId("version-change")
    .filter({ hasText: "7.4.2 → 8.0.0" })
    .filter({ has: page.locator(`a[href="/editor/${theme.id}"]`) });
  await expect(mine).toHaveCount(1);

  // Services: het label op de kaart van de dienst.
  await page.goto(`/services?q=${encodeURIComponent(host)}`);
  await expect(page.getByRole("article").getByTestId("version-change-tag")).toHaveText(
    "update 7.4.2 → 8.0.0",
  );

  await mine.getByRole("link").click();
  await waitForEditor(page);
  await expect(page).toHaveURL(new RegExp(`/editor/${theme.id}`));
  await page.screenshot({ path: "test-results/e2e/versiewissel.png" });
  expect((await page.request.delete(`/api/v1/services/${first.service_id}`)).status()).toBe(204);
});
