import { fireEvent, screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { json, problem } from "@/api/testing/fetch-mock";
import { createServer, renderPage } from "@/features/themes/testing";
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
  it("toont de versie, maakt een key en toont het geheim één keer", async () => {
    const server = createServer()
      .on("GET", "/api/v1/api-keys", () => json([key]))
      .on("GET", "/api/v1/audit", () => json({ items: [], next_before_id: null }))
      .on("POST", "/api/v1/api-keys", () =>
        json({ ...key, name: "ci", secret: "ct_0123abcd_geheim" }, { status: 201 }),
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
