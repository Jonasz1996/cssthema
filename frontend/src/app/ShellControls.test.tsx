import { fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { json } from "@/api/testing/fetch-mock";
import { createServer, renderPage } from "@/features/themes/testing";
import { LogoutButton } from "./ShellControls";

const me = {
  mode: "oidc",
  user: {
    id: "00000000-0000-0000-0000-000000000001",
    email: "jonas@example.be",
    display_name: "Jonas",
    role: "admin",
  },
  must_change_password: false,
  mfa_setup_required: false,
};

describe("LogoutButton (R3-6)", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("stuurt een Authentik-gebruiker door naar het afmelden bij Authentik", async () => {
    const target = "https://auth.example.be/application/o/cssthema/end-session/";
    const api = createServer()
      .on("GET", "/api/v1/auth/me", () => json(me))
      .on("POST", "/api/v1/auth/logout", () => json({ redirect_to: target }));
    renderPage(<LogoutButton />, { server: api });
    const button = await screen.findByRole("button", { name: "Afmelden" });
    const assign = vi.fn();
    const real = window.location;
    vi.stubGlobal("location", { href: real.href, origin: real.origin, assign });
    fireEvent.click(button);
    await waitFor(() => expect(assign).toHaveBeenCalledWith(target));
  });
});
