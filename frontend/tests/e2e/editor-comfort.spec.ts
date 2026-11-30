import { waitForEditor } from "./support/editor";
import { expect, test, uniqueSlug } from "./support/fixtures";

/** Editor-comfort (D8): Ctrl+K commandopalet, Ctrl+P snel openen, voor/na in de preview. */
test("commandopalet, snel openen en de preview zonder thema", async ({ page, api }) => {
  const slug = uniqueSlug("comfort");
  const other = await api.createTheme({
    name: `E2E ander ${slug.slice(-8)}`,
    slug: `${slug}-ander`,
    css: "",
  });
  const theme = await api.createTheme({
    name: `E2E comfort ${slug.slice(-8)}`,
    slug,
    css: ".btn-primary { color: rgb(1, 2, 3); }\n",
  });
  await page.goto(`/editor/${theme.id}`);
  await waitForEditor(page);
  const button = page.frameLocator("iframe[title]").locator("button.btn-primary").first();
  await expect(button).toHaveCSS("color", "rgb(1, 2, 3)");

  // Ctrl+K vanuit Monaco: "zonder" + Enter zet de preview zonder thema.
  await page.locator(".monaco-editor .view-lines").click();
  await page.keyboard.press("Control+k");
  const palette = page.getByRole("dialog", { name: "Commando's" });
  await expect(palette).toBeVisible();
  await page.keyboard.type("zonder");
  await page.keyboard.press("Enter");
  await expect(palette).toBeHidden();
  await expect(page.getByTestId("preview-bare")).toHaveAttribute("aria-pressed", "true");
  await expect(button).not.toHaveCSS("color", "rgb(1, 2, 3)");
  await page.getByTestId("preview-bare").click();
  await expect(button).toHaveCSS("color", "rgb(1, 2, 3)");

  // Ctrl+P: een ander thema op zijn slug openen.
  await page.keyboard.press("Control+p");
  const quick = page.getByRole("dialog", { name: "Thema openen" });
  await expect(quick).toBeVisible();
  await page.keyboard.type(`${slug}-ander`);
  await expect(quick.getByRole("option", { name: new RegExp(other.name) })).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(new RegExp(`/editor/${other.id}`));
});

/** R4-6: "Opmaken" zet ingedikte CSS netjes onder elkaar (de CSS-formatter van Monaco). */
test("opmaken zet de CSS onder elkaar", async ({ page, api }) => {
  const slug = uniqueSlug("opmaak");
  const theme = await api.createTheme({
    name: `E2E opmaak ${slug.slice(-8)}`,
    slug,
    css: ".a{color:red;background:blue}",
  });
  await page.goto(`/editor/${theme.id}`);
  await waitForEditor(page);
  const lines = page.locator(".monaco-editor .view-lines .view-line");
  await expect(lines).toHaveCount(1);
  await page.getByRole("button", { name: "Opmaken" }).click();
  await expect(lines).toHaveCount(4);
  await expect(page.locator(".monaco-editor .view-lines")).toContainText(/color:\s+red;/);
});

/** R5-2: `?regel=25` opent de editor met de cursor op die regel. */
test("opent de editor op een regel", async ({ page, api }) => {
  const slug = uniqueSlug("regel");
  const css = Array.from({ length: 40 }, (_, i) => `.r${i + 1} { color: red; }`).join("\n");
  const theme = await api.createTheme({ name: `E2E regel ${slug.slice(-8)}`, slug, css });
  await page.goto(`/editor/${theme.id}?regel=25`);
  await waitForEditor(page);
  await expect(page.getByText("Rg 25, Kol 1")).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`/editor/${theme.id}$`));
});

/** R4-9 + R5-2: "Ook in de CSS" vindt een regel in een ander thema en opent de editor daar. */
test("zoeken in de CSS van alle thema's", async ({ page, api }) => {
  const slug = uniqueSlug("zoekcss");
  const marker = `zoek-${slug.slice(-8)}`;
  const css = `.a { color: red; }\n.b { color: blue; }\n.${marker} { margin: 0; }\n`;
  const theme = await api.createTheme({ name: `E2E zoek ${slug.slice(-8)}`, slug, css });
  await page.goto(`/themes?q=${marker}`);
  const section = page.getByText(`Ook in de CSS: “${marker}”`);
  await section.click();
  const line = page.getByRole("link", { name: `${theme.name}, regel 3 openen in de editor` });
  await expect(line).toBeVisible();
  await line.click();
  await expect(page).toHaveURL(new RegExp(`/editor/${theme.id}`));
  await waitForEditor(page);
  await expect(page.getByText("Rg 3, Kol 1")).toBeVisible();
});
