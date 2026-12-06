import { fireEvent, screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { json, problem } from "@/api/testing/fetch-mock";
import { createServer, renderPage, toastTexts } from "@/features/themes/testing";
import { AuthentikSection } from "./AuthentikSection";

const base = {
  source: "uit",
  active: false,
  auth_mode: "lokaal",
  enabled: false,
  issuer: "",
  client_id: "",
  secret_set: false,
  secret_ok: false,
  redirect_uri: "",
  redirect_uri_default: "http://192.168.114.160/api/v1/auth/oidc/callback",
  launch_url: "http://192.168.114.160/api/v1/auth/oidc/start",
  linked_accounts: 0,
  admin_groups: ["cssthema-admins"],
  editor_groups: ["cssthema-editors"],
  viewer_groups: ["cssthema-viewers"],
  logout_at_provider: true,
  auto_create: false,
  updated_at: null,
};

function open() {
  fireEvent.click(screen.getByText("Authentik (aanmelden via SSO)"));
}

describe("AuthentikSection (Beheer)", () => {
  it("zet Authentik aan met issuer, client-ID en secret; automatisch aanmaken blijft uit", async () => {
    const server = createServer()
      .on("GET", "/api/v1/settings/sso", () => json(base))
      .on("PUT", "/api/v1/settings/sso", () =>
        json({
          ...base,
          source: "dashboard",
          active: true,
          enabled: true,
          issuer: "https://authentik.jbogaert.be/application/o/cssthema/",
          client_id: "cssthema",
          secret_set: true,
          secret_ok: true,
          updated_at: "2026-12-01T10:00:00Z",
        }),
      );
    renderPage(<AuthentikSection />, { server });
    await screen.findByTestId("sso-status");
    open();
    expect(screen.getByTestId("sso-redirect")).toHaveTextContent(
      "http://192.168.114.160/api/v1/auth/oidc/callback",
    );
    expect(screen.getByTestId("sso-auto-create")).not.toBeChecked();
    expect(screen.getByTestId("sso-launch")).toHaveTextContent(
      "http://192.168.114.160/api/v1/auth/oidc/start",
    );
    expect(screen.getByTestId("sso-linked-count")).toHaveTextContent("Nog geen enkel account");
    fireEvent.click(screen.getByTestId("sso-enabled"));
    fireEvent.change(screen.getByTestId("sso-issuer"), {
      target: { value: "https://authentik.jbogaert.be/application/o/cssthema/" },
    });
    fireEvent.change(screen.getByTestId("sso-secret"), { target: { value: "geheim-123" } });
    fireEvent.click(screen.getByTestId("sso-save"));
    await waitFor(() => expect(server.callsTo("PUT", "/api/v1/settings/sso")).toHaveLength(1));
    const body = server.callsTo("PUT", "/api/v1/settings/sso")[0]?.body as Record<string, unknown>;
    expect(body).toMatchObject({
      enabled: true,
      client_id: "cssthema",
      client_secret: "geheim-123",
      auto_create: false,
      admin_groups: ["cssthema-admins"],
    });
    expect(await screen.findByTestId("sso-status")).toHaveTextContent("aan");
    // Na bewaren is het secretveld weer leeg; het secret komt nooit terug.
    await waitFor(() => expect(screen.getByTestId("sso-secret")).toHaveValue(""));
    expect(toastTexts().map((item) => item.text)).toContain(
      "Bewaard: Authentik staat aan naast de lokale login",
    );
  });

  it("stuurt geen secret mee als je het leeg laat, en toont de fout van de api", async () => {
    const server = createServer()
      .on("GET", "/api/v1/settings/sso", () =>
        json({ ...base, enabled: true, issuer: "https://a.example/", secret_set: true }),
      )
      .on("PUT", "/api/v1/settings/sso", () =>
        problem(422, "sso_invalid", {
          title: "fout",
          detail: "Om Authentik aan te zetten ontbreekt: issuer",
        }),
      );
    renderPage(<AuthentikSection />, { server });
    await screen.findByTestId("sso-status");
    open();
    fireEvent.click(screen.getByTestId("sso-save"));
    await waitFor(() => expect(server.callsTo("PUT", "/api/v1/settings/sso")).toHaveLength(1));
    const body = server.callsTo("PUT", "/api/v1/settings/sso")[0]?.body as Record<string, unknown>;
    expect(body.client_secret).toBeNull();
    await waitFor(() =>
      expect(toastTexts().map((item) => item.text)).toContain(
        "Om Authentik aan te zetten ontbreekt: issuer",
      ),
    );
  });

  it("weigert aanzetten met een lege issuer, zonder iets te bewaren", async () => {
    const server = createServer()
      .on("GET", "/api/v1/settings/sso", () => json(base))
      .on("PUT", "/api/v1/settings/sso", () => json(base));
    renderPage(<AuthentikSection />, { server });
    await screen.findByTestId("sso-status");
    open();
    fireEvent.click(screen.getByTestId("sso-enabled"));
    expect(screen.getByTestId("sso-issuer-required")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("sso-save"));
    await waitFor(() =>
      expect(toastTexts().map((item) => item.text)).toContain(
        "Vul eerst de issuer in: zonder issuer kan Authentik niet aan.",
      ),
    );
    expect(server.callsTo("PUT", "/api/v1/settings/sso")).toHaveLength(0);
  });

  it("is alleen-lezen als Authentik uit de omgeving komt", async () => {
    const server = createServer().on("GET", "/api/v1/settings/sso", () =>
      json({ ...base, source: "omgeving", active: true, enabled: true, secret_set: true }),
    );
    renderPage(<AuthentikSection />, { server });
    await screen.findByTestId("sso-status");
    open();
    expect(screen.getByTestId("sso-from-env")).toBeInTheDocument();
    expect(screen.getByTestId("sso-issuer")).toBeDisabled();
    expect(screen.queryByTestId("sso-save")).toBeNull();
  });

  it("verbergt zich voor wie geen admin is", async () => {
    const server = createServer().on("GET", "/api/v1/settings/sso", () =>
      problem(403, "forbidden_role", { title: "Alleen voor admins" }),
    );
    const { container } = renderPage(<AuthentikSection />, { server });
    await waitFor(() => expect(server.callsTo("GET", "/api/v1/settings/sso")).toHaveLength(1));
    await waitFor(() =>
      expect(container.querySelector("[data-testid=authentik-settings]")).toBeNull(),
    );
  });
});
