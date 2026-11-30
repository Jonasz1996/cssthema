import { afterEach, describe, expect, it } from "vitest";
import { GO_WINDOW_MS, goStep } from "./go-keys";

const key = (k: string, extra: Partial<KeyboardEvent> = {}) => ({
  key: k,
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  target: document.body as EventTarget,
  ...extra,
});

describe("goStep (R11-2)", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("g en dan t gaat naar Thema's", () => {
    const first = goStep(key("g"), null, 1000);
    expect(first).toEqual({ pendingSince: 1000, to: null });
    expect(goStep(key("t"), first.pendingSince, 1500)).toEqual({
      pendingSince: null,
      to: "/themes",
    });
    expect(goStep(key("H"), 1000, 1200).to).toBe("/hosts");
  });

  it("te laat, onbekende letter of zonder g: niets", () => {
    expect(goStep(key("t"), 1000, 1000 + GO_WINDOW_MS + 1).to).toBeNull();
    expect(goStep(key("x"), 1000, 1100).to).toBeNull();
    expect(goStep(key("t"), null, 1100).to).toBeNull();
  });

  it("niet in een veld, met Ctrl of met een open dialoog", () => {
    const input = document.createElement("input");
    expect(goStep(key("g", { target: input }), null, 1).pendingSince).toBeNull();
    expect(goStep(key("t", { ctrlKey: true }), 1, 2).to).toBeNull();
    document.body.innerHTML = '<div role="dialog"></div>';
    expect(goStep(key("t"), 1, 2).to).toBeNull();
  });
});
