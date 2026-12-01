import { beforeEach, describe, expect, it } from "vitest";
import { MAX_FAVORITES, useFavorites } from "./favorites";

const theme = (n: number) => ({ id: `t${n}`, name: `Thema ${n}`, slug: `thema-${n}` });

describe("favorieten (R16-10)", () => {
  beforeEach(() => useFavorites.setState({ favorites: [] }));

  it("zet aan en uit", () => {
    useFavorites.getState().toggle(theme(1));
    expect(useFavorites.getState().favorites).toEqual([theme(1)]);
    useFavorites.getState().toggle(theme(1));
    expect(useFavorites.getState().favorites).toEqual([]);
  });

  it("volgt een nieuwe naam en vergeet een verwijderd thema", () => {
    useFavorites.getState().toggle(theme(1));
    useFavorites.getState().sync({ id: "t1", name: "Nieuw", slug: "nieuw" });
    expect(useFavorites.getState().favorites).toEqual([{ id: "t1", name: "Nieuw", slug: "nieuw" }]);
    useFavorites.getState().sync({ id: "t9", name: "x", slug: "x" });
    expect(useFavorites.getState().favorites).toHaveLength(1);
    useFavorites.getState().sync({ id: "t1", removed: true });
    expect(useFavorites.getState().favorites).toEqual([]);
  });

  it(`houdt er hoogstens ${MAX_FAVORITES}`, () => {
    for (let n = 0; n < MAX_FAVORITES + 2; n++) useFavorites.getState().toggle(theme(n));
    const ids = useFavorites.getState().favorites.map((item) => item.id);
    expect(ids).toHaveLength(MAX_FAVORITES);
    expect(ids[0]).toBe("t2");
  });
});
