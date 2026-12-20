import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { json } from "@/api/testing/fetch-mock";
import { createServer, renderPage, toastTexts } from "@/features/themes/testing";
import { OverSection } from "./OverSection";

const COMMIT = "c".repeat(40);

function info(mode: string, extra: Record<string, unknown> = {}) {
  return {
    build: {
      version: "1.0.0",
      commit: "a".repeat(40),
      commit_short: "aaaaaaa",
      built_at: "2026-12-13T10:00:00Z",
      built_at_source: "build",
    },
    install: {
      mode,
      source: "detectie",
      marker: "/etc/cf-cssthema",
      self_update: mode === "debian",
      missing: [],
      app_dir: "/opt/cssthema",
      update_command:
        mode === "debian"
          ? "bash /opt/cssthema/deploy/debian/install.sh"
          : mode === "docker"
            ? "docker compose -f docker/compose/docker-compose.yml pull"
            : null,
    },
    repo: "acme/cssthema",
    repo_source: "standaard",
    api_url: "https://api.github.com",
    api_url_source: "standaard",
    docs_url: "https://docs.test",
    docs_url_source: "dashboard",
    coffee_url: "",
    coffee_url_source: "standaard",
    sponsor_url: "",
    sponsor_url_source: "standaard",
    prerelease: false,
    ...extra,
  };
}

const releases = {
  repo: "acme/cssthema",
  checked_at: "2026-12-13T11:00:00Z",
  current_version: "1.0.0",
  latest: {
    tag: "v1.2.0",
    name: "1.2.0",
    version: "1.2.0",
    published_at: "2026-12-12T08:00:00Z",
    url: "https://github.com/acme/cssthema/releases/tag/v1.2.0",
    notes: "## Nieuw\n- <b>geen html</b>",
    prerelease: false,
    branch: "main",
    newer: true,
    installable: true,
  },
  latest_commit: COMMIT,
  update_available: true,
  releases: [] as unknown[],
  error: null,
};
releases.releases = [releases.latest];

function server(mode: string, extra: Record<string, unknown> = {}) {
  return createServer()
    .on("GET", "/api/v1/plugins/uit", () => json([]))
    .on("GET", "/api/v1/over", () => json(info(mode, extra)))
    .on("GET", "/api/v1/over/releases", () => json(releases))
    .on("GET", "/api/v1/over/update", () => json({ state: "geen", log: [] }))
    .on("GET", "/api/v1/over/crashlog", () => json(crashlog));
}

const crashlog = {
  enabled: true,
  total: 1,
  entries: [
    {
      timestamp: "2026-12-19T06:00:00Z",
      level: "error",
      logger: "cssthema.worker",
      event: "job_failed",
      exception: "Traceback ...\nValueError: kapot",
      host: "node1",
      rol: "worker",
      request_id: null,
      extra: { job: "hostcontrole" },
    },
  ],
};

function open() {
  fireEvent.click(screen.getByText("Over & updates"));
}

describe("OverSection (Beheer)", () => {
  it("blokkeert de zelfupdate onder ClusterForge en toont de exacte stappen", async () => {
    renderPage(<OverSection />, { server: server("clusterforge") });
    expect(await screen.findByTestId("over-available")).toHaveTextContent("v1.2.0");
    open();
    const cf = await screen.findByTestId("over-clusterforge");
    expect(cf).toHaveTextContent("Niet via hier updaten");
    expect(within(cf).getByTestId("over-cf-tag")).toHaveTextContent("v1.2.0");
    expect(within(cf).getByTestId("over-cf-commit")).toHaveTextContent(COMMIT);
    expect(within(cf).getByTestId("over-cf-branch")).toHaveTextContent("main");
    expect(cf).toHaveTextContent("Toepassen");
    expect(screen.queryByTestId("over-start")).toBeNull();
    // Release-notes als tekst, nooit als HTML.
    expect(screen.getByText(/<b>geen html<\/b>/)).toBeInTheDocument();
    expect(screen.getByTestId("over-docs")).toHaveAttribute("href", "https://docs.test");
    expect(screen.queryByTestId("over-coffee")).toBeNull();
  });

  it("toont de sponsor- en coffee-knop met tekst als er een URL is", async () => {
    renderPage(<OverSection />, {
      server: server("docker", {
        coffee_url: "https://buymeacoffee.com/x",
        sponsor_url: "https://github.com/sponsors/x",
      }),
    });
    await screen.findByTestId("over-available");
    open();
    const coffee = await screen.findByTestId("over-coffee");
    expect(coffee).toHaveTextContent("Koop me een koffie als je updates");
    expect(screen.getByTestId("over-coffee-link")).toHaveAttribute(
      "href",
      "https://buymeacoffee.com/x",
    );
    expect(screen.getByTestId("over-sponsor")).toHaveAttribute(
      "href",
      "https://github.com/sponsors/x",
    );
    expect(screen.getByTestId("over-docker")).toHaveTextContent("docker compose");
  });

  it("vraagt een zelfupdate aan met wachtwoord, code en proefdraaien", async () => {
    const api = server("debian").on("POST", "/api/v1/over/update", () =>
      json({ state: "aangevraagd", tag: "v1.2.0", dry_run: true, log: [] }, { status: 202 }),
    );
    renderPage(<OverSection />, { server: api });
    await screen.findByTestId("over-available");
    open();
    expect(await screen.findByTestId("over-start")).toBeDisabled();
    fireEvent.change(screen.getByTestId("over-password"), { target: { value: "geheim" } });
    fireEvent.change(screen.getByTestId("over-code"), { target: { value: "123456" } });
    fireEvent.click(screen.getByText(/Proefdraaien/));
    expect(screen.getByTestId("over-start")).toHaveTextContent("Update naar v1.2.0 controleren");
    fireEvent.click(screen.getByTestId("over-start"));
    await waitFor(() => expect(api.callsTo("POST", "/api/v1/over/update")).toHaveLength(1));
    expect(api.callsTo("POST", "/api/v1/over/update")[0]?.body).toEqual({
      tag: "v1.2.0",
      password: "geheim",
      code: "123456",
      dry_run: true,
    });
    await waitFor(() =>
      expect(toastTexts().map((item) => item.text)).toContain(
        "Update aangevraagd. Volg de voortgang hieronder.",
      ),
    );
    expect(await screen.findByTestId("over-status")).toHaveTextContent("aangevraagd");
  });

  it("verdwijnt als de plugin uit staat", async () => {
    const api = createServer().on("GET", "/api/v1/plugins/uit", () => json(["updates"]));
    const { container } = renderPage(<OverSection />, { server: api });
    await waitFor(() => expect(api.callsTo("GET", "/api/v1/plugins/uit")).toHaveLength(1));
    expect(container.textContent).toBe("");
    expect(api.callsTo("GET", "/api/v1/over")).toHaveLength(0);
  });

  it("toont het crashlog, zet het uit, maakt het leeg en linkt naar export en GitHub", async () => {
    const api = server("docker")
      .on("PUT", "/api/v1/over/crashlog", () => json({ ...crashlog, enabled: false }))
      .on("DELETE", "/api/v1/over/crashlog", () => json({ enabled: false, total: 0, entries: [] }));
    renderPage(<OverSection />, { server: api });
    await screen.findByTestId("over-available");
    open();
    const block = await screen.findByTestId("over-crashlog");
    expect(await within(block).findByTestId("over-crash-count")).toHaveTextContent(
      "1 fout bewaard.",
    );
    expect(within(block).getByTestId("over-crash-entries")).toHaveTextContent("job_failed");
    expect(within(block).getByTestId("over-crash-export")).toHaveAttribute(
      "href",
      "/api/v1/over/crashlog/export",
    );
    expect(within(block).getByTestId("over-crash-issue")).toHaveAttribute(
      "href",
      "https://github.com/acme/cssthema/issues/new?template=bug_report.yml&version=1.0.0",
    );

    fireEvent.click(within(block).getByLabelText("Fouten bijhouden"));
    await waitFor(() => expect(api.callsTo("PUT", "/api/v1/over/crashlog")).toHaveLength(1));
    expect(api.callsTo("PUT", "/api/v1/over/crashlog")[0]?.body).toEqual({ enabled: false });

    fireEvent.click(within(block).getByTestId("over-crash-clear"));
    await waitFor(() =>
      expect(within(block).getByTestId("over-crash-count")).toHaveTextContent(
        "Geen fouten bewaard.",
      ),
    );
    // Docker: ook de uitleg voor wie ClusterForge gebruikt.
    expect(screen.getByTestId("over-cf-note")).toHaveTextContent("Gebruik je ClusterForge?");
  });

  it("toont het log van een lopende update live", async () => {
    const api = server("debian").on("GET", "/api/v1/over/update", () =>
      json({
        state: "bezig",
        tag: "v1.2.0",
        started_at: new Date().toISOString(),
        step: "back-up",
        log: ["back-up gestart", "database gedumpt"],
      }),
    );
    renderPage(<OverSection />, { server: api });
    await screen.findByTestId("over-available");
    open();
    const live = await screen.findByTestId("over-live-log");
    expect(live).toHaveTextContent("live");
    expect(live).toHaveTextContent("database gedumpt");
  });
});
