import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, type Page, test } from "@playwright/test";

/**
 * algemeen.js per app: de testpagina laadt algemeen.css, alg-<app>.css en algemeen.js zoals de
 * sub_filter van NPM dat doet (link, link, script met defer). De test faalt bij elke
 * consolefout of JavaScript-fout, en kijkt na of het netwerk tekent (of uit staat waar het
 * app-thema `--alg-netwerk: 0` zet).
 */

const THEMES = fileURLToPath(new URL("../../../themes/", import.meta.url));
const ALGEMEEN_CSS = readFileSync(`${THEMES}algemeen.css`);
const ALGEMEEN_JS = readFileSync(`${THEMES}algemeen.js`);
const APPS = readdirSync(`${THEMES}apps`)
  .filter((naam) => /^alg-.+\.css$/.test(naam))
  .sort();

// Een gewone app-pagina: kop, menu, knoppen, formulier, tabel, kaart en een dialoog.
const PAGINA = (app: string) => `<!doctype html>
<html lang="nl"><head><meta charset="utf-8"><title>${app}</title>
<link rel="stylesheet" href="/algemeen.css">
<link rel="stylesheet" href="/${app}.css">
<script src="/algemeen.js" defer></script>
</head><body>
<header class="navbar"><a class="brand" href="#">${app}</a>
<nav><ul class="nav"><li class="active"><a href="#">Start</a></li><li><a href="#">Instellingen</a></li></ul></nav></header>
<main class="container">
<h1>Overzicht</h1><p>Tekst met een <a href="#">link</a> en <code>code</code>.</p>
<div class="card"><div class="card-header">Kaart</div><div class="card-body">
<form><label>Naam <input type="text" name="naam" value="x"></label>
<label><input type="checkbox" checked> aan</label>
<select><option>een</option><option>twee</option></select>
<textarea>tekst</textarea>
<button type="button" class="btn btn-primary">Opslaan</button>
<button type="button" class="btn" disabled>Uit</button></form></div></div>
<table class="table"><thead><tr><th>Naam</th><th>Status</th></tr></thead>
<tbody><tr><td>een</td><td>ok</td></tr><tr><td>twee</td><td>fout</td></tr></tbody></table>
<dialog open><p>Dialoog</p><button type="button">Sluiten</button></dialog>
</main></body></html>`;

async function testpagina(page: Page, app: string): Promise<string[]> {
  const fouten: string[] = [];
  page.on("console", (msg) => {
    if (msg.type() === "error") fouten.push(`console: ${msg.text()}`);
  });
  page.on("pageerror", (err) => fouten.push(`pageerror: ${err.message}`));
  page.on("requestfailed", (req) =>
    fouten.push(`request: ${req.url()} ${req.failure()?.errorText}`),
  );

  const appCss = readFileSync(`${THEMES}apps/${app}.css`);
  await page.route("**/*", async (route) => {
    const pad = new URL(route.request().url()).pathname;
    if (pad === "/") {
      return route.fulfill({ contentType: "text/html; charset=utf-8", body: PAGINA(app) });
    }
    if (pad === "/algemeen.css")
      return route.fulfill({ contentType: "text/css", body: ALGEMEEN_CSS });
    if (pad === `/${app}.css`) return route.fulfill({ contentType: "text/css", body: appCss });
    if (pad === "/algemeen.js") {
      return route.fulfill({ contentType: "text/javascript", body: ALGEMEEN_JS });
    }
    // Fonts of afbeeldingen uit een thema: leeg antwoord, geen netwerk naar buiten.
    return route.fulfill({ status: 204, body: "" });
  });
  return fouten;
}

for (const bestand of APPS) {
  const app = bestand.replace(/\.css$/, "");

  test(`algemeen.js met ${app} zonder consolefouten`, async ({ page }) => {
    const fouten = await testpagina(page, app);
    await page.goto(`http://${app.slice(4)}.localhost/`);

    const netwerkUit = await page.evaluate(() => {
      const v = getComputedStyle(document.documentElement).getPropertyValue("--alg-netwerk");
      return ["0", "uit", "none"].includes(v.trim());
    });
    const canvas = page.locator("canvas#alg-netwerk");
    if (netwerkUit) {
      await expect(canvas).toHaveCount(0);
    } else {
      await expect(canvas).toHaveCount(1);
    }

    // Een paar beelden tekenen, met de muis erover, een kleiner venster en terug.
    await page.mouse.move(200, 200);
    await page.mouse.move(640, 400, { steps: 5 });
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(400);
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.mouse.move(1300, 900);
    await page.waitForTimeout(400);

    // Het script draait maar één keer, ook als NPM het twee keer injecteert.
    await page.addScriptTag({ content: ALGEMEEN_JS.toString() });
    await expect(canvas).toHaveCount(netwerkUit ? 0 : 1);

    expect(fouten).toEqual([]);
  });
}
