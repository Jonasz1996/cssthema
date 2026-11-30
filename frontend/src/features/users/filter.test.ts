import { describe, expect, it } from "vitest";
import { filterUsers, usersToCsv } from "./filter";
import type { UserRow } from "./queries";

const user = (over: Partial<UserRow>): UserRow =>
  ({
    id: "1",
    display_name: "Jonas",
    email: "jonas@example.test",
    role: "admin",
    ...over,
  }) as UserRow;

describe("filterUsers", () => {
  const users = [
    user({ id: "1" }),
    user({ id: "2", display_name: "Kiosk", email: null, role: "viewer" }),
    user({ id: "3", display_name: "Editor", email: "ed@example.test", role: "editor" }),
  ];

  it("zoekt in naam en e-mail, zonder hoofdlettergevoeligheid", () => {
    expect(filterUsers(users, "KIO", "").map((u) => u.id)).toEqual(["2"]);
    expect(filterUsers(users, "ed@", "").map((u) => u.id)).toEqual(["3"]);
  });

  it("filtert op rol en combineert met zoeken", () => {
    expect(filterUsers(users, "", "viewer").map((u) => u.id)).toEqual(["2"]);
    expect(filterUsers(users, "jonas", "editor")).toEqual([]);
    expect(filterUsers(users, " ", "")).toHaveLength(3);
  });
});

describe("usersToCsv (R9-4)", () => {
  it("geeft een kop en één regel per gebruiker", () => {
    const csv = usersToCsv([
      {
        id: "1",
        email: "jan@example.be",
        display_name: "Jan; de beheerder",
        role: "admin",
        source: "lokaal",
        follows_groups: false,
        is_active: true,
        mfa: true,
        last_login_at: null,
        is_me: false,
      } as UserRow,
    ]);
    const lines = csv.trimEnd().split("\r\n");
    expect(lines[0]).toBe("naam;email;rol;bron;rol_uit_groepen;actief;mfa;laatst_aangemeld");
    expect(lines[1]).toBe('"Jan; de beheerder";jan@example.be;admin;lokaal;nee;ja;ja;');
  });
});
