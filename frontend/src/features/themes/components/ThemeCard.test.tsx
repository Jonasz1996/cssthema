import { screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { makeTheme, makeVersionSummary } from "@/api/testing/fixtures";
import { renderPage } from "../testing";
import { ThemeCard } from "./ThemeCard";

const published = makeVersionSummary({ created_at: "2026-11-29T08:00:00Z" });

describe("ThemeCard", () => {
  it("toont 'pagina veranderd' als ClusterForge de pagina na de publicatie zag veranderen", async () => {
    const theme = makeTheme({ name: "NPM", published_version: published });
    renderPage(<ThemeCard theme={theme} pageChangedAt="2026-11-30T12:00:00Z" onAction={vi.fn()} />);
    expect(await screen.findByTestId("theme-page-changed")).toHaveTextContent("pagina veranderd");
  });

  it("zwijgt als de pagina van vóór de publicatie is of er geen live versie is", async () => {
    const before = makeTheme({ name: "Oud", published_version: published });
    const draft = makeTheme({ name: "Draft", published_version: null });
    renderPage(
      <>
        <ThemeCard theme={before} pageChangedAt="2026-11-28T12:00:00Z" onAction={vi.fn()} />
        <ThemeCard theme={draft} pageChangedAt="2026-11-30T12:00:00Z" onAction={vi.fn()} />
      </>,
    );
    expect(await screen.findByText("Oud")).toBeInTheDocument();
    expect(screen.queryByTestId("theme-page-changed")).toBeNull();
  });

  it("toont wie de draft het laatst wijzigde (R11-5)", async () => {
    const theme = makeTheme({
      name: "Met auteur",
      draft_updated_by: { id: "00000000-0000-0000-0000-000000000009", display_name: "Jonas" },
    });
    renderPage(<ThemeCard theme={theme} onAction={vi.fn()} />);
    expect(await screen.findByText(/door Jonas/)).toBeInTheDocument();
  });
});
