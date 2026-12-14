import { defineConfig, devices } from "@playwright/test";

/**
 * Thema-tests (`pnpm e2e:themes`): `themes/algemeen.js` met `algemeen.css` en elk app-thema
 * (`themes/apps/alg-*.css`) op een testpagina, zonder api of dashboard. De bestanden komen
 * rechtstreeks uit de repo; de browser krijgt ze via `page.route` op een nephost.
 */
export default defineConfig({
  testDir: "./tests/themes",
  outputDir: "./test-results/themes",
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  timeout: 30_000,
  reporter: [["list"]],
  use: {
    ...devices["Desktop Chrome"],
    viewport: { width: 1280, height: 800 },
    launchOptions: {
      executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined,
    },
  },
});
