import { act, renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { useUrlText } from "./use-url-text";

describe("useUrlText", () => {
  it("houdt elke getypte letter, ook als de URL achterloopt", () => {
    const commits: string[] = [];
    const { result, rerender } = renderHook(({ url }) => useUrlText(url, (v) => commits.push(v)), {
      initialProps: { url: "" },
    });
    act(() => result.current[1]("a"));
    act(() => result.current[1]("ab"));
    expect(result.current[0]).toBe("ab");
    rerender({ url: "a" }); // de URL haalt de eerste letter pas nu in
    expect(result.current[0]).toBe("ab");
    rerender({ url: "ab" });
    expect(result.current[0]).toBe("ab");
    expect(commits).toEqual(["a", "ab"]);
  });

  it("neemt een waarde van buitenaf over", () => {
    const { result, rerender } = renderHook(({ url }) => useUrlText(url, () => {}), {
      initialProps: { url: "nord" },
    });
    expect(result.current[0]).toBe("nord");
    rerender({ url: "" });
    expect(result.current[0]).toBe("");
  });
});
