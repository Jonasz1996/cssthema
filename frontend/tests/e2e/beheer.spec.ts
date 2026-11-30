import { expect, test, uniqueSlug } from "./support/fixtures";

/**
 * Beheer (fase 4): versie zichtbaar, een API-key maken in het dashboard, er de api mee lezen,
 * schrijven geweigerd zonder schrijf-scope, intrekken (daarna 401) en alles in het logboek.
 */
test("API-key maken, gebruiken, intrekken en terugvinden in het logboek", async ({
  page,
  request,
}) => {
  const name = uniqueSlug("key");
  await page.goto("/settings");
  await expect(page.getByTestId("app-version")).toHaveText(/^cssthema \d+\.\d+\.\d+ /);

  await page.getByLabel("Naam").fill(name);
  await page.getByRole("button", { name: "Key maken" }).click();
  const secret = ((await page.getByTestId("api-key-secret").textContent()) ?? "").trim();
  expect(secret).toMatch(/^ct_[0-9a-f]{8}_/);

  const auth = { Authorization: `Bearer ${secret}` };
  expect((await request.get("/api/v1/themes", { headers: auth })).status()).toBe(200);
  const write = await request.post("/api/v1/themes", {
    headers: auth,
    data: { name: "geen", slug: uniqueSlug("nee") },
  });
  expect(write.status()).toBe(403);

  const row = page.getByRole("row").filter({ hasText: name });
  await expect(row).toContainText("actief");
  await row.getByRole("button", { name: "Intrekken" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Intrekken" }).click();
  await expect(row).toContainText("ingetrokken");
  expect((await request.get("/api/v1/themes", { headers: auth })).status()).toBe(401);

  await page.locator("summary", { hasText: "Logboek" }).click();
  await expect(page.getByRole("table", { name: "Logboek" })).toContainText("api_key.revoke");
});
