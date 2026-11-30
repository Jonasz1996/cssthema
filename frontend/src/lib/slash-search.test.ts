import { afterEach, describe, expect, it } from "vitest";
import { handleSlashKey } from "./slash-search";

function press(target: EventTarget, init: KeyboardEventInit = {}): KeyboardEvent {
  const event = new KeyboardEvent("keydown", {
    key: "/",
    bubbles: true,
    cancelable: true,
    ...init,
  });
  Object.defineProperty(event, "target", { value: target });
  return event;
}

describe("handleSlashKey (R9-2)", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("zet de cursor in het zoekveld en eet de slash op", () => {
    document.body.innerHTML = '<button id="b">x</button><input data-slash-search value="abc">';
    const event = press(document.getElementById("b")!);
    expect(handleSlashKey(event)).toBe(true);
    expect(event.defaultPrevented).toBe(true);
    expect(document.activeElement).toBe(document.querySelector("input"));
  });

  it("doet niets in een ander veld, met Ctrl of in een open dialoog", () => {
    document.body.innerHTML = "<textarea></textarea><input data-slash-search>";
    expect(handleSlashKey(press(document.querySelector("textarea")!))).toBe(false);
    expect(handleSlashKey(press(document.body, { ctrlKey: true }))).toBe(false);
    document.body.insertAdjacentHTML("beforeend", '<div role="dialog"></div>');
    expect(handleSlashKey(press(document.body))).toBe(false);
  });

  it("doet niets zonder zoekveld of bij een andere toets", () => {
    document.body.innerHTML = "<input>";
    expect(handleSlashKey(press(document.body))).toBe(false);
    document.body.innerHTML = "<input data-slash-search>";
    expect(handleSlashKey(press(document.body, { key: "a" }))).toBe(false);
  });
});
