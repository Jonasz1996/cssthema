import { fireEvent, screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { json } from "@/api/testing/fetch-mock";
import { createServer, renderPage } from "@/features/themes/testing";
import { PluginsSection } from "./PluginsSection";

const list = [
  {
    key: "huisstijl",
    title: "Huisstijl",
    description: "Eén huisstijl op alle hosts.",
    enabled: true,
    source: "standaard",
  },
  {
    key: "ai",
    title: "AI-voorstellen",
    description: "Een CSS-voorstel van Claude.",
    enabled: false,
    source: "omgeving",
    experimental: true,
  },
];

describe("PluginsSection (Beheer)", () => {
  it("zet een plugin uit, en een plugin uit de env is niet te wijzigen", async () => {
    const server = createServer()
      .on("GET", "/api/v1/plugins", () => json(list))
      .on("PUT", "/api/v1/plugins/huisstijl", () =>
        json([{ ...list[0], enabled: false, source: "dashboard" }, list[1]]),
      );
    renderPage(<PluginsSection />, { server });
    expect(await screen.findByTestId("plugins-status")).toHaveTextContent("1 van 2 aan");
    fireEvent.click(screen.getByText("Plugins"));
    expect(screen.getByTestId("plugin-ai")).toBeDisabled();
    expect(screen.getByText(/PLUGINS_UIT/)).toBeInTheDocument();
    expect(screen.getByTestId("plugin-experimental-ai")).toHaveTextContent("Experimenteel");
    expect(screen.queryByTestId("plugin-experimental-huisstijl")).toBeNull();
    fireEvent.click(screen.getByTestId("plugin-huisstijl"));
    await waitFor(() =>
      expect(server.callsTo("PUT", "/api/v1/plugins/huisstijl")[0]?.body).toEqual({
        enabled: false,
      }),
    );
    expect(await screen.findByTestId("plugins-status")).toHaveTextContent("0 van 2 aan");
  });
});
