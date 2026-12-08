import { fireEvent, screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { json } from "@/api/testing/fetch-mock";
import { createServer, renderPage, toastTexts } from "@/features/themes/testing";
import { NtfySection } from "./NtfySection";

const base = {
  active: false,
  url: "http://192.168.109.10",
  url_source: "standaard",
  topic: "cssthema",
  topic_source: "standaard",
  token_set: false,
  token_source: "geen",
  token_ok: true,
  min_priority: "default",
  click_base: "",
  click_base_default: "http://192.168.114.160",
  open_problems: [],
};

function open() {
  fireEvent.click(screen.getByText("Meldingen (ntfy)"));
}

describe("NtfySection (Beheer)", () => {
  it("bewaart een token, maakt het veld weer leeg en stuurt een testmelding", async () => {
    const server = createServer()
      .on("GET", "/api/v1/plugins/uit", () => json([]))
      .on("GET", "/api/v1/settings/ntfy", () => json(base))
      .on("PUT", "/api/v1/settings/ntfy", () =>
        json({ ...base, active: true, token_set: true, token_source: "dashboard" }),
      )
      .on("POST", "/api/v1/settings/ntfy/test", () => json({ sent: true, error: null }));
    renderPage(<NtfySection />, { server });
    expect(await screen.findByTestId("ntfy-status")).toHaveTextContent("uit");
    open();
    expect(screen.getByTestId("ntfy-test")).toBeDisabled();
    fireEvent.change(screen.getByTestId("ntfy-token"), { target: { value: "tk_123" } });
    fireEvent.click(screen.getByTestId("ntfy-save"));
    await waitFor(() => expect(server.callsTo("PUT", "/api/v1/settings/ntfy")).toHaveLength(1));
    const body = server.callsTo("PUT", "/api/v1/settings/ntfy")[0]?.body as Record<string, unknown>;
    expect(body).toMatchObject({ token: "tk_123", clear_token: false, url: "", topic: "" });
    expect(await screen.findByTestId("ntfy-status")).toHaveTextContent("aan");
    await waitFor(() => expect(screen.getByTestId("ntfy-token")).toHaveValue(""));
    fireEvent.click(screen.getByTestId("ntfy-test"));
    await waitFor(() =>
      expect(toastTexts().map((item) => item.text)).toContain("Testmelding verstuurd"),
    );
  });

  it("toont velden uit de omgeving alleen-lezen en geen tokenveld", async () => {
    const server = createServer()
      .on("GET", "/api/v1/plugins/uit", () => json([]))
      .on("GET", "/api/v1/settings/ntfy", () =>
        json({
          ...base,
          active: true,
          url_source: "omgeving",
          token_set: true,
          token_source: "omgeving",
          open_problems: [{ key: "backup", title: "cssthema: back-up mislukt", since: null }],
        }),
      );
    renderPage(<NtfySection />, { server });
    await screen.findByTestId("ntfy-status");
    open();
    expect(screen.getByTestId("ntfy-from-env")).toBeInTheDocument();
    expect(screen.getByTestId("ntfy-url")).toBeDisabled();
    expect(screen.queryByTestId("ntfy-token")).toBeNull();
    expect(screen.getByTestId("ntfy-open")).toHaveTextContent("back-up mislukt");
  });

  it("verdwijnt als de plugin uit staat", async () => {
    const server = createServer().on("GET", "/api/v1/plugins/uit", () => json(["ntfy"]));
    renderPage(<NtfySection />, { server });
    await waitFor(() => expect(server.callsTo("GET", "/api/v1/plugins/uit")).toHaveLength(1));
    expect(screen.queryByTestId("ntfy-settings")).toBeNull();
    expect(server.callsTo("GET", "/api/v1/settings/ntfy")).toHaveLength(0);
  });
});
