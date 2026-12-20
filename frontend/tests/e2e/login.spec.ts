import { execFileSync } from "node:child_process";
import { createHmac } from "node:crypto";
import { expect, test } from "@playwright/test";
import { LOGIN_API_ENV } from "./support/env";

/**
 * R2-7: login verplicht, ook op het LAN (#60). Draait tegen een tweede api met
 * `AUTH_MODE=lokaal` (project "login" in `playwright.config.ts`): zonder sessie geeft de api
 * 401 en toont het dashboard alleen het aanmeldscherm; een nieuw account kiest een wachtwoord,
 * stelt MFA in en komt dan binnen.
 */

/** Maakt een account zoals de beheerder op de server; geeft het tijdelijke wachtwoord. */
function newAccount(email: string): string {
  const out = execFileSync("uv", ["run", "cssthema-account", "new", email], {
    cwd: "../backend",
    env: { ...process.env, ...LOGIN_API_ENV },
    encoding: "utf8",
  });
  const temp = /(?:One-time password|Tijdelijk wachtwoord):\s+(\S+)/.exec(out)?.[1];
  if (!temp) throw new Error(`geen tijdelijk wachtwoord in:\n${out}`);
  return temp;
}

function base32(secret: string): Buffer {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = "";
  for (const char of secret.replace(/[\s=]/g, "").toUpperCase()) {
    const value = alphabet.indexOf(char);
    if (value < 0) throw new Error(`geen base32: ${char}`);
    bits += value.toString(2).padStart(5, "0");
  }
  const bytes = bits.match(/.{8}/g) ?? [];
  return Buffer.from(bytes.map((byte) => parseInt(byte, 2)));
}

/** TOTP (RFC 6238: SHA-1, 6 cijfers, 30 s), zoals een authenticator-app. */
function totp(secret: string, at = Date.now()): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(at / 1000 / 30)));
  const hmac = createHmac("sha1", base32(secret)).update(counter).digest();
  const offset = hmac[hmac.length - 1]! & 0xf;
  const code = (hmac.readUInt32BE(offset) & 0x7fffffff) % 1_000_000;
  return code.toString().padStart(6, "0");
}

test("zonder aanmelding niets, met wachtwoord en MFA binnen", async ({
  page,
  request,
  browser,
  baseURL,
}) => {
  test.setTimeout(120_000);
  const email = `e2e-${Date.now().toString(36)}@cssthema.test`;
  const temp = newAccount(email);
  const password = `E2e-wachtwoord-${Date.now()}`;

  // Geen sessie: de api zegt 401, ook vanaf 127.0.0.1 (het "LAN").
  const themes = await request.get("/api/v1/themes");
  expect(themes.status()).toBe(401);

  await page.goto("/themes");
  await expect(page.getByRole("heading", { name: "Aanmelden" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Afmelden" })).toHaveCount(0);

  await page.getByLabel("E-mailadres").fill(email);
  await page.getByLabel("Wachtwoord", { exact: true }).fill(temp);
  await page.getByRole("button", { name: "Aanmelden" }).click();

  // Eerste aanmelding: eigen wachtwoord kiezen.
  await expect(page.getByRole("heading", { name: "Kies een nieuw wachtwoord" })).toBeVisible();
  await page.getByLabel("Tijdelijk (huidig) wachtwoord").fill(temp);
  // R7-4: de sterktemeter; te kort of te bekend houdt Opslaan uit.
  await page.getByLabel("Nieuw wachtwoord").fill("kort");
  await expect(page.getByText("Te kort: kies minstens 10 tekens.")).toBeVisible();
  await page.getByLabel("Nieuw wachtwoord").fill("Wachtwoord2024!");
  await expect(page.locator('[data-password-level="bekend"]')).toBeVisible();
  await expect(page.getByRole("button", { name: "Wachtwoord opslaan" })).toBeDisabled();
  await page.getByLabel("Nieuw wachtwoord").fill(password);
  await expect(page.locator('[data-password-level="sterk"]')).toBeVisible();
  await page.getByLabel("Herhaal het nieuwe wachtwoord").fill(password);
  await page.getByRole("button", { name: "Wachtwoord opslaan" }).click();

  // Dan MFA: de sleutel staat ook als tekst onder de QR-code.
  await expect(page.getByRole("heading", { name: "MFA instellen" })).toBeVisible();
  await page.getByRole("button", { name: "QR-code tonen" }).click();
  const secret = (await page.locator("code").first().innerText()).replace(/\s/g, "");
  expect(secret).toMatch(/^[A-Z2-7]{16,}$/);
  await page.getByLabel("Code uit je authenticator-app").fill(totp(secret));
  await page.getByRole("button", { name: "MFA activeren" }).click();

  await expect(page.getByRole("button", { name: "Afmelden" })).toBeVisible();
  expect((await page.request.get("/api/v1/themes")).status()).toBe(200);

  // Afmelden: weer alleen het aanmeldscherm, en de api zegt opnieuw 401.
  await page.getByRole("button", { name: "Afmelden" }).click();
  await expect(page.getByRole("heading", { name: "Aanmelden" })).toBeVisible();
  expect((await page.request.get("/api/v1/themes")).status()).toBe(401);

  // Opnieuw aanmelden vraagt wachtwoord én code (een nieuwe code: volgende 30 seconden).
  await page.getByLabel("E-mailadres").fill(email);
  await page.getByLabel("Wachtwoord", { exact: true }).fill(password);
  await page.getByRole("button", { name: "Aanmelden" }).click();
  const code = page.getByLabel("Code uit je authenticator-app");
  await expect(code).toBeVisible();
  const nextWindow = (Math.floor(Date.now() / 30_000) + 1) * 30_000;
  await page.waitForTimeout(nextWindow - Date.now() + 500);
  await code.fill(totp(secret));
  await page.getByRole("button", { name: "Aanmelden" }).click();
  await expect(page.getByRole("button", { name: "Afmelden" })).toBeVisible();

  // R5-4/R5-6: Mijn account toont de aanmeldingen; "Overal afmelden" maakt ook de cookie in
  // een tweede browser (zelfde cookie, ander context) ongeldig.
  const other = await browser.newContext({
    baseURL,
    storageState: await page.context().storageState(),
  });
  try {
    expect((await other.request.get("/api/v1/themes")).status()).toBe(200);
    await page.goto("/settings");
    await expect(page.getByTestId("recent-logins")).toContainText("aangemeld met wachtwoord");
    await page.getByRole("button", { name: "Overal afmelden" }).click();
    const dialog = page.getByRole("dialog", { name: "Overal afmelden" });
    await dialog.getByRole("button", { name: "Overal afmelden" }).click();
    await expect(page.getByRole("heading", { name: "Aanmelden" })).toBeVisible();
    expect((await other.request.get("/api/v1/themes")).status()).toBe(401);
  } finally {
    await other.close();
  }
});
