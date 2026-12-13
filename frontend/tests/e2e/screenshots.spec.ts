import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { waitForEditor } from "./support/editor";
import { expect, test } from "./support/fixtures";

/**
 * Screenshots voor de README en de docs (`docs/img/`), met demodata en in het Engels. Draait
 * alleen met `SCREENSHOTS=1 pnpm e2e tests/e2e/screenshots.spec.ts`; nooit met eigen data.
 */
const OUT = resolve(import.meta.dirname, "../../../docs/img");

const DEMO: { name: string; app: string; css: string }[] = [
  {
    name: "Proxmox",
    app: "proxmox",
    css: ":root {\n  --ct-accent: #7aa2f7;\n  --ct-bg: #0f1117;\n}\n.x-panel-header { background: var(--ct-bg); }\n",
  },
  {
    name: "Grafana",
    app: "grafana",
    css: ":root {\n  --ct-accent: #9ece6a;\n}\n.panel-container { border-radius: 12px; }\n",
  },
  { name: "Jellyfin", app: "jellyfin", css: ".skinHeader { backdrop-filter: blur(8px); }\n" },
  { name: "Uptime Kuma", app: "uptime-kuma", css: ".shadow-box { border: 1px solid #2a2f3a; }\n" },
];

test.skip(!process.env.SCREENSHOTS, "alleen met SCREENSHOTS=1");
test.use({ deviceScaleFactor: 2 });

test("screenshots voor de README", async ({ page, api }) => {
  test.setTimeout(120_000);
  mkdirSync(OUT, { recursive: true });
  await page.addInitScript(() => {
    try {
      localStorage.setItem("cssthema.locale", "en");
    } catch {
      // De preview-iframe is gesandboxed: daar geen localStorage.
    }
  });
  await page.setViewportSize({ width: 1280, height: 800 });

  let editorId = "";
  for (const demo of DEMO) {
    const theme = await api.createTheme({
      name: demo.name,
      slug: `demo-${demo.app}`,
      css: demo.css,
    });
    await api.publish(theme.id, "Demo");
    editorId ||= theme.id;
  }

  const shot = async (name: string) => {
    // De e2e-api draait zonder login (AUTH_MODE=geen); een echte installatie toont deze
    // waarschuwing nooit, want aanmelden is daar verplicht.
    await page.addStyleTag({ content: '[data-testid="open-dashboard-banner"]{display:none}' });
    await page.waitForTimeout(600);
    await page.screenshot({ path: `${OUT}/${name}.jpg`, type: "jpeg", quality: 82 });
  };

  await page.goto("/");
  await expect(page.getByRole("main")).toBeVisible();
  await shot("dashboard");

  await page.goto("/themes");
  await expect(page.getByText("Grafana").first()).toBeVisible();
  await shot("themes");

  await page.goto(`/editor/${editorId}`);
  await waitForEditor(page);
  await shot("editor");

  await page.goto("/hosts");
  await shot("hosts");

  await page.goto("/settings");
  await page.getByText("About & updates").click();
  await expect(page.getByTestId("over-version")).toBeVisible();
  await page.getByTestId("over").scrollIntoViewIfNeeded();
  await shot("about-updates");
});
