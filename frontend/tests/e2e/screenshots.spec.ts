import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import type { Page } from "@playwright/test";
import { typeAtEnd, waitForEditor } from "./support/editor";
import { LOGIN_API_ENV } from "./support/env";
import { expect, test } from "./support/fixtures";

/**
 * Screenshots en de demo-GIF voor de README en de docs (`docs/assets/screenshots/`), met de
 * demodata van `cssthema-demo` (verzonnen diensten, thema's en hosts onder demo.example.com) en
 * in het Engels. De README gebruikt dashboard, themes, palettes, hosts en services (.png). Draait
 * alleen met `SCREENSHOTS=1 pnpm e2e tests/e2e/screenshots.spec.ts`; nooit met eigen data.
 * De GIF vraagt `ffmpeg` op het pad.
 */
const OUT = resolve(import.meta.dirname, "../../../docs/assets/screenshots");

test.skip(!process.env.SCREENSHOTS, "alleen met SCREENSHOTS=1");
test.describe.configure({ mode: "serial" });

test.beforeAll(() => {
  mkdirSync(OUT, { recursive: true });
  execFileSync("uv", ["run", "cssthema-demo", "--opnieuw"], {
    cwd: "../backend",
    env: {
      ...process.env,
      DATABASE_URL: LOGIN_API_ENV.DATABASE_URL,
      REDIS_URL: LOGIN_API_ENV.REDIS_URL,
    },
    encoding: "utf8",
  });
});

async function english(page: Page): Promise<void> {
  await page.addInitScript(() => {
    try {
      localStorage.setItem("cssthema.locale", "en");
    } catch {
      // De preview-iframe is gesandboxed: daar geen localStorage.
    }
  });
}

async function hideBanner(page: Page): Promise<void> {
  // De e2e-api draait zonder login (AUTH_MODE=geen); een echte installatie toont deze
  // waarschuwing nooit, want aanmelden is daar verplicht.
  await page.addStyleTag({ content: '[data-testid="open-dashboard-banner"]{display:none}' });
}

async function demoThemeId(page: Page, slug: string): Promise<string> {
  const response = await page.request.get(`/api/v1/themes?q=${slug}&limit=50`);
  const body = (await response.json()) as
    { items?: { id: string; slug: string }[] } | { id: string; slug: string }[];
  const items = Array.isArray(body) ? body : (body.items ?? []);
  const theme = items.find((t) => t.slug === slug);
  if (!theme) throw new Error(`demothema ${slug} niet gevonden; draaide cssthema-demo?`);
  return theme.id;
}

test.describe("README", () => {
  test.use({ deviceScaleFactor: 2, viewport: { width: 1280, height: 800 } });

  test("screenshots", async ({ page }) => {
    test.setTimeout(120_000);
    await english(page);
    const shot = async (name: string) => {
      await hideBanner(page);
      await page.waitForTimeout(600);
      await page.screenshot({ path: `${OUT}/${name}.png` });
    };

    await page.goto("/");
    await expect(page.getByRole("main")).toBeVisible();
    await shot("dashboard");

    await page.goto("/themes");
    await expect(page.getByText("Grafana").first()).toBeVisible();
    await shot("themes");

    await page.goto("/palettes");
    await expect(page.getByText("Nord").first()).toBeVisible();
    await shot("palettes");

    await page.goto("/services");
    await expect(page.getByText("Uptime Kuma").first()).toBeAttached();
    // De uitleg en de URL-import dichtklappen, zodat de demodiensten in beeld staan.
    await page.getByText("Import a page by URL").click();
    await page.getByTestId("services-sort").scrollIntoViewIfNeeded();
    await page.evaluate(() => window.scrollBy(0, -120));
    await shot("services");

    await page.goto(`/editor/${await demoThemeId(page, "demo-grafana")}`);
    await waitForEditor(page);
    await shot("editor");

    await page.goto("/hosts");
    await expect(page.getByText("grafana.demo.example.com").first()).toBeAttached();
    // De uitleg met de NPM-regel dichtklappen, zodat de demohosts in beeld staan.
    await page.getByText("Rule for NPM").click();
    await page.getByText("grafana.demo.example.com").first().scrollIntoViewIfNeeded();
    await shot("hosts");

    await page.goto("/settings");
    await page.getByText("About & updates").click();
    await expect(page.getByTestId("over-version")).toBeVisible();
    await page.getByTestId("over").scrollIntoViewIfNeeded();
    await shot("about-updates");
  });
});

test("demo-GIF", async ({ browser }) => {
  test.setTimeout(180_000);
  // Beelden opnemen met de screencast van Chromium (Playwrights video vraagt een eigen
  // ffmpeg-build); daarna met de ffmpeg van het systeem tot een GIF, met de echte timing.
  const frames = resolve(OUT, ".frames");
  rmSync(frames, { recursive: true, force: true });
  mkdirSync(frames, { recursive: true });
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const page = await context.newPage();
  await english(page);
  const cdp = await context.newCDPSession(page);
  const shots: { file: string; at: number }[] = [];
  cdp.on("Page.screencastFrame", (frame) => {
    const file = `${frames}/f${String(shots.length).padStart(4, "0")}.jpg`;
    writeFileSync(file, Buffer.from(frame.data, "base64"));
    shots.push({ file, at: frame.metadata.timestamp ?? Date.now() / 1000 });
    void cdp.send("Page.screencastFrameAck", { sessionId: frame.sessionId }).catch(() => {});
  });
  await cdp.send("Page.startScreencast", {
    format: "jpeg",
    quality: 85,
    maxWidth: 1280,
    maxHeight: 720,
  });
  const pause = (ms = 1200) => page.waitForTimeout(ms);

  await page.goto("/");
  await hideBanner(page);
  await expect(page.getByRole("main")).toBeVisible();
  await pause(1500);

  await page.goto("/themes");
  await hideBanner(page);
  await expect(page.getByText("Grafana").first()).toBeVisible();
  await pause();

  await page.goto(`/editor/${await demoThemeId(page, "demo-grafana")}`);
  await hideBanner(page);
  await waitForEditor(page);
  await pause(800);
  await typeAtEnd(page, "\n.sidemenu { background: #1b2238; }\n");
  await pause(2000);

  await page.goto("/hosts");
  await hideBanner(page);
  await expect(page.getByText("grafana.demo.example.com").first()).toBeAttached();
  // De uitleg met de NPM-regel dichtklappen, zodat de demohosts in beeld staan.
  await page.getByText("Rule for NPM").click();
  await page.getByText("grafana.demo.example.com").first().scrollIntoViewIfNeeded();
  await pause(1800);

  await cdp.send("Page.stopScreencast");
  await context.close();
  expect(shots.length).toBeGreaterThan(10);
  // Elk beeld blijft staan tot het volgende (de screencast stuurt alleen bij een verandering).
  const list = shots.map((shot, i) => {
    const next = shots[i + 1]?.at ?? shot.at + 1.5;
    return `file '${shot.file}'\nduration ${Math.max(0.04, next - shot.at).toFixed(3)}`;
  });
  writeFileSync(`${frames}/list.txt`, `${list.join("\n")}\nfile '${shots.at(-1)?.file}'\n`);

  // Kleine GIF voor de README: 960 px breed, 10 beelden per seconde, eigen palet.
  const gif = resolve(OUT, "demo.gif");
  execFileSync("ffmpeg", [
    "-y",
    "-loglevel",
    "error",
    "-f",
    "concat",
    "-safe",
    "0",
    "-i",
    `${frames}/list.txt`,
    "-vf",
    "fps=10,scale=960:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=128:stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=4:diff_mode=rectangle",
    gif,
  ]);
  rmSync(frames, { recursive: true, force: true });
  expect(existsSync(gif)).toBe(true);
});

test.describe("theme set", () => {
  test.use({ deviceScaleFactor: 2, viewport: { width: 1280, height: 800 } });

  // Docs-pagina "Shared theme set" (0.9.1): de pagina in het dashboard en de demopagina /ct/.
  test("screenshots", async ({ page }) => {
    test.setTimeout(60_000);
    await english(page);
    const settings = await page.request.put("/api/v1/themaset/instellingen", {
      data: { domein: ".demo.example.com", bron: "" },
    });
    expect(settings.ok()).toBe(true);
    for (const [host, body] of [
      ["grafana.demo.example.com", { standaard: "wolk" }],
      ["status.demo.example.com", { standaard: "auto" }],
      ["kiosk.demo.example.com", { standaard: "hoog-contrast", vast: true }],
    ] as const) {
      const put = await page.request.put(`/api/v1/themaset/hosts/${host}`, { data: body });
      expect(put.ok(), await put.text()).toBe(true);
    }

    await page.goto("/themaset");
    await expect(page.getByText("grafana.demo.example.com").first()).toBeVisible();
    await hideBanner(page);
    await page.waitForTimeout(600);
    await page.screenshot({ path: `${OUT}/theme-set.png` });

    await page.goto("/ct/demo.html");
    await page.selectOption("#kies", "wolk");
    await page.waitForTimeout(600);
    await page.screenshot({ path: `${OUT}/theme-set-demo.png` });
    await page.selectOption("#kies", "licht");
    await expect(page.locator("html")).toHaveAttribute("data-ct-thema", "licht");
  });
});
