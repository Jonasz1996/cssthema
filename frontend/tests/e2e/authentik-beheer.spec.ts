import { expect, test } from "./support/fixtures";

/**
 * Beheer > Authentik: instellen zonder env-variabelen. Het secret gaat er in en komt er nooit
 * meer uit. Blijft uitgevinkt: de e2e-databank wordt gedeeld met de login-api (AUTH_MODE=lokaal).
 */
test("Authentik-instellingen bewaren zonder dat het secret terugkomt", async ({
  page,
  request,
}) => {
  await page.goto("/settings");
  await page.locator("summary", { hasText: "Authentik (aanmelden via SSO)" }).click();
  await expect(page.getByTestId("sso-redirect")).toContainText("/api/v1/auth/oidc/callback");
  await expect(page.getByTestId("sso-auto-create")).not.toBeChecked();

  await page
    .getByTestId("sso-issuer")
    .fill("https://authentik.example.invalid/application/o/cssthema/");
  await page.getByTestId("sso-client-id").fill("cssthema");
  await page.getByTestId("sso-secret").fill("e2e-geheim-niet-tonen");
  const saved = page.waitForResponse(
    (r) => r.url().endsWith("/api/v1/settings/sso") && r.request().method() === "PUT",
  );
  await page.getByTestId("sso-save").click();
  expect((await saved).status()).toBe(200);
  await expect(page.getByTestId("sso-secret")).toHaveValue("");
  await expect(page.getByTestId("sso-secret")).toHaveAttribute("placeholder", "••••••••");

  const view = await request.get("/api/v1/settings/sso");
  expect(view.status()).toBe(200);
  const text = await view.text();
  expect(text).not.toContain("e2e-geheim-niet-tonen");
  expect(JSON.parse(text)).toMatchObject({ secret_set: true, enabled: false, active: false });
});
