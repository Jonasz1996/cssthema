import { screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { renderPage } from "@/features/themes/testing";
import { setLocale } from "@/lib/i18n";
import { LoginScreen, SetupScreen } from "./AuthScreens";
import type { AuthState } from "./queries";

describe("LoginScreen (S3: SSO is een toevoeging)", () => {
  it("toont met Authentik erbij meteen ook het lokale formulier, zonder extra klik", () => {
    renderPage(<LoginScreen mode="oidc" />);
    expect(screen.getByRole("button", { name: "Aanmelden met Authentik" })).toBeInTheDocument();
    const form = screen.getByRole("form", { name: "Lokaal aanmelden" });
    expect(form).toBeInTheDocument();
    expect(screen.getByLabelText("E-mailadres")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Aanmelden" })).toBeInTheDocument();
    expect(screen.queryByText(/Terug naar Authentik/)).not.toBeInTheDocument();
  });

  it("toont zonder Authentik alleen het lokale formulier", () => {
    renderPage(<LoginScreen mode="lokaal" />);
    expect(screen.getByRole("form", { name: "Lokaal aanmelden" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Aanmelden met Authentik" })).toBeNull();
  });

  it("toont de Authentik-fout uit de URL boven beide wegen", () => {
    window.history.replaceState(null, "", "/?oidc_fout=account_bestaat");
    renderPage(<LoginScreen mode="oidc" />);
    expect(screen.getByRole("alert")).toHaveTextContent("Er bestaat al een cssthema-account");
    expect(screen.getByRole("form", { name: "Lokaal aanmelden" })).toBeInTheDocument();
    expect(window.location.search).toBe("");
  });

  it("toont 'nog niet gekoppeld' ook zonder Authentik-knop, nooit stil terug naar login", () => {
    window.history.replaceState(null, "", "/?oidc_fout=geen_account");
    renderPage(<LoginScreen mode="lokaal" />);
    expect(screen.getByTestId("oidc-error")).toHaveTextContent(
      "Authentik-account nog niet gekoppeld",
    );
    expect(screen.getByRole("form", { name: "Lokaal aanmelden" })).toBeInTheDocument();
  });
});

describe("SetupScreen (testinstallatie 14/12: geen Nederlands in de Engelse UI)", () => {
  const state = (extra: Partial<AuthState>) =>
    ({ must_change_password: false, ...extra }) as AuthState;

  it("wachtwoord en MFA instellen in het Engels", () => {
    setLocale("en");
    const view = renderPage(<SetupScreen state={state({ must_change_password: true })} />);
    expect(screen.getByText(/account setup/)).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Choose a new password" })).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/instellen|wachtwoord/i);
    view.unmount();
    renderPage(<SetupScreen state={state({})} />);
    expect(screen.getByText(/account setup/)).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Set up MFA" })).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/instellen|code tonen/i);
  });

  it("in het Nederlands", () => {
    renderPage(<SetupScreen state={state({ must_change_password: true })} />);
    expect(screen.getByText(/account instellen/)).toBeInTheDocument();
  });
});
