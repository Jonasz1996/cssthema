import { describe, expect, it } from "vitest";
import { filterUsers, sortUsers, usersToCsv } from "./filter";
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

  it("houdt met noMfa alleen accounts zonder MFA over (niet de SSO-accounts zonder wachtwoord)", () => {
    const mixed = [
      user({ id: "1", mfa: true }),
      user({ id: "2", mfa: false }),
      user({ id: "3", mfa: null }),
    ];
    expect(filterUsers(mixed, "", "", true).map((u) => u.id)).toEqual(["2"]);
    expect(filterUsers(mixed, "", "")).toHaveLength(3);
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
    expect(lines[0]).toBe(
      "naam;email;rol;bron;rol_uit_groepen;actief;mfa;authentik_gekoppeld;laatst_aangemeld",
    );
    expect(lines[1]).toBe('"Jan; de beheerder";jan@example.be;admin;lokaal;nee;ja;ja;nee;');
  });
});

describe("sortUsers (R10-5)", () => {
  const list = [
    user({ id: "1", display_name: "Bert", role: "viewer", last_login_at: null }),
    user({ id: "2", display_name: "anna", role: "editor", last_login_at: "2026-11-01T10:00:00Z" }),
    user({ id: "3", display_name: "Carl", role: "admin", last_login_at: "2026-11-30T10:00:00Z" }),
  ];

  it("sorteert op naam zonder op hoofdletters te letten", () => {
    expect(sortUsers(list, "naam").map((u) => u.id)).toEqual(["2", "1", "3"]);
  });

  it("sorteert op rol: admin, editor, viewer", () => {
    expect(sortUsers(list, "rol").map((u) => u.id)).toEqual(["3", "2", "1"]);
  });

  it("zet de recentste aanmelding bovenaan en nooit aangemeld onderaan", () => {
    expect(sortUsers(list, "aangemeld").map((u) => u.id)).toEqual(["3", "2", "1"]);
  });
});
