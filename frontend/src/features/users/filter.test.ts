import { describe, expect, it } from "vitest";
import { filterUsers } from "./filter";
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
