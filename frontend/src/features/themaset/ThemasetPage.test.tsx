import { fireEvent, screen, waitFor, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import type { Themaset } from "@/api/queries/themaset";
import { json } from "@/api/testing/fetch-mock";
import { createServer, renderPage } from "@/features/themes/testing";
import { splitNames } from "./lib";
import { ThemasetPage } from "./ThemasetPage";

const dark = {
  bg: "#14161a",
  surface: "#1d2026",
  fg: "#e3e6eb",
  muted: "#9aa3ae",
  accent: "#6aa8ff",
  "accent-fg": "#0b1220",
  success: "#5fcf8f",
  warning: "#e8b55c",
  danger: "#ef7676",
  info: "#6ac3e8",
};

function data(hosts: Themaset["hosts"] = []): Themaset {
  return {
    domein: "",
    bron: "",
    bron_standaard: "https://css.example.be",
    adapters: ["aiverslag", "lokale-ai"],
    hosts,
    themes: [
      {
        slug: "auto",
        label: "Auto",
        description: "Volgt het systeem.",
        scheme: "dark",
        source: "ingebouwd",
        tokens: dark,
        tokens_light: { ...dark, bg: "#f3f4f6", surface: "#ffffff", fg: "#1b1f24" },
      },
      {
        slug: "solarized-dark",
        label: "Solarized Dark",
        description: "Palet uit cssthema.",
        scheme: "dark",
        source: "palet",
        tokens: { ...dark, bg: "#002b36", muted: "#3f5157" },
      },
    ],
  };
}

describe("ThemasetPage", () => {
  it("toont elk thema met zijn contrastcheck, ook licht bij auto", async () => {
    const server = createServer().on("GET", "/api/v1/themaset", () => json(data()));
    renderPage(<ThemasetPage />, { path: "/themaset", server });
    const auto = await waitFor(() => {
      const el = document.querySelector<HTMLElement>('[data-ct-theme="auto"]');
      if (!el) throw new Error("nog niet");
      return el;
    });
    expect(auto.querySelectorAll("[data-contrast-report]")).toHaveLength(2);
    expect(
      within(auto).getByText("Contrast (licht systeem)", { exact: false }),
    ).toBeInTheDocument();
    const solarized = document.querySelector<HTMLElement>('[data-ct-theme="solarized-dark"]')!;
    // muted op bg is te zwak: de check toont het als fout.
    expect(solarized.querySelector('[data-contrast="muted/bg"]')).toHaveAttribute(
      "data-ok",
      "false",
    );
    expect(screen.getByText("Nog geen hosts in de themaset.")).toBeInTheDocument();
  });

  it("stelt een host in en toont daarna het NPM-blok", async () => {
    const saved: unknown[] = [];
    const host = {
      hostname: "media.example.org",
      standaard: "auto",
      vast: false,
      adapter: "aiverslag",
      extra_css: ["extra"],
      extra_js: [],
      alg: false,
    };
    const server = createServer()
      .on("GET", "/api/v1/themaset", () => json(data()))
      .on("GET", "/api/v1/hosts/options", () => json({ styles: ["extra"], scripts: [] }))
      .on("PUT", "/api/v1/themaset/hosts/:hostname", ({ body }) => {
        saved.push(body);
        return json(data([host]));
      })
      .on("GET", "/api/v1/themaset/hosts/:hostname/npm", () =>
        json({ hostname: host.hostname, fragment: "# cssthema-ct: media.example.org\n" }),
      );
    renderPage(<ThemasetPage />, { path: "/themaset", server });
    fireEvent.click(await screen.findByRole("button", { name: /Host toevoegen/ }));
    const dialog = within(await screen.findByRole("dialog"));
    fireEvent.change(dialog.getByLabelText("Hostnaam", { exact: false }), {
      target: { value: "Media.example.org" },
    });
    fireEvent.change(dialog.getByLabelText("Standaardthema"), { target: { value: "auto" } });
    fireEvent.change(dialog.getByLabelText("Adapter", { exact: false }), {
      target: { value: "aiverslag" },
    });
    fireEvent.change(dialog.getByLabelText("Extra CSS", { exact: false }), {
      target: { value: "extra, " },
    });
    fireEvent.click(dialog.getByRole("button", { name: "Bewaren" }));
    await waitFor(() => expect(saved).toHaveLength(1));
    expect(saved[0]).toEqual({
      standaard: "auto",
      vast: false,
      adapter: "aiverslag",
      extra_css: ["extra"],
      extra_js: [],
      alg: false,
    });
    expect(await screen.findByText(/# cssthema-ct: media.example.org/)).toBeInTheDocument();
  });

  it("splitNames splitst op komma's en spaties", () => {
    expect(splitNames(" a, b  c;;d ")).toEqual(["a", "b", "c", "d"]);
    expect(splitNames("")).toEqual([]);
  });
});
