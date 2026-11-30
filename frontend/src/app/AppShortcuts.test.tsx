import { act, fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { isHelpKey } from "@/lib/go-keys";
import { AppShortcuts } from "./AppShortcuts";

const key = (k: string, target: EventTarget = document.body, ctrlKey = false) => ({
  key: k,
  ctrlKey,
  metaKey: false,
  altKey: false,
  target,
});

describe("AppShortcuts (R11-3)", () => {
  it("opent met ? en toont de g-sneltoetsen", async () => {
    render(<AppShortcuts />);
    act(() => {
      fireEvent.keyDown(document.body, { key: "?" });
    });
    const dialog = await screen.findByRole("dialog", { name: "Sneltoetsen" });
    expect(dialog).toHaveTextContent("g t");
    expect(dialog).toHaveTextContent("Naar Thema's");
  });

  it("niet in een veld of met Ctrl", () => {
    expect(isHelpKey(key("?", document.createElement("textarea")))).toBe(false);
    expect(isHelpKey(key("?", document.body, true))).toBe(false);
    expect(isHelpKey(key("/"))).toBe(false);
    expect(isHelpKey(key("?"))).toBe(true);
  });
});
