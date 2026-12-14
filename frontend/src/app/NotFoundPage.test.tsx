import { render, screen, within } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { describe, expect, it } from "vitest";
import { NotFoundPage } from "./NotFoundPage";

describe("NotFoundPage (R11-8)", () => {
  it("toont knoppen naar de hoofdpagina's, zonder de admin-pagina's", () => {
    render(
      <MemoryRouter initialEntries={["/bestaat-niet"]}>
        <NotFoundPage />
      </MemoryRouter>,
    );
    const nav = screen.getByRole("navigation", { name: "Naar een andere pagina" });
    const links = within(nav).getAllByRole("link");
    expect(links.map((link) => link.getAttribute("href"))).toEqual([
      "/",
      "/themes",
      "/palettes",
      "/hosts",
      "/themaset",
      "/services",
      "/import",
      "/settings",
    ]);
  });
});
