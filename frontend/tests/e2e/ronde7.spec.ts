import { readFile } from "node:fs/promises";
import { expect, test, uniqueSlug } from "./support/fixtures";

/** R7-2: de hostlijst als CSV, met kop en `;` als scheidingsteken. */
test("hosts als CSV downloaden", async ({ page, request }) => {
  const hostname = `${uniqueSlug("csv")}.e2e.example`;
  const created = await request.post("/api/v1/hosts", {
    data: { hostname, styles: [], scripts: [], enabled: true, note: "e2e; csv" },
  });
  expect(created.ok()).toBe(true);

  await page.goto(`/hosts?q=${hostname}`);
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: /CSV \(1\)/ }).click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/^cssthema-hosts-\d{4}-\d{2}-\d{2}\.csv$/);
  const text = (await readFile(await file.path())).toString("utf8").replace(/^\uFEFF/, "");
  const lines = text.trimEnd().split("\r\n");
  expect(lines[0]).toBe("host;aan;status;themas;scripts;notitie;laatst_gezien");
  expect(lines).toHaveLength(2);
  expect(lines[1]).toContain(`${hostname};ja;`);
  expect(lines[1]).toContain('"e2e; csv"');
});

/** R7-6: een palet exporteren en het bestand weer importeren als nieuw palet. */
test("palet exporteren en importeren", async ({ page }) => {
  await page.goto("/palettes");
  const download = page.waitForEvent("download");
  await page.getByTestId("palette-export").click();
  const file = await download;
  expect(file.suggestedFilename()).toMatch(/^palet-.+\.json$/);
  const exported = JSON.parse((await readFile(await file.path())).toString("utf8")) as {
    format: string;
    name: string;
    tokens: Record<string, string>;
  };
  expect(exported.format).toBe("cssthema-palette");
  expect(Object.keys(exported.tokens).length).toBeGreaterThan(0);

  const name = `E2E import ${uniqueSlug("pal").slice(-8)}`;
  await page.getByTestId("palette-import-input").setInputFiles({
    name: "palet.json",
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify({ ...exported, name })),
  });
  await expect(page.getByText(`Palet "${name}" geïmporteerd.`)).toBeVisible();
  await expect(page.getByRole("heading", { name, level: 2 })).toBeVisible();

  await page.getByTestId("palette-import-input").setInputFiles({
    name: "kapot.json",
    mimeType: "application/json",
    buffer: Buffer.from("{"),
  });
  await expect(page.getByText("Dit bestand is geen geldige JSON.")).toBeVisible();
});
