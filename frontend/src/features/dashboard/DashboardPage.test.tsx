import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { json, problem } from "@/api/testing/fetch-mock";
import {
  makeDashboard,
  makeHost,
  makeHostCheck,
  makeHostHealth,
  makeHostHealthOverview,
  makeServiceSummary,
  makeSnapshotSummary,
  makeTheme,
  makeVersionSummary,
  testId,
} from "@/api/testing/fixtures";
import { createServer, currentUrl, renderPage } from "@/features/themes/testing";
import { setLocale } from "@/lib/i18n";
import { useEditorStore } from "@/features/editor/store";
import { DashboardPage } from "./DashboardPage";

/** De KPI-tegel met dit label (`<dt>`), om erbinnen te zoeken. */
function kpi(label: string) {
  const tile = screen.getByText(label, { selector: "dt" }).closest("div");
  if (!tile) throw new Error(`geen KPI ${label}`);
  return within(tile);
}

const recent = [
  makeTheme({
    id: testId(1),
    slug: "proxmox",
    name: "Proxmox",
    status: "published",
    published_version: makeVersionSummary({ version_number: 4 }),
    draft_dirty: true,
  }),
  makeTheme({ id: testId(2), slug: "grafana", name: "Grafana" }),
];

describe("DashboardPage", () => {
  it("toont de laatst geopende thema's als snelkoppelingen (R12-7)", async () => {
    useEditorStore.setState({ recent: [{ id: "t9", name: "Vaultwarden", slug: "vault" }] });
    try {
      const server = createServer().on("GET", "/api/v1/dashboard", () => json(makeDashboard()));
      renderPage(<DashboardPage />, { server });
      const nav = await screen.findByRole("navigation", { name: "Laatst geopend" });
      expect(within(nav).getByRole("link", { name: /Vaultwarden/ })).toHaveAttribute(
        "href",
        "/editor/t9",
      );
      fireEvent.click(within(nav).getByRole("button", { name: "Laatst geopend wissen" }));
      await waitFor(() =>
        expect(screen.queryByRole("navigation", { name: "Laatst geopend" })).toBeNull(),
      );
    } finally {
      useEditorStore.setState({ recent: [] });
    }
  });

  it("toont vier KPI's met links naar de gefilterde themalijst", async () => {
    const server = createServer().on("GET", "/api/v1/dashboard", () =>
      json(
        makeDashboard({
          themes_total: 12,
          themes_published: 8,
          themes_draft_dirty: 3,
          themes_deleted: 2,
          palettes_total: 7,
          recent,
        }),
      ),
    );
    renderPage(<DashboardPage />, { server });
    expect(await screen.findByText("12")).toBeInTheDocument();
    expect(kpi("Thema's").getByRole("link", { name: "2 verwijderd" })).toHaveAttribute(
      "href",
      "/themes?status=deleted",
    );
    expect(kpi("Thema's").getByRole("link", { name: /bekijken/ })).toHaveAttribute(
      "href",
      "/themes",
    );
    expect(kpi("Gepubliceerd").getByText("8")).toBeInTheDocument();
    expect(kpi("Gepubliceerd").getByRole("link")).toHaveAttribute("href", "/themes?status=live");
    expect(kpi("Draft gewijzigd").getByText("3")).toBeInTheDocument();
    expect(kpi("Draft gewijzigd").getByRole("link")).toHaveAttribute(
      "href",
      "/themes?status=dirty",
    );
    expect(kpi("Paletten").getByText("7")).toBeInTheDocument();
  });

  it("meldt drafts die al een week liggen, met link naar die drafts (R14-4)", async () => {
    const server = createServer().on("GET", "/api/v1/dashboard", () =>
      json(makeDashboard({ themes_draft_dirty: 3, themes_draft_stale: 2, recent })),
    );
    renderPage(<DashboardPage />, { server });
    expect(await screen.findByText(/2 drafts liggen al een week/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Drafts bekijken" })).toHaveAttribute(
      "href",
      "/themes?status=stale",
    );
  });

  it("geen melding zonder drafts die liggen", async () => {
    const server = createServer().on("GET", "/api/v1/dashboard", () =>
      json(makeDashboard({ themes_draft_dirty: 3, recent })),
    );
    renderPage(<DashboardPage />, { server });
    expect(await screen.findByText("3")).toBeInTheDocument();
    expect(screen.queryByText(/liggen al een week/)).not.toBeInTheDocument();
  });

  it("waarschuwt als een schijf bijna vol is (R5-5)", async () => {
    const server = createServer().on("GET", "/api/v1/system", () =>
      json({
        version: "1",
        environment: "test",
        python: "3.13",
        auth_mode: "lokaal",
        disks: [
          {
            name: "storage",
            path: "/var/lib/cssthema/storage",
            exists: true,
            total_bytes: 100,
            free_bytes: 4,
          },
          {
            name: "css-files",
            path: "/var/lib/cssthema/css-files",
            exists: true,
            total_bytes: 100,
            free_bytes: 50,
          },
        ],
      }),
    );
    renderPage(<DashboardPage />, { server });
    const warning = await waitFor(() => {
      const found = document.querySelector("[data-disk-warning]");
      expect(found).not.toBeNull();
      return found as HTMLElement;
    });
    expect(warning).toHaveTextContent("storage (/var/lib/cssthema/storage): nog 4%");
    expect(warning).not.toHaveTextContent("css-files");
    // Docker (geen cssthema-backup): geen back-upmelding.
    expect(document.querySelector("[data-backup-warning]")).toBeNull();
  });

  it("waarschuwt als er nog geen back-up is (R6-6)", async () => {
    const server = createServer().on("GET", "/api/v1/system", () =>
      json({
        version: "1",
        environment: "production",
        python: "3.13",
        auth_mode: "lokaal",
        disks: [],
        backup_expected: true,
        backup_at: null,
      }),
    );
    renderPage(<DashboardPage />, { server });
    const warning = await waitFor(() => {
      const found = document.querySelector("[data-backup-warning]");
      expect(found).not.toBeNull();
      return found as HTMLElement;
    });
    expect(warning).toHaveTextContent("Geen back-up in de laatste 36 uur");
    expect(warning).toHaveTextContent("Er is nog geen geslaagde back-up.");
  });

  it("toont '—' zolang de cijfers er niet zijn", () => {
    renderPage(<DashboardPage />);
    expect(screen.getAllByText("—")).toHaveLength(7);
  });

  it("toont hoeveel diensten geen thema hebben (R17-2)", async () => {
    const server = createServer().on("GET", "/api/v1/services", () =>
      json([
        makeServiceSummary({ hostname: "a.example" }),
        makeServiceSummary({
          hostname: "b.example",
          themes: [{ id: testId(), slug: "b", name: "B", by_name: false }],
        }),
      ]),
    );
    renderPage(<DashboardPage />, { server });
    await waitFor(() => expect(kpi("Diensten zonder thema").getByText("1")).toBeInTheDocument());
    expect(kpi("Diensten zonder thema").getByRole("link")).toHaveAttribute(
      "href",
      "/services?filter=notheme",
    );
  });

  it("meldt repo-thema's die nieuwer zijn dan live en werkt ze bij (Z4)", async () => {
    const item = {
      slug: "alg-zabbix",
      theme_id: testId(8),
      live_version: 3,
      source: "apps/alg-zabbix.css",
      draft_dirty: false,
    };
    const server = createServer()
      .on("GET", "/api/v1/hosts/huisstijl/updates", () => json([item]))
      .on("POST", "/api/v1/hosts/huisstijl/updates", () => json([item]));
    renderPage(<DashboardPage />, { server });
    const callout = await screen.findByTestId("repo-updates");
    expect(callout).toHaveTextContent("1 thema uit de repo is nieuwer dan live");
    expect(callout).toHaveTextContent("live v3, repo apps/alg-zabbix.css");
    fireEvent.click(within(callout).getByRole("button", { name: "Alles bijwerken" }));
    await waitFor(() =>
      expect(server.callsTo("POST", "/api/v1/hosts/huisstijl/updates")).toHaveLength(1),
    );
    expect(server.callsTo("POST", "/api/v1/hosts/huisstijl/updates")[0]?.body).toEqual({
      slugs: ["alg-zabbix"],
    });
  });

  it("meldt app-thema's die nog niet getest zijn (Z3)", async () => {
    const server = createServer().on("GET", "/api/v1/themes", () =>
      json({
        items: [
          makeTheme({ id: testId(5), slug: "alg-proxmox", untested: true }),
          makeTheme({ id: testId(6), slug: "alg-zabbix" }),
        ],
        next_cursor: null,
      }),
    );
    renderPage(<DashboardPage />, { server });
    const callout = await screen.findByTestId("untested-themes");
    expect(callout).toHaveTextContent("1 thema is nog niet getest");
    expect(within(callout).getByRole("link", { name: "alg-proxmox" })).toHaveAttribute(
      "href",
      `/editor/${testId(5)}`,
    );
    expect(within(callout).queryByText("alg-zabbix")).toBeNull();
  });

  it("meldt een nieuwe app-versie met een link naar het voorstel in de draft (V5)", async () => {
    const server = createServer().on("GET", "/api/v1/services", () =>
      json([
        makeServiceSummary({
          name: "Zabbix",
          hostname: "zabbix.example",
          themes: [{ id: testId(7), slug: "zabbix", name: "Zabbix-thema", by_name: false }],
          snapshots: [
            makeSnapshotSummary({
              version_change: {
                from_version: "7.4.2",
                to_version: "8.0.0",
                changed_at: new Date().toISOString(),
              },
            }),
          ],
        }),
      ]),
    );
    renderPage(<DashboardPage />, { server });
    const line = await screen.findByTestId("version-change");
    expect(line).toHaveTextContent("Zabbix 7.4.2 → 8.0.0");
    expect(within(line).getByRole("link")).toHaveAttribute("href", `/editor/${testId(7)}`);
    expect(screen.getByText("1 app kreeg een nieuwe versie", { exact: false })).toBeInTheDocument();
  });

  it("verbergt versiewissel en NIET getest als hun plugins uit staan", async () => {
    const server = createServer()
      .on("GET", "/api/v1/plugins/uit", () => json(["versiedetectie", "ongetest"]))
      .on("GET", "/api/v1/themes", () =>
        json({ items: [makeTheme({ id: testId(5), untested: true })], next_cursor: null }),
      )
      .on("GET", "/api/v1/services", () =>
        json([
          makeServiceSummary({
            snapshots: [
              makeSnapshotSummary({
                version_change: {
                  from_version: "7.4.2",
                  to_version: "8.0.0",
                  changed_at: new Date().toISOString(),
                },
              }),
            ],
          }),
        ]),
      );
    renderPage(<DashboardPage />, { server });
    await waitFor(() =>
      expect(server.callsTo("GET", "/api/v1/plugins/uit").length).toBeGreaterThan(0),
    );
    await waitFor(() =>
      expect(server.callsTo("GET", "/api/v1/services").length).toBeGreaterThan(0),
    );
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.queryByTestId("version-changes")).toBeNull();
    expect(screen.queryByTestId("untested-themes")).toBeNull();
  });

  it("toont hoeveel hosts geen thema hebben, met een link naar het filter (R16-2)", async () => {
    const server = createServer().on("GET", "/api/v1/hosts", () =>
      json([
        makeHost({ hostname: "*", styles: ["algemeen"] }),
        makeHost({ hostname: "a.example", styles: [] }),
        makeHost({ hostname: "b.example", styles: ["proxmox"] }),
      ]),
    );
    renderPage(<DashboardPage />, { server });
    await waitFor(() => expect(kpi("Hosts zonder thema").getByText("1")).toBeInTheDocument());
    expect(kpi("Hosts zonder thema").getByRole("link")).toHaveAttribute("href", "/hosts?zonder=1");
  });

  it("toont hoeveel hosts een fout hebben, met een link naar Hosts", async () => {
    const error = makeHostCheck({ level: "error", code: "csp_blocked" });
    const server = createServer().on("GET", "/api/v1/hosts/health", () =>
      json(
        makeHostHealthOverview({
          hosts: [
            makeHostHealth({ hostname: "*", level: "error", check: error }),
            makeHostHealth({ hostname: "a.example", level: "error", check: error }),
            makeHostHealth({ hostname: "b.example", level: "ok", check: makeHostCheck() }),
            makeHostHealth({ hostname: "c.example", level: "error", enabled: false }),
          ],
        }),
      ),
    );
    renderPage(<DashboardPage />, { server });
    await waitFor(() => expect(kpi("Hosts met fout").getByText("1")).toBeInTheDocument());
    expect(kpi("Hosts met fout").getByRole("link", { name: /Naar Hosts/ })).toHaveAttribute(
      "href",
      "/hosts?problemen=1",
    );
  });

  it("toont recent gewijzigde thema's met status en een link naar de editor", async () => {
    const server = createServer().on("GET", "/api/v1/dashboard", () =>
      json(makeDashboard({ themes_total: 2, recent })),
    );
    const { router } = renderPage(<DashboardPage />, { server });
    const row = await waitFor(() => {
      const el = document.querySelector<HTMLElement>('[data-recent="proxmox"]');
      if (!el) throw new Error("nog niet");
      return within(el);
    });
    expect(row.getByText("v4 live")).toBeInTheDocument();
    expect(row.getByText("draft gewijzigd")).toBeInTheDocument();
    expect(row.getByText("/proxmox.css")).toBeInTheDocument();
    fireEvent.click(row.getByRole("link", { name: "Proxmox openen in de editor" }));
    expect(await screen.findByTestId("editor-stub")).toHaveTextContent(testId(1));
    expect(currentUrl(router)).toBe(`/editor/${testId(1)}`);
  });

  it("zonder thema's: uitnodiging", async () => {
    renderPage(<DashboardPage />);
    expect(
      await screen.findByText("Nog geen thema's. Maak er een of importeer je CSS-bestanden."),
    ).toBeInTheDocument();
  });

  it("meldt importeerbare handgemaakte CSS-bestanden", async () => {
    const server = createServer().on("GET", "/api/v1/dashboard", () =>
      json(
        makeDashboard({
          local_files: { dir: "/srv/css-files", total: 4, importable: 3 },
        }),
      ),
    );
    renderPage(<DashboardPage />, { server });
    await screen.findByText("📂 3 handgemaakte CSS-bestanden gevonden");
    const callout = within(document.querySelector<HTMLElement>("[data-local-files-callout]")!);
    expect(callout.getByText(/uit \/srv\/css-files\./)).toBeInTheDocument();
    expect(callout.getByRole("link", { name: "Importeren" })).toHaveAttribute("href", "/import");

    const row = within(document.querySelector<HTMLElement>("[data-local-files]")!);
    expect(row.getByText("4 bestanden")).toBeInTheDocument();
    expect(row.getByText("3 importeerbaar")).toBeInTheDocument();
  });

  it("zonder importeerbare bestanden geen melding", async () => {
    const server = createServer().on("GET", "/api/v1/dashboard", () =>
      json(makeDashboard({ local_files: { dir: "/srv", total: 1, importable: 0 } })),
    );
    renderPage(<DashboardPage />, { server });
    await waitFor(() => expect(document.querySelector("[data-local-files]")).not.toBeNull());
    expect(document.querySelector("[data-local-files-callout]")).toBeNull();
  });

  it("toont de systeemstatus", async () => {
    const server = createServer().on("GET", "/readyz", () =>
      problem(503, "not_ready", { title: "Database niet bereikbaar" }),
    );
    renderPage(<DashboardPage />, { server });
    const live = within(document.querySelector<HTMLElement>('[data-health="/healthz"]')!);
    const ready = within(document.querySelector<HTMLElement>('[data-health="/readyz"]')!);
    expect(await live.findByText("ok")).toBeInTheDocument();
    expect(await ready.findByText("fout")).toBeInTheDocument();
    // Geen "Database en Redis zijn bereikbaar." onder een rode status.
    expect(ready.getByText("Geen gezond antwoord (HTTP 503).")).toBeInTheDocument();
    expect(ready.queryByText("Database en Redis zijn bereikbaar.")).toBeNull();
  });

  it("toont bij /readyz 503 welk onderdeel stuk is", async () => {
    const server = createServer().on("GET", "/readyz", () =>
      json({ status: "unavailable", checks: { database: "ok", redis: "error" } }, { status: 503 }),
    );
    renderPage(<DashboardPage />, { server });
    const ready = within(document.querySelector<HTMLElement>('[data-health="/readyz"]')!);
    expect(await ready.findByText("Niet klaar: Database: ok · Redis: fout.")).toBeInTheDocument();
    expect(ready.queryByText("Database en Redis zijn bereikbaar.")).toBeNull();
  });

  it("toont een fout als het overzicht niet laadt", async () => {
    const server = createServer().on("GET", "/api/v1/dashboard", () =>
      problem(500, "internal_error", { detail: "Database weg." }),
    );
    renderPage(<DashboardPage />, { server });
    expect(await screen.findByText("Het overzicht kon niet geladen worden")).toBeInTheDocument();
    expect(screen.getByText("Database weg.")).toBeInTheDocument();
  });

  it("knoppen naar een nieuw thema en alle thema's", () => {
    setLocale("en");
    renderPage(<DashboardPage />);
    expect(screen.getByRole("link", { name: "+ New theme" })).toHaveAttribute(
      "href",
      "/themes?new=1",
    );
  });

  it("toont de tegel Van ClusterForge met de diensten die na publicatie veranderden", async () => {
    const agent = (changed_at: string) =>
      makeSnapshotSummary({
        agent: {
          system: "clusterforge",
          app: null,
          app_version: null,
          node: null,
          cluster: null,
          path: "/",
          checked_at: changed_at,
          changed_at,
        },
      });
    const npm = makeServiceSummary({
      hostname: "npm.lan",
      snapshots: [agent("2026-11-30T12:00:00Z")],
    });
    const pve = makeServiceSummary({
      hostname: "pve.lan",
      snapshots: [agent("2026-11-20T12:00:00Z")],
    });
    const theme = (slug: string) =>
      makeTheme({
        slug,
        published_version: makeVersionSummary({ created_at: "2026-11-29T08:00:00Z" }),
      });
    const server = createServer()
      .on("GET", "/api/v1/dashboard", () => json(makeDashboard({ recent })))
      .on("GET", "/api/v1/services", () => json([npm, pve, makeServiceSummary()]))
      .on("GET", "/api/v1/themes", () =>
        json({ items: [theme("npm"), theme("pve")], next_cursor: null }),
      );
    renderPage(<DashboardPage />, { server });
    const link = await screen.findByRole("link", { name: /1 veranderd na publicatie/ });
    expect(link).toHaveAttribute("href", "/services?filter=changed");
    expect(kpi("Van ClusterForge").getByText("2")).toBeInTheDocument();
  });
});
