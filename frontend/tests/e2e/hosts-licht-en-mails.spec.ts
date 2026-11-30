import { expect, test } from "./support/fixtures";

/**
 * R3-9: licht/donker (#96) en kleurvariant (#103) per host in één klik, en het voorbeeld van
 * de Authentik-mails (#88). Op een eigen host, die de test na afloop weer weghaalt.
 */
test("licht/donker en kleur per host in één klik", async ({ page, request }) => {
  const hostname = `e2e-${Date.now().toString(36)}.example.be`;
  const created = await request.post("/api/v1/hosts", {
    data: { hostname, styles: ["alg-kern"], scripts: [], enabled: true, note: null },
  });
  expect(created.status()).toBe(201);
  const host = (await created.json()) as { id: string };
  const styles = async () => {
    const list = (await (await request.get("/api/v1/hosts")).json()) as {
      hostname: string;
      styles: string[];
    }[];
    return list.find((item) => item.hostname === hostname)?.styles;
  };

  try {
    await page.goto("/hosts");
    await page.getByLabel("Hosts zoeken").fill(hostname);

    const light = page.getByRole("button", {
      name: new RegExp(`^Licht of donker voor ${hostname}`),
    });
    await expect(light).toHaveText("🌙 donker");
    await light.click();
    await expect(light).toHaveText("🌓 toestel");
    await expect.poll(styles).toEqual(["alg-kern", "alg-var-auto"]);

    await page
      .getByRole("combobox", { name: `Kleurvariant voor ${hostname}` })
      .selectOption("nord");
    await expect.poll(styles).toEqual(["alg-kern", "alg-var-nord", "alg-var-auto"]);

    await light.click();
    await light.click();
    await expect(light).toHaveText("🌙 donker");
    await expect.poll(styles).toEqual(["alg-kern", "alg-var-nord"]);
  } finally {
    await request.delete(`/api/v1/hosts/${host.id}`);
  }
});

test("e-mails van het themapakket bekijken", async ({ page }) => {
  await page.goto("/hosts");
  await page.getByRole("button", { name: "Huisstijl op alle hosts" }).click();
  const huisstijl = page.getByRole("dialog", { name: "Huisstijl op alle hosts" });
  await huisstijl.getByRole("button", { name: "E-mails bekijken" }).click();

  const dialog = page.getByRole("dialog", { name: "E-mails van het themapakket" });
  await expect(dialog).toBeVisible();
  const choice = dialog.getByTestId("email-choice");
  await choice.selectOption("cssthema-wachtwoord-vergeten.html");
  const mail = dialog.frameLocator(
    'iframe[title="Voorbeeld van cssthema-wachtwoord-vergeten.html"]',
  );
  await expect(mail.getByRole("link").first()).toBeVisible();
  await expect(mail.locator("body")).not.toContainText("{{");
});
