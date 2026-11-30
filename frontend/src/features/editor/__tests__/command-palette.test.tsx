import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { CommandPalette } from "../components/CommandPalette";
import { matchesQuery } from "../lib/command-filter";

describe("matchesQuery", () => {
  it("alle woorden in willekeurige volgorde, zonder hoofdletters, ook in de zoekwoorden", () => {
    expect(matchesQuery("prev ver", "Preview verbergen")).toBe(true);
    expect(matchesQuery("VER prev", "Preview verbergen")).toBe(true);
    expect(matchesQuery("rollback", "Versies", "geschiedenis rollback")).toBe(true);
    expect(matchesQuery("diff", "Versies")).toBe(false);
    expect(matchesQuery("", "wat dan ook")).toBe(true);
  });
});

describe("CommandPalette", () => {
  it("filtert, kiest met de pijltjes en voert uit met Enter (na sluiten)", () => {
    const order: string[] = [];
    const onClose = vi.fn(() => order.push("close"));
    const items = [
      { id: "a", label: "Publiceren", hint: "Ctrl+S", run: () => order.push("publish") },
      { id: "b", label: "Preview verbergen", run: () => order.push("preview") },
      { id: "c", label: "Problemen tonen", run: () => order.push("problems") },
    ];
    render(
      <CommandPalette
        open
        onClose={onClose}
        title="Commando's"
        placeholder="Typ"
        items={items}
        empty="Niets"
      />,
    );
    const input = screen.getByRole("combobox");
    fireEvent.change(input, { target: { value: "p" } });
    expect(screen.getAllByRole("option")).toHaveLength(3);
    fireEvent.change(input, { target: { value: "pr" } });
    expect(screen.getAllByRole("option").map((o) => o.textContent)).toEqual([
      "Preview verbergen",
      "Problemen tonen",
    ]);
    fireEvent.keyDown(input, { key: "ArrowDown" });
    fireEvent.keyDown(input, { key: "Enter" });
    expect(order).toEqual(["close", "problems"]);
  });

  it("toont de lege melding en voert niets uit dat uitgeschakeld is", () => {
    const run = vi.fn();
    render(
      <CommandPalette
        open
        onClose={() => {}}
        title="Commando's"
        placeholder="Typ"
        items={[{ id: "a", label: "Publiceren", disabled: true, run }]}
        empty="Niets gevonden"
      />,
    );
    const input = screen.getByRole("combobox");
    fireEvent.keyDown(input, { key: "Enter" });
    expect(run).not.toHaveBeenCalled();
    fireEvent.change(input, { target: { value: "xyz" } });
    expect(screen.getByText("Niets gevonden")).toBeTruthy();
  });
});
