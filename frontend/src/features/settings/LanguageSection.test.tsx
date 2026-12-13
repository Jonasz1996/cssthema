import { fireEvent, screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { json } from "@/api/testing/fetch-mock";
import { createServer, renderPage } from "@/features/themes/testing";
import { getLocale } from "@/lib/i18n";
import { LanguageSection } from "./LanguageSection";

const me = {
  mode: "lokaal",
  user: { email: "a@example.be", display_name: "A", role: "admin", language: null },
};

describe("LanguageSection (Beheer)", () => {
  it("bewaart je eigen taal en de standaardtaal van de installatie", async () => {
    const server = createServer()
      .on("GET", "/api/v1/auth/me", () => json(me))
      .on("GET", "/api/v1/settings/taal", () => json({ language: "nl", source: "dashboard" }))
      .on("PUT", "/api/v1/account/taal", () => json({ language: "en" }))
      .on("PUT", "/api/v1/settings/taal", () => json({ language: "en", source: "dashboard" }));
    renderPage(<LanguageSection />, { server });
    fireEvent.click(await screen.findByText("Taal"));
    const own = await screen.findByTestId("language-own");
    expect(screen.getAllByRole("option", { name: "English" })).toHaveLength(2);
    fireEvent.change(own, { target: { value: "en" } });
    await waitFor(() => expect(server.callsTo("PUT", "/api/v1/account/taal")).toHaveLength(1));
    expect(server.callsTo("PUT", "/api/v1/account/taal")[0]?.body).toEqual({ language: "en" });
    await waitFor(() => expect(getLocale()).toBe("en"));

    fireEvent.change(screen.getByTestId("language-default"), { target: { value: "en" } });
    await waitFor(() => expect(server.callsTo("PUT", "/api/v1/settings/taal")).toHaveLength(1));
  });
});
