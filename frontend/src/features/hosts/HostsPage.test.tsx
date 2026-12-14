import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { json, noContent, problem } from "@/api/testing/fetch-mock";
import {
  makeHost,
  makeHostCheck,
  makeHostHealth,
  makeHostHealthOverview,
  makeHostOptions,
  makeTheme,
  makeServiceSummary,
  makeSnapshotSummary,
  testId,
} from "@/api/testing/fixtures";
import type { HostBinding, HostHealthOverview, HostOptions } from "@/api/types";
import { createServer, currentUrl, renderPage, toastTexts } from "@/features/themes/testing";
import { HostsPage } from "./HostsPage";

const fallback = makeHost({
  id: testId(1),
  hostname: "*",
  styles: ["algemeen"],
  scripts: ["algemeen"],
});
const proxmox = makeHost({
  id: testId(2),
  hostname: "proxmox.example",
  styles: ["algemeen", "alg-proxmox"],
  scripts: [],
  note: "Hypervisor",
});
const vault = makeHost({
  id: testId(3),
  hostname: "vault.example",
  styles: ["nord"],
  scripts: [],
  enabled: false,
});

function server(
  hosts: HostBinding[] = [fallback, proxmox, vault],
  health: HostHealthOverview = makeHostHealthOverview(),
  options: HostOptions = makeHostOptions(),
) {
  return createServer()
    .on("GET", "/api/v1/hosts", () => json(hosts))
    .on("GET", "/api/v1/hosts/options", () => json(options))
    .on("GET", "/api/v1/hosts/health", () => json(health));
}

/** ISO-tijd zoveel minuten geleden. */
function minutesAgo(minutes: number): string {
  return new Date(Date.now() - minutes * 60_000).toISOString();
}

function rows() {
  const table = screen.getByRole("table", { name: "Host-koppelingen" });
  return within(table).getAllByRole("row").slice(1);
}

/** De sectie "Zonder eigen koppeling" (onder de tabel). */
async function unboundSection() {
  const heading = await screen.findByRole("heading", { name: "Zonder eigen koppeling" });
  return within(heading.closest("section")!);
}

describe("HostsPage", () => {
  it("markeert hosts waarvan ClusterForge de pagina aanlevert, met een link naar de dienst", async () => {
    const service = makeServiceSummary({
      hostname: "Proxmox.example",
      snapshots: [makeSnapshotSummary({ agent: { system: "clusterforge", app: "proxmox" } })],
    });
    const other = makeServiceSummary({ id: testId(9), hostname: "vault.example" });
    renderPage(<HostsPage />, {
      path: "/hosts",
      server: server().on("GET", "/api/v1/services", () => json([service, other])),
    });
    const tag = await screen.findByTestId("host-clusterforge");
    expect(tag).toHaveAttribute("href", "/services?q=proxmox.example&filter=clusterforge");
    expect(screen.getAllByTestId("host-clusterforge")).toHaveLength(1);
  });

  it("linkt een thema in de stapel naar zijn editor, een los bestand niet (R17-10)", async () => {
    const nord = makeTheme({ id: testId(42), slug: "nord", name: "Nord" });
    renderPage(<HostsPage />, {
      path: "/hosts",
      server: server().on("GET", "/api/v1/themes", () =>
        json({ items: [nord], next_cursor: null }),
      ),
    });
    const links = await screen.findAllByTestId("host-theme-link");
    expect(links.every((link) => link.getAttribute("href") === `/editor/${testId(42)}`)).toBe(true);
    expect(links[0]).toHaveTextContent("nord");
  });

  it("toont de regel voor NPM en de koppelingen, met * als Standaard", async () => {
    const options = makeHostOptions({
      snippet_own_domain_script:
        "sub_filter '</head>' '<script src=\"/alg-thema/host/$host.js\" defer></script></head>';\n",
      excluded_hosts: ["auth.example", "css.example"],
    });
    renderPage(<HostsPage />, { path: "/hosts", server: server(undefined, undefined, options) });
    expect(await screen.findByRole("table", { name: "Host-koppelingen" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1, name: "Hosts" })).toBeInTheDocument();
    expect(document.querySelector("[data-snippet-code]")).toHaveTextContent("/host/$host.css");
    expect(document.querySelector("[data-snippet-own-domain]")).toHaveTextContent("/alg-thema/");
    expect(document.querySelector("[data-snippet-own-domain-script]")).toHaveTextContent(
      "/alg-thema/host/$host.js",
    );
    // Advanced op server-niveau, nooit in een location /, en de hosts die het nooit krijgen.
    expect(
      screen.getByText(/los op server-niveau: nooit binnen een location \//),
    ).toBeInTheDocument();
    expect(screen.getByText(/Nooit voor een wachtwoordkluis/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Koppelingen voor regel.py" })).toHaveAttribute(
      "href",
      "/api/v1/hosts/npm-config/overview",
    );
    const never = within(screen.getByRole("list", { name: "Hosts die nooit iets krijgen" }));
    expect(never.getAllByRole("listitem").map((li) => li.textContent)).toEqual([
      "auth.example",
      "css.example",
    ]);

    const [first, second, third] = rows();
    expect(within(first!).getByText("Standaard (*)")).toBeInTheDocument();
    // Thema's genummerd in laadvolgorde, scripts leeg → "geen script".
    expect(
      within(second!)
        .getAllByRole("listitem")
        .map((li) => li.textContent),
    ).toEqual(["1.algemeen", "2.alg-proxmox"]);
    expect(within(second!).getByText("geen script")).toBeInTheDocument();
    expect(within(second!).getByText("Hypervisor")).toBeInTheDocument();
    expect(
      within(second!).getByRole("link", { name: "CSS van proxmox.example openen" }),
    ).toHaveAttribute("href", proxmox.css_url);
    expect(within(third!).getByRole("switch", { name: "vault.example aan" })).toHaveAttribute(
      "aria-checked",
      "false",
    );
    expect(screen.getByText("3 hosts")).toBeInTheDocument();
    expect(screen.queryByText("Geen standaard ingesteld")).not.toBeInTheDocument();

    fireEvent.change(screen.getByRole("searchbox", { name: "Hosts zoeken" }), {
      target: { value: "VAULT" },
    });
    expect(rows()).toHaveLength(1);
    expect(screen.getByText("1 van 3")).toBeInTheDocument();
  });

  it("maakt een host aan met thema's in de gekozen volgorde", async () => {
    const api = server().on("POST", "/api/v1/hosts", ({ body }) =>
      json(makeHost({ id: testId(9), ...(body as Partial<HostBinding>) }), { status: 201 }),
    );
    renderPage(<HostsPage />, { path: "/hosts", server: api });
    await screen.findByRole("table", { name: "Host-koppelingen" });

    fireEvent.click(screen.getByRole("button", { name: "+ Nieuwe host" }));
    const dialog = within(await screen.findByRole("dialog", { name: "Nieuwe host" }));
    fireEvent.change(dialog.getByLabelText("Hostnaam"), { target: { value: "nas.example" } });

    const styles = dialog.getByLabelText("Thema's");
    fireEvent.change(styles, { target: { value: "algemeen" } });
    fireEvent.click(dialog.getByRole("button", { name: "Thema toevoegen" }));
    // Enter voegt ook toe, en een vrije naam mag.
    fireEvent.change(styles, { target: { value: "eigen-css" } });
    fireEvent.keyDown(styles, { key: "Enter" });
    expect(dialog.getByText("onbekend")).toBeInTheDocument();
    fireEvent.click(dialog.getByRole("button", { name: "eigen-css omhoog" }));

    fireEvent.change(dialog.getByLabelText("Scripts"), { target: { value: "extra" } });
    fireEvent.click(dialog.getByRole("button", { name: "Script toevoegen" }));
    fireEvent.change(dialog.getByLabelText("Notitie"), { target: { value: " NAS " } });
    fireEvent.click(dialog.getByRole("button", { name: "Aanmaken" }));

    await waitFor(() => expect(api.callsTo("POST", "/api/v1/hosts")).toHaveLength(1));
    expect(api.callsTo("POST", "/api/v1/hosts")[0]?.body).toEqual({
      hostname: "nas.example",
      styles: ["eigen-css", "algemeen"],
      scripts: ["extra"],
      enabled: true,
      note: "NAS",
    });
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
    expect(toastTexts()).toContainEqual({ tone: "ok", text: "nas.example toegevoegd." });
  });

  it("toont een conflict bij de hostnaam", async () => {
    const api = server().on("POST", "/api/v1/hosts", () =>
      problem(409, "host_conflict", { detail: "proxmox.example heeft al een koppeling." }),
    );
    renderPage(<HostsPage />, { path: "/hosts", server: api });
    await screen.findByRole("table", { name: "Host-koppelingen" });
    fireEvent.click(screen.getByRole("button", { name: "+ Nieuwe host" }));
    const dialog = within(await screen.findByRole("dialog", { name: "Nieuwe host" }));
    fireEvent.change(dialog.getByLabelText("Hostnaam"), { target: { value: "proxmox.example" } });
    fireEvent.click(dialog.getByRole("button", { name: "Aanmaken" }));
    expect(await dialog.findByText("proxmox.example heeft al een koppeling.")).toBeInTheDocument();
    expect(dialog.getByLabelText("Hostnaam")).toHaveAttribute("aria-invalid", "true");
  });

  it("zet een host aan of uit met dezelfde gegevens", async () => {
    const api = server().on("PUT", "/api/v1/hosts/:id", ({ body }) =>
      json({ ...vault, ...(body as Partial<HostBinding>) }),
    );
    renderPage(<HostsPage />, { path: "/hosts", server: api });
    await screen.findByRole("table", { name: "Host-koppelingen" });
    fireEvent.click(screen.getByRole("switch", { name: "vault.example aan" }));

    await waitFor(() => expect(api.callsTo("PUT")).toHaveLength(1));
    const [call] = api.callsTo("PUT");
    expect(call?.path).toBe(`/api/v1/hosts/${vault.id}`);
    expect(call?.body).toEqual({
      hostname: "vault.example",
      styles: ["nord"],
      scripts: [],
      enabled: true,
      note: null,
    });
    await waitFor(() =>
      expect(toastTexts()).toContainEqual({ tone: "ok", text: "vault.example staat aan." }),
    );
  });

  it("kiest licht/donker per host in één klik (R2-9)", async () => {
    const api = server().on("PUT", "/api/v1/hosts/:id", ({ body }) =>
      json({ ...vault, ...(body as Partial<HostBinding>) }),
    );
    renderPage(<HostsPage />, { path: "/hosts", server: api });
    await screen.findByRole("table", { name: "Host-koppelingen" });
    fireEvent.click(
      screen.getByRole("button", {
        name: "Licht of donker voor vault.example: nu 🌙 donker. Klik voor 🌓 toestel.",
      }),
    );

    await waitFor(() => expect(api.callsTo("PUT")).toHaveLength(1));
    expect(api.callsTo("PUT")[0]?.body).toMatchObject({ styles: ["nord", "alg-var-auto"] });
    await waitFor(() =>
      expect(toastTexts()).toContainEqual({ tone: "ok", text: "vault.example: 🌓 toestel." }),
    );
  });

  it("kiest een kleurvariant per host (R3-4)", async () => {
    const api = server().on("PUT", "/api/v1/hosts/:id", ({ body }) =>
      json({ ...vault, ...(body as Partial<HostBinding>) }),
    );
    renderPage(<HostsPage />, { path: "/hosts", server: api });
    await screen.findByRole("table", { name: "Host-koppelingen" });
    fireEvent.change(screen.getByRole("combobox", { name: "Kleurvariant voor vault.example" }), {
      target: { value: "nord" },
    });
    await waitFor(() => expect(api.callsTo("PUT")).toHaveLength(1));
    expect(api.callsTo("PUT")[0]?.body).toMatchObject({ styles: ["nord", "alg-var-nord"] });
    await waitFor(() =>
      expect(toastTexts()).toContainEqual({ tone: "ok", text: "vault.example: kleuren Nord." }),
    );
  });

  it("exporteert alle koppelingen als JSON (R4-3)", async () => {
    const urls = { create: URL.createObjectURL, revoke: URL.revokeObjectURL };
    URL.createObjectURL = vi.fn(() => "blob:x");
    URL.revokeObjectURL = vi.fn();
    const api = server().on(
      "GET",
      "/api/v1/hosts/export",
      () =>
        new Response('{"format":"cssthema-hosts"}', {
          headers: {
            "content-type": "application/json",
            "content-disposition": 'attachment; filename="cssthema-hosts-1.json"',
          },
        }),
    );
    renderPage(<HostsPage />, { path: "/hosts", server: api });
    await screen.findByRole("table", { name: "Host-koppelingen" });
    fireEvent.click(screen.getByRole("button", { name: "Exporteren" }));
    await waitFor(() => expect(URL.createObjectURL).toHaveBeenCalled());
    expect(api.callsTo("GET", "/api/v1/hosts/export")).toHaveLength(1);
    URL.createObjectURL = urls.create;
    URL.revokeObjectURL = urls.revoke;
  });

  it("verwijdert na bevestiging", async () => {
    const api = server().on("DELETE", "/api/v1/hosts/:id", () => noContent());
    renderPage(<HostsPage />, { path: "/hosts", server: api });
    await screen.findByRole("table", { name: "Host-koppelingen" });
    fireEvent.click(screen.getByRole("button", { name: "proxmox.example verwijderen" }));
    const dialog = within(
      await screen.findByRole("dialog", { name: "Koppeling van proxmox.example verwijderen?" }),
    );
    expect(dialog.getByText("proxmox.example volgt daarna de standaard (*).")).toBeInTheDocument();
    fireEvent.click(dialog.getByRole("button", { name: "⚡ Verwijderen" }));
    await waitFor(() => expect(api.callsTo("DELETE")).toHaveLength(1));
    expect(api.callsTo("DELETE")[0]?.path).toBe(`/api/v1/hosts/${proxmox.id}`);
  });

  it("biedt Standaard instellen aan als * ontbreekt", async () => {
    renderPage(<HostsPage />, { path: "/hosts", server: server([proxmox]) });
    expect(await screen.findByText("Geen standaard ingesteld")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Standaard instellen" }));
    const dialog = within(await screen.findByRole("dialog", { name: "Nieuwe host" }));
    expect(dialog.getByLabelText("Hostnaam")).toHaveValue("*");
  });

  it("importeert een NPM-config en toont het resultaat", async () => {
    const api = server().on("POST", "/api/v1/hosts/import", () =>
      json({
        created: ["nas.example", "git.example"],
        updated: ["proxmox.example"],
        unchanged: [],
        skipped: [{ line: 7, reason: "Geen hostnaam boven deze sub_filter." }],
      }),
    );
    renderPage(<HostsPage />, { path: "/hosts", server: api });
    await screen.findByRole("table", { name: "Host-koppelingen" });
    fireEvent.click(screen.getByRole("button", { name: "Importeren uit NPM-config" }));
    const dialog = within(
      await screen.findByRole("dialog", { name: "Importeren uit NPM-config of een export" }),
    );

    // Leeg: eerst plakken.
    fireEvent.click(dialog.getByRole("button", { name: "Importeren" }));
    expect(await dialog.findByText("Plak eerst de config.")).toBeInTheDocument();

    const text = "# nas.example\nsub_filter '</head>' '…</head>';\n";
    fireEvent.change(dialog.getByLabelText("NPM-config"), { target: { value: text } });
    fireEvent.click(dialog.getByRole("checkbox", { name: "Bestaande overschrijven" }));
    fireEvent.click(dialog.getByRole("button", { name: "Importeren" }));

    const result = within(await screen.findByRole("dialog", { name: "Import klaar" }));
    expect(api.callsTo("POST", "/api/v1/hosts/import")[0]?.body).toEqual({ text, replace: false });
    expect(result.getByRole("status")).toHaveTextContent(
      "2 nieuw · 1 aangepast · 0 ongewijzigd · 1 regel overgeslagen",
    );
    expect(result.getByText("Regel 7: Geen hostnaam boven deze sub_filter.")).toBeInTheDocument();
    expect(result.getByText("nas.example")).toBeInTheDocument();
    // Na een import wordt de lijst opnieuw opgehaald.
    await waitFor(() => expect(api.callsTo("GET", "/api/v1/hosts").length).toBeGreaterThan(1));
  });

  describe("bulkactie", () => {
    it("vervangt een thema bij de geselecteerde hosts en wist daarna de selectie", async () => {
      const api = server().on("POST", "/api/v1/hosts/bulk", () =>
        json({
          changed: ["vault.example"],
          unchanged: ["proxmox.example"],
          skipped: [],
        }),
      );
      renderPage(<HostsPage />, { path: "/hosts", server: api });
      await screen.findByRole("table", { name: "Host-koppelingen" });

      fireEvent.click(screen.getByRole("checkbox", { name: "vault.example selecteren" }));
      fireEvent.click(screen.getByRole("checkbox", { name: "proxmox.example selecteren" }));
      expect(screen.getByText("2 geselecteerd")).toBeInTheDocument();
      expect(
        (
          screen.getByRole("checkbox", {
            name: "Alle zichtbare hosts selecteren",
          }) as HTMLInputElement
        ).indeterminate,
      ).toBe(true);

      fireEvent.click(screen.getByRole("button", { name: "Bulkactie" }));
      const dialog = within(await screen.findByRole("dialog", { name: "Bulkactie" }));
      expect(dialog.getByLabelText("Welke hosts")).toHaveValue("selected");
      fireEvent.change(dialog.getByLabelText("Wat"), { target: { value: "replace-styles" } });

      // Zonder namen: eerst invullen, niets verstuurd.
      fireEvent.click(dialog.getByRole("button", { name: "Toepassen" }));
      expect(await dialog.findByText("Vul een naam in.")).toBeInTheDocument();
      expect(api.callsTo("POST", "/api/v1/hosts/bulk")).toHaveLength(0);

      fireEvent.change(dialog.getByLabelText("Naam"), { target: { value: " nord " } });
      fireEvent.change(dialog.getByLabelText("Vervangen door"), {
        target: { value: "alg-var-dracula" },
      });
      fireEvent.click(dialog.getByRole("button", { name: "Toepassen" }));

      await waitFor(() => expect(api.callsTo("POST", "/api/v1/hosts/bulk")).toHaveLength(1));
      expect(api.callsTo("POST", "/api/v1/hosts/bulk")[0]?.body).toEqual({
        hostnames: ["proxmox.example", "vault.example"],
        action: "replace",
        kind: "styles",
        name: "nord",
        replacement: "alg-var-dracula",
      });
      await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
      expect(toastTexts()).toContainEqual({ tone: "ok", text: "1 host aangepast." });
      expect(screen.queryByText("2 geselecteerd")).not.toBeInTheDocument();
      expect(screen.getByRole("checkbox", { name: "vault.example selecteren" })).not.toBeChecked();
      // Daarna wordt de lijst opnieuw opgehaald.
      await waitFor(() => expect(api.callsTo("GET", "/api/v1/hosts").length).toBeGreaterThan(1));
    });

    it("zet alle koppelingen uit (hostnames null) en meldt overgeslagen hosts", async () => {
      const api = server().on("POST", "/api/v1/hosts/bulk", () =>
        json({
          changed: ["*", "proxmox.example"],
          unchanged: ["vault.example"],
          skipped: [{ hostname: "css.example", reason: "Krijgt nooit iets." }],
        }),
      );
      renderPage(<HostsPage />, { path: "/hosts", server: api });
      await screen.findByRole("table", { name: "Host-koppelingen" });

      // Alles zichtbaar selecteren en weer wissen.
      const all = screen.getByRole("checkbox", { name: "Alle zichtbare hosts selecteren" });
      fireEvent.click(all);
      expect(screen.getByText("3 geselecteerd")).toBeInTheDocument();
      fireEvent.click(screen.getByRole("button", { name: "Selectie wissen" }));
      expect(all).not.toBeChecked();

      fireEvent.click(screen.getByRole("button", { name: "Bulkactie" }));
      const dialog = within(await screen.findByRole("dialog", { name: "Bulkactie" }));
      // Zonder selectie kan alleen "alle".
      expect(dialog.getByLabelText("Welke hosts")).toHaveValue("all");
      expect(
        dialog.getByRole("option", { name: "Alle koppelingen (3, ook de standaard)" }),
      ).toBeInTheDocument();
      fireEvent.change(dialog.getByLabelText("Wat"), { target: { value: "disable" } });
      expect(dialog.queryByLabelText("Naam")).toBeNull();
      fireEvent.click(dialog.getByRole("button", { name: "Toepassen" }));

      await waitFor(() => expect(api.callsTo("POST", "/api/v1/hosts/bulk")).toHaveLength(1));
      expect(api.callsTo("POST", "/api/v1/hosts/bulk")[0]?.body).toEqual({
        hostnames: null,
        action: "disable",
        kind: "styles",
      });
      await waitFor(() =>
        expect(toastTexts()).toContainEqual({
          tone: "err",
          text: "1 overgeslagen: css.example (Krijgt nooit iets.)",
        }),
      );
      expect(toastTexts()).toContainEqual({ tone: "ok", text: "2 hosts aangepast." });
    });
  });

  describe("gezondheid", () => {
    const health = makeHostHealthOverview({
      check_finished_at: minutesAgo(10),
      hosts: [
        makeHostHealth({ hostname: "*", level: "ok", last_seen: minutesAgo(5) }),
        makeHostHealth({
          hostname: "proxmox.example",
          level: "error",
          missing_styles: ["alg-proxmox"],
          missing_scripts: ["extra"],
          check: makeHostCheck({
            level: "error",
            code: "csp_blocked",
            detail: "De CSP van de app laat css.example niet toe.",
            checked_at: minutesAgo(10),
          }),
        }),
        makeHostHealth({
          hostname: "vault.example",
          enabled: false,
          level: "ok",
          check: makeHostCheck(),
        }),
      ],
    });

    it("toont met één knop alleen de hosts met een probleem (R3-3)", async () => {
      const { router } = renderPage(<HostsPage />, {
        path: "/hosts",
        server: server(undefined, health),
      });
      await screen.findByRole("table", { name: "Host-koppelingen" });
      const toggle = await screen.findByRole("button", { name: "⚠ Alleen problemen (1)" });
      expect(toggle).toHaveAttribute("aria-pressed", "false");
      fireEvent.click(toggle);
      expect(toggle).toHaveAttribute("aria-pressed", "true");
      expect(rows()).toHaveLength(1);
      expect(within(rows()[0]!).getByText("proxmox.example")).toBeInTheDocument();
      expect(screen.getByText("1 van 3")).toBeInTheDocument();
      expect(currentUrl(router)).toBe("/hosts?problemen=1");
    });

    it("sorteert op status: problemen eerst, en terug (R6-7)", async () => {
      renderPage(<HostsPage />, { path: "/hosts", server: server(undefined, health) });
      await screen.findByRole("table", { name: "Host-koppelingen" });
      const names = () => rows().map((row) => within(row).getAllByRole("cell")[1]!.textContent);
      const header = screen.getByRole("columnheader", { name: "Status" });
      fireEvent.click(within(header).getByRole("button"));
      expect(header).toHaveAttribute("aria-sort", "ascending");
      await waitFor(() => expect(names()[0]).toContain("proxmox.example"));
      expect(names().at(-1)).toContain("vault.example");
      fireEvent.click(within(header).getByRole("button"));
      expect(header).toHaveAttribute("aria-sort", "descending");
      expect(names()[0]).toContain("vault.example");
    });

    it("leest zoekterm en 'alleen problemen' uit de URL (R4-5)", async () => {
      const { router } = renderPage(<HostsPage />, {
        path: "/hosts?q=proxmox&problemen=1",
        server: server(undefined, health),
      });
      await screen.findByRole("table", { name: "Host-koppelingen" });
      expect(screen.getByRole("searchbox", { name: "Hosts zoeken" })).toHaveValue("proxmox");
      expect(await screen.findByRole("button", { name: "⚠ Alleen problemen (1)" })).toHaveAttribute(
        "aria-pressed",
        "true",
      );
      expect(rows()).toHaveLength(1);
      fireEvent.change(screen.getByRole("searchbox", { name: "Hosts zoeken" }), {
        target: { value: "" },
      });
      expect(currentUrl(router)).toBe("/hosts?problemen=1");
    });

    it("controleert één host opnieuw (R3-2)", async () => {
      const api = server(undefined, health).on("POST", "/api/v1/hosts/check", () =>
        json({ started: true }),
      );
      renderPage(<HostsPage />, { path: "/hosts", server: api });
      await screen.findByRole("table", { name: "Host-koppelingen" });
      fireEvent.click(
        await screen.findByRole("button", { name: "proxmox.example opnieuw controleren" }),
      );
      await waitFor(() => expect(api.callsTo("POST")).toHaveLength(1));
      expect(api.callsTo("POST")[0]?.body).toEqual({ hostnames: ["proxmox.example"] });
      await waitFor(() =>
        expect(toastTexts()).toContainEqual({
          tone: "ok",
          text: "proxmox.example wordt opnieuw gecontroleerd.",
        }),
      );
    });

    it("toont per koppeling een status met uitleg, ontbrekende delen en laatst geladen", async () => {
      renderPage(<HostsPage />, { path: "/hosts", server: server(undefined, health) });
      await screen.findByRole("table", { name: "Host-koppelingen" });
      const [first, second, third] = rows();

      await waitFor(() => expect(within(first!).getByText("In orde")).toBeInTheDocument());
      expect(first!.querySelector("[data-level]")).toHaveAttribute("data-level", "ok");
      expect(within(first!).getByText(/^Laatst geladen: 5 min/)).toBeInTheDocument();

      expect(within(second!).getByText("CSP blokkeert")).toBeInTheDocument();
      expect(second!.querySelector("[data-level]")).toHaveAttribute("data-level", "error");
      expect(
        within(second!).getByText("De CSP van de app laat css.example niet toe."),
      ).toBeInTheDocument();
      expect(within(second!).getByText("Ontbreekt: alg-proxmox, extra.js")).toBeInTheDocument();
      expect(within(second!).getByText("Nog niet geladen")).toBeInTheDocument();

      // Uitgeschakelde koppeling: "Uit", grijs.
      expect(within(third!).getByText("Uit")).toBeInTheDocument();
      expect(third!.querySelector("[data-level]")).toHaveAttribute("data-level", "off");

      expect(screen.getByText(/^Laatste controle: 10 min/)).toBeInTheDocument();
      // * en uitgeschakelde koppelingen tellen niet mee.
      expect(document.querySelector("[data-health-summary]")).toHaveTextContent(
        "Samenvatting van de controle: 0 in orde · 0 achter login · 0 met een waarschuwing · " +
          "1 met een fout",
      );
      expect(
        screen.queryByRole("heading", { name: "Zonder eigen koppeling" }),
      ).not.toBeInTheDocument();
    });

    it("toont nooit (recent) geladen en uitgesloten hosts apart", async () => {
      const stale = makeHostHealthOverview({
        hosts: [
          makeHostHealth({ hostname: "*", level: "ok" }),
          makeHostHealth({
            hostname: "proxmox.example",
            level: "warn",
            stale: true,
            last_seen: new Date(Date.now() - 20 * 86_400_000).toISOString(),
          }),
          makeHostHealth({
            hostname: "vault.example",
            enabled: false,
            excluded: true,
            check: makeHostCheck({
              level: "warn",
              code: "no_rule",
              detail: "Geen thema in de pagina.",
              content_encoding: "gzip",
            }),
          }),
        ],
      });
      renderPage(<HostsPage />, { path: "/hosts", server: server(undefined, stale) });
      await screen.findByRole("table", { name: "Host-koppelingen" });
      const [, second, third] = rows();

      await waitFor(() =>
        expect(within(second!).getByText("Nooit (recent) geladen")).toBeInTheDocument(),
      );
      expect(second!.querySelector("[data-level]")).toHaveAttribute("data-level", "warn");
      expect(within(second!).getByText(/^Al 14 dagen niet/)).toBeInTheDocument();

      expect(within(third!).getByText("Nooit (uitgesloten)")).toBeInTheDocument();
      expect(third!.querySelector("[data-level]")).toHaveAttribute("data-level", "excluded");
      expect(within(third!).getByText(/^Krijgt nooit iets/)).toBeInTheDocument();
      expect(
        within(third!).getByText("De app stuurt haar HTML gecomprimeerd (gzip)"),
      ).toBeInTheDocument();

      expect(document.querySelector("[data-health-summary]")).toHaveTextContent(
        "0 in orde · 0 achter login · 1 met een waarschuwing · 0 met een fout",
      );
    });

    it("start een controle en pollt tot ze klaar is", { timeout: 10_000 }, async () => {
      let phase: "idle" | "running" | "done" = "idle";
      const api = server()
        .on("GET", "/api/v1/hosts/health", () => {
          if (phase === "idle") return json(makeHostHealthOverview());
          if (phase === "running") {
            phase = "done"; // de volgende poll is klaar
            return json(makeHostHealthOverview({ check_running: true }));
          }
          return json(makeHostHealthOverview({ check_finished_at: minutesAgo(0) }));
        })
        .on("POST", "/api/v1/hosts/check", () => {
          phase = "running";
          return json({ started: true }, { status: 202 });
        });
      renderPage(<HostsPage />, { path: "/hosts", server: api });
      expect(await screen.findByText("Nog niet gecontroleerd")).toBeInTheDocument();

      fireEvent.click(screen.getByRole("button", { name: "Alles controleren" }));
      const busy = await screen.findByRole("button", { name: "Controleren…" });
      expect(busy).toBeDisabled();
      expect(api.callsTo("POST", "/api/v1/hosts/check")).toHaveLength(1);
      await waitFor(() =>
        expect(toastTexts()).toContainEqual({ tone: "ok", text: "Controle gestart." }),
      );

      expect(
        await screen.findByRole("button", { name: "Alles controleren" }, { timeout: 5000 }),
      ).toBeEnabled();
      expect(screen.getByText(/^Laatste controle:/)).toBeInTheDocument();
    });

    it("toont hosts zonder eigen koppeling, met koppelen en vergeten", async () => {
      const seen = makeHostHealthOverview({
        hosts: [
          makeHostHealth({ hostname: "*", level: "ok" }),
          makeHostHealth({ hostname: "git.example", bound: false, last_seen: minutesAgo(3) }),
        ],
      });
      let forgotten = false;
      const api = server(undefined, seen)
        .on("GET", "/api/v1/hosts/health", () =>
          json(forgotten ? { ...seen, hosts: seen.hosts.slice(0, 1) } : seen),
        )
        .on("DELETE", "/api/v1/hosts/seen/:hostname", () => {
          forgotten = true;
          return noContent();
        });
      renderPage(<HostsPage />, { path: "/hosts", server: api });

      const section = await unboundSection();
      expect(section.getByText("git.example")).toBeInTheDocument();
      expect(section.getByText(/^Laatst geladen: 3 min/)).toBeInTheDocument();

      // Koppeling maken: de dialoog met de hostnaam en wat * nu geeft.
      fireEvent.click(section.getByRole("button", { name: "Koppeling maken voor git.example" }));
      const dialog = within(await screen.findByRole("dialog", { name: "Nieuwe host" }));
      expect(dialog.getByLabelText("Hostnaam")).toHaveValue("git.example");
      fireEvent.click(dialog.getByRole("button", { name: "Annuleren" }));
      await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());

      fireEvent.click(section.getByRole("button", { name: "git.example vergeten" }));
      await waitFor(() => expect(api.callsTo("DELETE")).toHaveLength(1));
      expect(api.callsTo("DELETE")[0]?.path).toBe("/api/v1/hosts/seen/git.example");
      await waitFor(() =>
        expect(
          screen.queryByRole("heading", { name: "Zonder eigen koppeling" }),
        ).not.toBeInTheDocument(),
      );
      expect(toastTexts()).toContainEqual({ tone: "ok", text: "git.example vergeten." });
    });

    it("toont diensten die * volgen met hun controle, en vergeet alle niet-gekoppelde", async () => {
      const overview = makeHostHealthOverview({
        hosts: [
          makeHostHealth({ hostname: "*", level: "ok" }),
          makeHostHealth({ hostname: "git.example", bound: false, last_seen: minutesAgo(3) }),
          makeHostHealth({
            hostname: "nas.example",
            bound: false,
            service: true,
            level: "error",
            check: makeHostCheck({
              level: "error",
              code: "unreachable",
              detail: "Niet bereikbaar.",
              http_status: null,
            }),
          }),
        ],
      });
      let forgotten = false;
      const api = server(undefined, overview)
        .on("GET", "/api/v1/hosts/health", () =>
          json(
            forgotten
              ? { ...overview, hosts: overview.hosts.filter((h) => h.hostname !== "git.example") }
              : overview,
          ),
        )
        .on("DELETE", "/api/v1/hosts/seen", () => {
          forgotten = true;
          return noContent();
        });
      renderPage(<HostsPage />, { path: "/hosts", server: api });

      const section = await unboundSection();
      const nas = section.getByText("nas.example").closest("li")!;
      expect(within(nas).getByText("dienst")).toBeInTheDocument();
      expect(within(nas).getByText("Onbereikbaar")).toBeInTheDocument();
      // Een dienst komt uit de import, niet uit "laatst geladen": niets te vergeten.
      expect(within(nas).queryByRole("button", { name: /vergeten/ })).toBeNull();
      // De dienst telt mee in de samenvatting.
      expect(document.querySelector("[data-health-summary]")).toHaveTextContent("1 met een fout");

      fireEvent.click(section.getByRole("button", { name: "Niet-gekoppelde vergeten" }));
      await waitFor(() => expect(api.callsTo("DELETE", "/api/v1/hosts/seen")).toHaveLength(1));
      await waitFor(() => expect(screen.queryByText("git.example")).not.toBeInTheDocument());
      expect(screen.getByText("nas.example")).toBeInTheDocument();
      expect(toastTexts()).toContainEqual({
        tone: "ok",
        text: "Hosts zonder eigen koppeling vergeten.",
      });
    });
  });
  it("toont het vaste NPM-blok per host en wisselt van variant", async () => {
    const seen: string[] = [];
    const api = server().on("GET", "/api/v1/hosts/npm-config", ({ url }) => {
      const variant = url.searchParams.get("variant") ?? "main";
      seen.push(`${url.searchParams.get("hostname")}:${variant}`);
      const href =
        variant === "main" ? "https://css.example/alg-proxmox.css" : "/alg-thema/alg-proxmox.css";
      return json({
        hostname: "proxmox.example",
        matched: "proxmox.example",
        enabled: true,
        excluded: false,
        variant,
        styles: ["algemeen", "alg-proxmox"],
        scripts: [],
        fingerprint: "0123abcd",
        missing: variant === "main" ? ["alg-proxmox"] : [],
        block: `# cssthema: proxmox.example (vaste links)\nsub_filter '</head>' '<link rel="stylesheet" href="${href}"></head>';\n# /cssthema\n`,
        reason: "",
      });
    });
    renderPage(<HostsPage />, { path: "/hosts", server: api });
    await screen.findByRole("table", { name: "Host-koppelingen" });
    const [first, second] = rows();
    expect(
      within(first!).queryByRole("button", { name: /NPM-config van/ }),
    ).not.toBeInTheDocument();
    fireEvent.click(
      within(second!).getByRole("button", { name: "NPM-config van proxmox.example kopiëren" }),
    );
    const dialog = within(
      await screen.findByRole("dialog", { name: "NPM-config voor proxmox.example" }),
    );
    await waitFor(() =>
      expect(document.querySelector("[data-npm-config-block]")).toHaveTextContent(
        "https://css.example/alg-proxmox.css",
      ),
    );
    expect(dialog.getByText(/eigen koppeling/)).toBeInTheDocument();
    expect(document.querySelector("[data-npm-config-missing]")).toHaveTextContent("alg-proxmox");
    fireEvent.change(dialog.getByLabelText("Variant"), { target: { value: "own_domain" } });
    await waitFor(() =>
      expect(document.querySelector("[data-npm-config-block]")).toHaveTextContent(
        "/alg-thema/alg-proxmox.css",
      ),
    );
    expect(seen).toEqual(["proxmox.example:main", "proxmox.example:own_domain"]);
  });

  it("legt uit waarom een host geen NPM-blok krijgt", async () => {
    const api = server().on("GET", "/api/v1/hosts/npm-config", () =>
      json({
        hostname: "vault.example",
        matched: "vault.example",
        enabled: false,
        excluded: false,
        variant: "main",
        styles: ["nord"],
        scripts: [],
        fingerprint: "0123abcd",
        block: "",
        reason: "De koppeling vault.example staat uit.",
        missing: [],
      }),
    );
    renderPage(<HostsPage />, { path: "/hosts", server: api });
    await screen.findByRole("table", { name: "Host-koppelingen" });
    fireEvent.click(screen.getByRole("button", { name: "NPM-config van vault.example kopiëren" }));
    expect(await screen.findByText("De koppeling vault.example staat uit.")).toBeInTheDocument();
    const dialog = within(screen.getByRole("dialog", { name: "NPM-config voor vault.example" }));
    expect(dialog.getByRole("button", { name: "Blok kopiëren" })).toBeDisabled();
  });

  it("huisstijl: de e-mails van het themapakket bekijken", async () => {
    const api = server()
      .on("POST", "/api/v1/hosts/huisstijl", () =>
        json({ applied: false, hosts: [], publish: [], missing: [] }),
      )
      .on("GET", "/api/v1/hosts/huisstijl/pakket/emails", () =>
        json([
          { name: "cssthema-wachtwoord-vergeten.html", html: "<p>Hallo Jonas</p>" },
          { name: "cssthema-uitnodiging.html", html: "<p>Uitnodiging</p>" },
        ]),
      );
    renderPage(<HostsPage />, { path: "/hosts", server: api });
    await screen.findByRole("table", { name: "Host-koppelingen" });
    fireEvent.click(screen.getByRole("button", { name: /Huisstijl op alle hosts/ }));
    const dialog = within(await screen.findByRole("dialog", { name: "Huisstijl op alle hosts" }));
    fireEvent.click(dialog.getByRole("button", { name: "E-mails bekijken" }));
    const frame = await screen.findByTitle("Voorbeeld van cssthema-wachtwoord-vergeten.html");
    expect(frame.getAttribute("sandbox")).toBe("");
    expect(frame.getAttribute("srcdoc")).toContain("Hallo Jonas");
    fireEvent.change(screen.getByTestId("email-choice"), {
      target: { value: "cssthema-uitnodiging.html" },
    });
    expect(screen.getByTitle("Voorbeeld van cssthema-uitnodiging.html")).toBeInTheDocument();
  });

  it("huisstijl: droge run, dan toepassen op de getoonde hosts", async () => {
    const plan = {
      applied: false,
      hosts: [
        {
          hostname: "proxmox.example",
          action: "update",
          app: "Proxmox VE",
          before: { styles: ["algemeen", "alg-proxmox"], scripts: [] },
          after: { styles: ["algemeen", "huisstijl", "alg-proxmox", "hs-proxmox"], scripts: [] },
          reason: null,
        },
        {
          hostname: "authentik.example",
          action: "skip",
          app: "Authentik",
          before: null,
          after: null,
          reason: "Brand CSS",
        },
      ],
      publish: ["huisstijl", "hs-proxmox"],
      missing: [],
    };
    const api = server().on("POST", "/api/v1/hosts/huisstijl", ({ body }) =>
      json({ ...plan, applied: (body as { apply: boolean }).apply }),
    );
    renderPage(<HostsPage />, { path: "/hosts", server: api });
    await screen.findByRole("table", { name: "Host-koppelingen" });

    fireEvent.click(screen.getByRole("button", { name: /Huisstijl op alle hosts/ }));
    const dialog = within(await screen.findByRole("dialog", { name: "Huisstijl op alle hosts" }));
    expect(await dialog.findByText("+hs-proxmox")).toBeInTheDocument();
    expect(dialog.queryByText("authentik.example")).not.toBeInTheDocument();
    expect(api.callsTo("POST", "/api/v1/hosts/huisstijl")[0]?.body).toEqual({
      apply: false,
      remove: false,
      light: null,
      extra_hostnames: null,
    });

    // Licht/donker volgens het toestel: nieuwe droge run met light=auto.
    fireEvent.change(dialog.getByLabelText("Licht of donker"), { target: { value: "auto" } });
    await waitFor(() => expect(api.callsTo("POST", "/api/v1/hosts/huisstijl")).toHaveLength(2));
    expect(api.callsTo("POST", "/api/v1/hosts/huisstijl")[1]?.body).toMatchObject({
      apply: false,
      light: "auto",
    });
    expect(await dialog.findByText("+hs-proxmox")).toBeInTheDocument();

    fireEvent.click(dialog.getByRole("button", { name: "Toepassen op 1 host" }));
    await waitFor(() => expect(api.callsTo("POST", "/api/v1/hosts/huisstijl")).toHaveLength(3));
    expect(api.callsTo("POST", "/api/v1/hosts/huisstijl")[2]?.body).toEqual({
      apply: true,
      remove: false,
      light: "auto",
      hostnames: ["proxmox.example"],
      extra_hostnames: null,
    });
    await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  });

  it("uit NPM: vraagt de 2FA-code en toont de staat van de regel", async () => {
    const api = server().on("POST", "/api/v1/hosts/npm", ({ body }) =>
      (body as { code: string | null }).code
        ? json({
            requires_2fa: false,
            challenge_token: null,
            hosts: [
              {
                id: 1,
                hostnames: ["jellyfin.example"],
                enabled: true,
                forward: "http://192.0.2.5:8096",
                rule: "none",
                excluded: false,
              },
            ],
          })
        : json({ requires_2fa: true, challenge_token: "ch", hosts: [] }),
    );
    renderPage(<HostsPage />, { path: "/hosts", server: api });
    await screen.findByRole("table", { name: "Host-koppelingen" });

    fireEvent.click(screen.getByRole("button", { name: /Uit NPM/ }));
    const dialog = within(
      await screen.findByRole("dialog", { name: "Proxy hosts uit Nginx Proxy Manager" }),
    );
    fireEvent.change(dialog.getByLabelText("Adres van de NPM-beheerpagina"), {
      target: { value: "http://npm.lan:81" },
    });
    fireEvent.change(dialog.getByLabelText("E-mailadres"), { target: { value: "a@b.be" } });
    fireEvent.change(dialog.getByLabelText("Wachtwoord"), { target: { value: "geheim" } });
    fireEvent.click(dialog.getByRole("button", { name: "Ophalen" }));

    const codeField = await dialog.findByLabelText("Code uit je authenticator-app");
    fireEvent.change(codeField, { target: { value: "123 456" } });
    fireEvent.click(dialog.getByRole("button", { name: "Code bevestigen" }));

    expect(await dialog.findByText("jellyfin.example")).toBeInTheDocument();
    expect(dialog.getByText("geen regel")).toBeInTheDocument();
    expect(api.callsTo("POST", "/api/v1/hosts/npm")[1]?.body).toMatchObject({
      challenge_token: "ch",
      code: "123456",
    });
  });

  it("kopieert een hostnaam met één klik (R11-6)", async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", { value: { writeText }, configurable: true });
    renderPage(<HostsPage />, { path: "/hosts", server: server() });
    fireEvent.click(await screen.findByRole("button", { name: "Kopieer proxmox.example" }));
    await waitFor(() => expect(writeText).toHaveBeenCalledWith("proxmox.example"));
    await waitFor(() =>
      expect(toastTexts()).toContainEqual({ tone: "ok", text: "proxmox.example gekopieerd" }),
    );
    // De standaardregel (*) heeft geen kopieerknop.
    expect(screen.queryByRole("button", { name: "Kopieer *" })).toBeNull();
  });

  it("filtert op hosts zonder thema, in de adresbalk (R12-4)", async () => {
    const bare = makeHost({ id: testId(7), hostname: "kaal.example", styles: [], scripts: [] });
    const { router } = renderPage(<HostsPage />, {
      path: "/hosts",
      server: server([fallback, proxmox, bare]),
    });
    fireEvent.click(await screen.findByRole("button", { name: /Zonder thema \(1\)/ }));
    await waitFor(() => expect(currentUrl(router)).toBe("/hosts?zonder=1"));
    const table = await screen.findByRole("table");
    expect(within(table).getByText("kaal.example")).toBeInTheDocument();
    expect(within(table).queryByText("proxmox.example")).toBeNull();
  });

  it("filtert op uitgeschakelde hosts, in de adresbalk (R16-3)", async () => {
    const off = makeHost({ id: testId(8), hostname: "uit.example", enabled: false });
    const { router } = renderPage(<HostsPage />, {
      path: "/hosts",
      server: server([fallback, proxmox, off]),
    });
    fireEvent.click(await screen.findByRole("button", { name: /Uitgeschakeld \(1\)/ }));
    await waitFor(() => expect(currentUrl(router)).toBe("/hosts?uit=1"));
    const table = await screen.findByRole("table");
    expect(within(table).getByText("uit.example")).toBeInTheDocument();
    expect(within(table).queryByText("proxmox.example")).toBeNull();
  });

  it("sorteert op aantal thema's (R13-4)", async () => {
    renderPage(<HostsPage />, { path: "/hosts", server: server() });
    await screen.findByRole("table", { name: "Host-koppelingen" });
    const names = () => rows().map((row) => within(row).getAllByRole("cell")[1]!.textContent);
    const header = screen.getByRole("columnheader", { name: "Thema's" });
    fireEvent.click(within(header).getByRole("button"));
    await waitFor(() => expect(names().at(-1)).toContain("proxmox.example"));
    fireEvent.click(within(header).getByRole("button"));
    expect(names()[0]).toContain("proxmox.example");
  });
});
