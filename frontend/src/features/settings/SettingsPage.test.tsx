import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { json, problem } from "@/api/testing/fetch-mock";
import { createServer, renderPage, toastTexts } from "@/features/themes/testing";
import { SettingsPage } from "./SettingsPage";

const key = {
  id: "00000000-0000-7000-8000-0000000000a1",
  user_id: "00000000-0000-7000-8000-000000000001",
  name: "zabbix",
  prefix: "0123abcd",
  scopes: ["themes:read"],
  expires_at: null,
  last_used_at: null,
  revoked_at: null,
  created_at: "2026-11-29T10:00:00Z",
};

describe("SettingsPage (Beheer)", () => {
  it("leest de filter van het audit log uit de adresbalk (R7-8)", async () => {
    const server = createServer()
      .on("GET", "/api/v1/api-keys", () => json([]))
      .on("GET", "/api/v1/audit", () => json({ items: [], next_before_id: null }));
    renderPage(<SettingsPage />, { server, path: "/settings?audit=theme." });
    expect(await screen.findByLabelText("Audit log filteren op actie")).toHaveValue("theme.");
    await waitFor(() =>
      expect(
        server
          .callsTo("GET", "/api/v1/audit")
          .some((call) => call.url.searchParams.get("action") === "theme."),
      ).toBe(true),
    );
  });

  it("filtert het audit log op wie het deed na een klik op de naam (R9-7)", async () => {
    const actorId = "00000000-0000-7000-8000-000000000001";
    const server = createServer()
      .on("GET", "/api/v1/api-keys", () => json([]))
      .on("GET", "/api/v1/audit", () =>
        json({
          items: [
            {
              id: 1,
              at: "2026-11-30T10:00:00Z",
              actor_user_id: actorId,
              actor_name: "Jonas",
              actor_api_key_id: null,
              action: "theme.update",
              entity_type: "theme",
              entity_id: null,
              ip: null,
              request_id: null,
              changes: null,
            },
          ],
          next_before_id: null,
        }),
      );
    renderPage(<SettingsPage />, { server, path: "/settings?audit=theme." });
    fireEvent.click(await screen.findByRole("button", { name: "Jonas" }));
    await waitFor(() =>
      expect(
        server
          .callsTo("GET", "/api/v1/audit")
          .some((call) => call.url.searchParams.get("actor") === actorId),
      ).toBe(true),
    );
    const chip = await screen.findByRole("button", { name: "Filter op wie weghalen" });
    expect(chip).toHaveTextContent("Alleen Jonas");
    fireEvent.click(chip);
    await waitFor(() =>
      expect(screen.queryByRole("button", { name: "Filter op wie weghalen" })).toBeNull(),
    );
  });

  it("toont de versie, maakt een key en toont het geheim één keer", async () => {
    const server = createServer()
      .on("GET", "/api/v1/api-keys", () => json([key]))
      .on("GET", "/api/v1/audit", () => json({ items: [], next_before_id: null }))
      .on(
        "POST",
        "/api/v1/api-keys",
        () => json({ ...key, name: "ci", secret: "ct_0123abcd_geheim" }, { status: 201 }), // gitleaks:allow (testwaarde)
      );
    renderPage(<SettingsPage />, { server, path: "/settings" });

    expect(await screen.findByTestId("app-version")).toHaveTextContent("cssthema test (test)");
    expect(await screen.findByText("zabbix")).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Naam"), { target: { value: "ci" } });
    fireEvent.click(screen.getByRole("button", { name: "Key maken" }));

    expect(await screen.findByTestId("api-key-secret")).toHaveTextContent("ct_0123abcd_geheim");
    await waitFor(() => expect(server.callsTo("POST", "/api/v1/api-keys")).toHaveLength(1));
    expect(server.callsTo("POST", "/api/v1/api-keys")[0]!.body).toEqual({
      name: "ci",
      scopes: ["themes:read"],
      expires_at: null,
    });
  });

  it("hernoemt een key in de tabel (R10-6)", async () => {
    const server = createServer()
      .on("GET", "/api/v1/api-keys", () => json([key]))
      .on("GET", "/api/v1/audit", () => json({ items: [], next_before_id: null }))
      .on("PATCH", "/api/v1/api-keys/:id", () => json({ ...key, name: "monitoring" }));
    renderPage(<SettingsPage />, { server, path: "/settings" });
    fireEvent.click(await screen.findByRole("button", { name: "zabbix hernoemen" }));
    const input = screen.getByLabelText("Nieuwe naam voor zabbix");
    fireEvent.change(input, { target: { value: " monitoring " } });
    fireEvent.click(screen.getByRole("button", { name: "Bewaren" }));
    await waitFor(() => expect(server.callsTo("PATCH", "/api/v1/api-keys/:id")).toHaveLength(1));
    expect(server.callsTo("PATCH", "/api/v1/api-keys/:id")[0]!.body).toEqual({
      name: "monitoring",
    });
    await waitFor(() => expect(screen.queryByLabelText("Nieuwe naam voor zabbix")).toBeNull());
  });

  it("markeert keys die 90 dagen niet gebruikt zijn (R6-4)", async () => {
    const server = createServer()
      .on("GET", "/api/v1/api-keys", () =>
        json([{ ...key, name: "oud", created_at: "2020-01-01T00:00:00Z", last_used_at: null }]),
      )
      .on("GET", "/api/v1/audit", () => json({ items: [], next_before_id: null }));
    renderPage(<SettingsPage />, { server, path: "/settings" });
    expect(await screen.findByText("90 d ongebruikt")).toBeInTheDocument();
    expect(document.querySelector("[data-stale-keys]")).toHaveTextContent(
      "1 key is al 90 dagen niet gebruikt.",
    );
  });

  it("downloadt de audit-log als CSV met de filters van de lijst (R3-10, R10-7)", async () => {
    const urls = { create: URL.createObjectURL, revoke: URL.revokeObjectURL };
    URL.createObjectURL = vi.fn(() => "blob:x");
    URL.revokeObjectURL = vi.fn();
    const server = createServer()
      .on("GET", "/api/v1/api-keys", () => json([]))
      .on("GET", "/api/v1/audit", () => json({ items: [], next_before_id: null }))
      .on(
        "GET",
        "/api/v1/audit/export.csv",
        () =>
          new Response("id,tijd\n", {
            headers: {
              "content-type": "text/csv",
              "content-disposition": 'attachment; filename="cssthema-audit-1.csv"',
            },
          }),
      );
    renderPage(<SettingsPage />, { server, path: "/settings" });
    fireEvent.change(await screen.findByLabelText("Audit log filteren op actie"), {
      target: { value: "theme." },
    });
    fireEvent.change(screen.getByLabelText("Vanaf"), { target: { value: "2026-11-01" } });
    fireEvent.click(screen.getByRole("button", { name: "⬇ CSV downloaden" }));
    await waitFor(() => expect(server.callsTo("GET", "/api/v1/audit/export.csv")).toHaveLength(1));
    const [call] = server.callsTo("GET", "/api/v1/audit/export.csv");
    expect(call?.url.searchParams.get("action")).toBe("theme.");
    expect(call?.url.searchParams.get("since")).toBe("2026-11-01");
    expect(call?.url.searchParams.has("until")).toBe(false);
    // dezelfde periode geldt voor de lijst
    expect(
      server
        .callsTo("GET", "/api/v1/audit")
        .some((c) => c.url.searchParams.get("since") === "2026-11-01"),
    ).toBe(true);
    await waitFor(() => expect(URL.createObjectURL).toHaveBeenCalled());
    URL.createObjectURL = urls.create;
    URL.revokeObjectURL = urls.revoke;
  });

  it("toont systeeminfo voor een Admin (R4-10)", async () => {
    const server = createServer()
      .on("GET", "/api/v1/api-keys", () => json([]))
      .on("GET", "/api/v1/audit", () => json({ items: [], next_before_id: null }))
      .on("GET", "/api/v1/system", () =>
        json({
          version: "1.4.0",
          commit: "1daad6fbc357ec61ec6bf51ddaf22d3bda7b139a",
          commit_short: "1daad6f",
          environment: "production",
          python: "3.13.1",
          auth_mode: "oidc",
          postgres_version: "17.2",
          database_bytes: 12 * 1024 * 1024,
          migration: "0006",
          redis_version: "7.2.4",
          redis_memory_bytes: 2048,
          backup_expected: true,
          backup_at: "2026-11-30T03:15:00Z",
          backup_check_at: null,
          themes: 60,
          versions: 412,
          sso_enabled: true,
          sso_reachable: false,
          sso_ms: 3001,
          sso_error: "ConnectError",
          disks: [
            {
              name: "css-files",
              path: "/var/lib/cssthema/css-files",
              exists: true,
              total_bytes: 8 * 1024 ** 3,
              free_bytes: 2 * 1024 ** 3,
            },
            { name: "storage", path: "/var/lib/cssthema/storage", exists: false },
          ],
        }),
      );
    renderPage(<SettingsPage />, { server, path: "/settings" });
    const info = await screen.findByTestId("system-info");
    expect(info).toHaveTextContent("1.4.0 · 1daad6f (production) · Python 3.13.1 · oidc");
    // Webcheck 13/12: na een update zie je welke build draait, ook bovenaan.
    expect(screen.getByTestId("app-version")).toHaveTextContent("cssthema test · 1daad6f (test)");
    expect(info).toHaveTextContent("17.2 · database 12");
    expect(info).toHaveTextContent("migratie 0006");
    expect(info).toHaveTextContent("60 thema's, 412 versies");
    expect(screen.getByTestId("system-backup")).toHaveTextContent("proefterugzetting nog nooit");
    expect(screen.getByTestId("system-sso")).toHaveTextContent(
      "niet bereikbaar (ConnectError); lokaal aanmelden werkt gewoon",
    );
    expect(info.querySelector('[data-disk="css-files"]')).toHaveTextContent(/vrij van/);
    expect(info.querySelector('[data-disk="storage"]')).toHaveTextContent("map bestaat niet");
  });

  it("verbergt de systeeminfo voor wie geen Admin is", async () => {
    const server = createServer()
      .on("GET", "/api/v1/api-keys", () => json([]))
      .on("GET", "/api/v1/audit", () => json({ items: [], next_before_id: null }))
      .on("GET", "/api/v1/system", () =>
        problem(403, "forbidden_role", { title: "Alleen voor Admin" }),
      );
    renderPage(<SettingsPage />, { server, path: "/settings" });
    await waitFor(() => expect(server.callsTo("GET", "/api/v1/system")).toHaveLength(1));
    await waitFor(() => expect(screen.queryByText("Systeem")).toBeNull());
  });

  it("toont onder ClusterForge geen proefterugzetting (webcheck 13/12)", async () => {
    const server = createServer()
      .on("GET", "/api/v1/api-keys", () => json([]))
      .on("GET", "/api/v1/audit", () => json({ items: [], next_before_id: null }))
      .on("GET", "/api/v1/system", () =>
        json({
          version: "1.4.0",
          environment: "production",
          python: "3.13.1",
          auth_mode: "lokaal",
          backup_expected: true,
          backup_at: "2026-11-30T03:15:00Z",
          backup_check_at: null,
          backup_clusterforge: true,
          sso_enabled: false,
          disks: [],
        }),
      );
    renderPage(<SettingsPage />, { server, path: "/settings" });
    const backup = await screen.findByTestId("system-backup");
    expect(backup).toHaveTextContent("door ClusterForge");
    expect(backup).not.toHaveTextContent("proefterugzetting nog nooit");
  });

  it("toont je laatste aanmeldingen (R5-4) en meldt overal af na bevestigen (R4-7)", async () => {
    const me = {
      mode: "lokaal",
      user: {
        id: "00000000-0000-0000-0000-000000000001",
        email: "jonas@example.be",
        display_name: "Jonas",
        role: "admin",
      },
      must_change_password: false,
      mfa_setup_required: false,
    };
    const server = createServer()
      .on("GET", "/api/v1/auth/me", () => json(me))
      .on("GET", "/api/v1/api-keys", () => json([]))
      .on("GET", "/api/v1/audit", () => json({ items: [], next_before_id: null }))
      .on("GET", "/api/v1/auth/logins", () =>
        json([
          { at: "2026-11-30T10:00:00Z", action: "account.login", ip: "192.0.2.20" },
          { at: "2026-11-30T09:59:00Z", action: "account.login_denied", ip: "203.0.113.9" },
        ]),
      )
      .on("POST", "/api/v1/auth/logout-everywhere", () => json({ redirect_to: null }));
    renderPage(<SettingsPage />, { server, path: "/settings" });
    const logins = await screen.findByTestId("recent-logins");
    expect(logins).toHaveTextContent("aangemeld met wachtwoord");
    expect(within(logins).getByText("geweigerd").closest("li")).toHaveTextContent("203.0.113.9");
    // Webcheck 13/12: datums in de taal van de interface (nl-BE), niet die van de browser.
    expect(logins).toHaveTextContent("30/11/2026");
    expect(logins).not.toHaveTextContent("11/30/2026");
    expect(logins).not.toHaveTextContent(/AM|PM/);

    expect(await screen.findByText("Aangemeld als jonas@example.be.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Overal afmelden" }));
    const dialog = await screen.findByRole("dialog", { name: "Overal afmelden" });
    expect(dialog).toHaveTextContent("op je andere toestellen");
    expect(server.callsTo("POST", "/api/v1/auth/logout-everywhere")).toHaveLength(0);
    fireEvent.click(within(dialog).getByRole("button", { name: "Overal afmelden" }));
    await waitFor(() =>
      expect(server.callsTo("POST", "/api/v1/auth/logout-everywhere")).toHaveLength(1),
    );
  });

  describe("Authentik koppelen (S4)", () => {
    const meWith = (extra: Record<string, unknown>) => ({
      mode: "oidc",
      user: { email: "jonas@example.be", display_name: "Jonas", role: "admin" },
      must_change_password: false,
      mfa_setup_required: false,
      sso_available: true,
      sso_linked: false,
      local_login: true,
      ...extra,
    });
    const serverFor = (me: object) =>
      createServer()
        .on("GET", "/api/v1/auth/me", () => json(me))
        .on("GET", "/api/v1/api-keys", () => json([]))
        .on("GET", "/api/v1/audit", () => json({ items: [], next_before_id: null }))
        .on("GET", "/api/v1/auth/logins", () => json([]));

    it("toont 'Koppel Authentik' ook als Authentik nog uit staat, met de reden", async () => {
      const server = serverFor(meWith({ mode: "lokaal", sso_available: false }));
      renderPage(<SettingsPage />, { server, path: "/settings" });
      expect(await screen.findByTestId("sso-link")).toHaveTextContent(
        "Authentik staat nog niet aan",
      );
      expect(screen.getByRole("button", { name: "Koppel Authentik" })).toBeDisabled();
    });

    it("koppelt pas na wachtwoord en code, en stuurt dan naar Authentik", async () => {
      const assign = vi.fn();
      vi.stubGlobal("location", { ...window.location, assign });
      const server = serverFor(meWith({})).on("POST", "/api/v1/auth/sso/link", () =>
        json({ redirect_to: "https://auth.example.be/authorize?x=1" }),
      );
      renderPage(<SettingsPage />, { server, path: "/settings" });
      expect(await screen.findByTestId("sso-link")).toHaveTextContent("Niet gekoppeld");
      fireEvent.click(screen.getByRole("button", { name: "Koppel Authentik" }));
      const dialog = await screen.findByRole("dialog", { name: "Koppel Authentik" });
      fireEvent.change(within(dialog).getByLabelText("Wachtwoord"), {
        target: { value: "geheim" },
      });
      fireEvent.change(within(dialog).getByLabelText("MFA-code"), { target: { value: "123456" } });
      fireEvent.click(within(dialog).getByRole("button", { name: "Koppel Authentik" }));
      await waitFor(() =>
        expect(assign).toHaveBeenCalledWith("https://auth.example.be/authorize?x=1"),
      );
      const call = server.callsTo("POST", "/api/v1/auth/sso/link")[0]!;
      expect(call.body).toEqual({ password: "geheim", code: "123456" });
      vi.unstubAllGlobals();
    });

    it("toont een fout van de terugkeer en ontkoppelen met bevestiging", async () => {
      const server = serverFor(meWith({ sso_linked: true })).on(
        "POST",
        "/api/v1/auth/sso/unlink",
        () => json(meWith({ sso_linked: false })),
      );
      renderPage(<SettingsPage />, { server, path: "/settings?sso_fout=al_gekoppeld" });
      expect(await screen.findByTestId("sso-link")).toHaveTextContent("Gekoppeld");
      await waitFor(() =>
        expect(toastTexts().map((item) => item.text)).toContain(
          "Die Authentik-gebruiker hoort al bij een ander cssthema-account. Er is niets gekoppeld.",
        ),
      );
      fireEvent.click(screen.getByRole("button", { name: "Ontkoppelen" }));
      const dialog = await screen.findByRole("dialog", { name: "Ontkoppelen" });
      fireEvent.change(within(dialog).getByLabelText("Wachtwoord"), {
        target: { value: "geheim" },
      });
      fireEvent.click(within(dialog).getByRole("button", { name: "Ontkoppelen" }));
      await waitFor(() =>
        expect(screen.getByTestId("sso-link")).toHaveTextContent("Niet gekoppeld"),
      );
    });

    it("een Authentik-account bevestigt eerst via Authentik (S5)", async () => {
      const assign = vi.fn();
      vi.stubGlobal("location", { ...window.location, assign });
      const server = serverFor(meWith({ local_login: false, sso_linked: true })).on(
        "POST",
        "/api/v1/auth/sso/reauth",
        () => json({ redirect_to: "https://auth.example.be/authorize?y=1" }),
      );
      renderPage(<SettingsPage />, { server, path: "/settings" });
      expect(await screen.findByTestId("sso-link")).toHaveTextContent("nog geen eigen wachtwoord");
      expect(screen.queryByRole("button", { name: "Koppel Authentik" })).toBeNull();
      fireEvent.click(screen.getByRole("button", { name: "Lokaal wachtwoord instellen" }));
      await waitFor(() =>
        expect(assign).toHaveBeenCalledWith("https://auth.example.be/authorize?y=1"),
      );
      vi.unstubAllGlobals();
    });

    it("na de bevestiging kiest een Authentik-account een wachtwoord (S5)", async () => {
      const server = serverFor(meWith({ local_login: false, sso_linked: true })).on(
        "POST",
        "/api/v1/auth/local/enable",
        () => json(meWith({ local_login: true, sso_linked: true, mfa_setup_required: true })),
      );
      renderPage(<SettingsPage />, { server, path: "/settings?sso=bevestigd" });
      const dialog = await screen.findByRole("dialog", { name: "Kies een eigen wachtwoord" });
      fireEvent.change(within(dialog).getByLabelText("Wachtwoord"), {
        target: { value: "Een-Lang-Wachtwoord-2026" },
      });
      fireEvent.click(within(dialog).getByRole("button", { name: "Wachtwoord opslaan" }));
      await waitFor(() =>
        expect(server.callsTo("POST", "/api/v1/auth/local/enable")[0]?.body).toEqual({
          new_password: "Een-Lang-Wachtwoord-2026", // gitleaks:allow (testwaarde)
        }),
      );
      await waitFor(() =>
        expect(screen.queryByRole("dialog", { name: "Kies een eigen wachtwoord" })).toBeNull(),
      );
    });
  });

  it("zegt dat het logboek alleen voor een Admin is", async () => {
    const server = createServer()
      .on("GET", "/api/v1/api-keys", () => json([]))
      .on("GET", "/api/v1/audit", () =>
        problem(403, "forbidden_role", { title: "Alleen voor Admin" }),
      );
    renderPage(<SettingsPage />, { server, path: "/settings" });
    expect(await screen.findByText("Alleen een Admin ziet het logboek.")).toBeInTheDocument();
  });
});
