import { waitForEditor } from "./support/editor";
import { expect, test, uniqueSlug } from "./support/fixtures";

/** R8-6 en R8-2: tags zetten in de thema-instellingen en via de themakaart erop filteren. */
test("tags zetten en erop filteren", async ({ page, api }) => {
  const slug = uniqueSlug("tags");
  const tag = `e2e${slug.slice(-6)}`;
  const theme = await api.createTheme({ name: `E2E tags ${slug.slice(-8)}`, slug, css: "" });
  const other = await api.createTheme({
    name: `E2E zonder tag ${slug.slice(-8)}`,
    slug: `${slug}-zonder`,
    css: "",
  });

  await page.goto(`/editor/${theme.id}`);
  await waitForEditor(page);
  await page.getByRole("button", { name: "Instellingen", exact: true }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Tags").fill(`${tag}, Licht `);
  await dialog.getByRole("button", { name: "Opslaan" }).click();
  await expect(page.getByText("Instellingen opgeslagen.")).toBeVisible();
  expect((await api.theme(theme.id)).tags).toEqual(expect.arrayContaining([tag, "licht"]));

  await page.goto(`/themes?q=${slug}`);
  await page.getByRole("link", { name: `#${tag}` }).click();
  await expect(page).toHaveURL(new RegExp(`tag=${tag}`));
  await expect(page.locator("[data-tag-filter]")).toBeVisible();
  await expect(page.getByText(theme.name)).toBeVisible();
  await expect(page.getByText(other.name)).toHaveCount(0);
});

/** R8-7: bij Hosts zoeken op de naam van een gekoppeld thema. */
test("hosts zoeken op thema", async ({ page, api, request }) => {
  const slug = uniqueSlug("hzoek");
  await api.createTheme({ name: `E2E host ${slug.slice(-8)}`, slug, css: "" });
  const hostname = `h${Date.now().toString(36)}.e2e.example`;
  const created = await request.post("/api/v1/hosts", {
    data: { hostname, styles: [slug], scripts: [], enabled: true, note: "" },
  });
  expect(created.ok()).toBe(true);

  await page.goto("/hosts");
  await page.getByLabel("Hosts zoeken").fill(slug);
  await expect(page.getByText(hostname)).toBeVisible();
  await page.getByLabel("Hosts zoeken").fill(`${slug}-niet`);
  await expect(page.getByText(hostname)).toHaveCount(0);
});
