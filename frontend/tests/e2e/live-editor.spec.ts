import type { Locator } from "@playwright/test";
import { editorText, waitForEditor } from "./support/editor";
import { expect, test, uniqueSlug } from "./support/fixtures";

/**
 * Een klik op een element in de geschaalde preview. Headless Chromium bezorgt muisklikken van de
 * pagina niet in de geschaalde, gesandboxte iframe (en Playwright mikt er via de frame naast), dus
 * de muisgebeurtenissen gaan rechtstreeks naar het element, zoals de browser ze zou sturen.
 */
async function clickInPreview(target: Locator): Promise<void> {
  for (const type of ["mousedown", "mouseup", "click"]) {
    await target.dispatchEvent(type, { bubbles: true, composed: true, button: 0 });
  }
}

test("element kiezen in de preview en de regel onder de cursor oplichten", async ({
  page,
  api,
}) => {
  const slug = uniqueSlug("live");
  const theme = await api.createTheme({
    name: `E2E live ${slug.slice(-8)}`,
    slug,
    css: ".btn { color: rgb(1, 2, 3); }\n",
  });
  await page.goto(`/editor/${theme.id}`);
  await waitForEditor(page);

  // Cursor in de regel: de knoppen in de preview lichten op, met hun aantal in de werkbalk.
  await page.locator(".monaco-editor .view-line").first().click();
  await expect(page.getByTestId("preview-matches")).toHaveText(/\d+ elementen in de preview/);

  // Elementkiezer: klik op de hoofdknop van de demopagina.
  const pick = page.getByTestId("preview-pick");
  await pick.click();
  await expect(pick).toHaveAttribute("aria-pressed", "true");
  const frame = page.frameLocator("iframe[title]");
  const frameCursor = () =>
    frame.locator("html").evaluate((html) => (html as HTMLElement).style.cursor);
  await expect.poll(frameCursor).toBe("crosshair");
  await clickInPreview(frame.locator("button.btn-primary").first());
  await expect(pick).toHaveAttribute("aria-pressed", "false");

  await expect.poll(() => editorText(page)).toContain("button.btn.btn-primary {");
  expect(await editorText(page)).toContain("/* nu: color: rgb(");

  // Nog eens hetzelfde element: geen tweede regel, de editor springt naar de bestaande.
  await pick.click();
  await expect.poll(frameCursor).toBe("crosshair");
  await clickInPreview(frame.locator("button.btn-primary").first());
  await expect(page.getByText("Naar de regel voor button.btn.btn-primary")).toBeVisible();
  const text = await editorText(page);
  expect(text.split("button.btn.btn-primary {").length).toBe(2);
});

test("contrast in de preview meten (plugin contrastcheck)", async ({ page, api }) => {
  const slug = uniqueSlug("contrast");
  const theme = await api.createTheme({
    name: `E2E contrast ${slug.slice(-8)}`,
    slug,
    css: ".btn-primary { color: #bbb !important; background: #ccc !important; }\n",
  });
  await page.goto(`/editor/${theme.id}`);
  await waitForEditor(page);

  const button = page.getByTestId("preview-contrast");
  await expect(button).toBeEnabled();
  await button.click();
  const result = page.getByTestId("contrast-result");
  await expect(result).toBeVisible();
  await expect(
    result.getByTestId("contrast-item").filter({ hasText: "btn-primary" }).first(),
  ).toBeVisible();
  await result.getByRole("button", { name: "Toon" }).first().click();
  await expect(result).toBeHidden();
});
