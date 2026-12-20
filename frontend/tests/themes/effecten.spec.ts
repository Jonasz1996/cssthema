import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, type Page, test } from "@playwright/test";

/**
 * De effecten (`themes/effecten/eff-*.js`) op dezelfde soort testpagina als algemeen.js: met
 * algemeen.css en algemeen.js (het netwerk blijft naast een effect), en het effect als script
 * met defer, zoals de sub_filter van NPM. De test faalt bij een consolefout of JavaScript-fout,
 * kijkt of het effect zijn canvas heeft en tekent, één keer draait als het twee keer geïnjecteerd
 * wordt, en verdwijnt met `--eff-<naam>: 0`.
 */

const THEMES = fileURLToPath(new URL("../../../themes/", import.meta.url));
const ALGEMEEN_CSS = readFileSync(`${THEMES}algemeen.css`);
const ALGEMEEN_JS = readFileSync(`${THEMES}algemeen.js`);
const EFFECTEN = readdirSync(`${THEMES}effecten`)
  .filter((naam) => /^eff-.+\.js$/.test(naam))
  .sort();
// Zonder eigen canvas (kantelt elementen) of alleen tekenend terwijl de muis beweegt.
const ZONDER_CANVAS = new Set(["kantel"]);
const ALLEEN_BIJ_BEWEGING = new Set(["spoor"]);

const PAGINA = (effect: string) => `<!doctype html>
<html lang="nl"><head><meta charset="utf-8"><title>${effect}</title>
<link rel="stylesheet" href="/algemeen.css">
<script src="/algemeen.js" defer></script>
<script src="/${effect}.js" defer></script>
</head><body>
<header class="navbar"><a class="brand" href="#">${effect}</a></header>
<main class="container">
<h1>Overzicht</h1><p>Tekst met een <a href="#">link</a>.</p>
<div class="card" style="max-width: 420px"><div class="card-body">
<button type="button" class="btn btn-primary">Opslaan</button></div></div>
<table class="table"><tbody><tr><td>een</td><td>ok</td></tr></tbody></table>
</main></body></html>`;

async function testpagina(page: Page, effect: string, script: Buffer): Promise<string[]> {
  const fouten: string[] = [];
  page.on("console", (msg) => {
    if (msg.type() === "error") fouten.push(`console: ${msg.text()}`);
  });
  page.on("pageerror", (err) => fouten.push(`pageerror: ${err.message}`));
  await page.route("**/*", async (route) => {
    const pad = new URL(route.request().url()).pathname;
    if (pad === "/") {
      return route.fulfill({ contentType: "text/html; charset=utf-8", body: PAGINA(effect) });
    }
    if (pad === "/algemeen.css")
      return route.fulfill({ contentType: "text/css", body: ALGEMEEN_CSS });
    if (pad === "/algemeen.js")
      return route.fulfill({ contentType: "text/javascript", body: ALGEMEEN_JS });
    if (pad === `/${effect}.js`) {
      return route.fulfill({ contentType: "text/javascript", body: script });
    }
    return route.fulfill({ status: 204, body: "" });
  });
  return fouten;
}

for (const bestand of EFFECTEN) {
  const effect = bestand.replace(/\.js$/, "");
  const naam = effect.slice(4);

  test(`${effect} zonder consolefouten, naast het netwerk`, async ({ page }) => {
    const script = readFileSync(`${THEMES}effecten/${bestand}`);
    const fouten = await testpagina(page, effect, script);
    await page.goto(`http://${naam}.localhost/`);

    const canvas = page.locator(`canvas[data-cssthema-effect="${naam}"]`);
    await expect(canvas).toHaveCount(ZONDER_CANVAS.has(naam) ? 0 : 1);
    // Het netwerk van algemeen.js blijft.
    await expect(page.locator("canvas#alg-netwerk")).toHaveCount(1);

    // Muis erover, een klik op de achtergrond, een kleiner venster en terug.
    await page.mouse.move(200, 600);
    await page.mouse.move(900, 500, { steps: 12 });
    await page.mouse.click(1100, 700);
    await page.mouse.move(600, 650, { steps: 8 });
    if (!ZONDER_CANVAS.has(naam) && !ALLEEN_BIJ_BEWEGING.has(naam)) {
      await page.waitForTimeout(300);
      const getekend = await canvas.evaluate((el) => {
        const c = el as HTMLCanvasElement;
        const data = c.getContext("2d")!.getImageData(0, 0, c.width, c.height).data;
        let n = 0;
        for (let i = 3; i < data.length; i += 28) if (data[i]! > 8) n++;
        return n;
      });
      expect(getekend).toBeGreaterThan(0);
    }
    await page.setViewportSize({ width: 390, height: 844 });
    await page.waitForTimeout(300);
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.waitForTimeout(300);

    // Twee keer geïnjecteerd: draait maar één keer.
    await page.addScriptTag({ content: script.toString() });
    await expect(canvas).toHaveCount(ZONDER_CANVAS.has(naam) ? 0 : 1);

    // Uit met CSS: binnen enkele seconden weg.
    await page.addStyleTag({ content: `:root { --eff-${naam}: 0; }` });
    await expect(canvas).toHaveCount(0, { timeout: 5000 });

    expect(fouten).toEqual([]);
  });
}
