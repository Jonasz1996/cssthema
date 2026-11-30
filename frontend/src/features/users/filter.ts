import type { UserRow } from "./queries";

export type RoleFilter = "" | UserRow["role"];

/** Zoeken op naam of e-mail en filteren op rol (R8-8). */
export function filterUsers(users: readonly UserRow[], query: string, role: RoleFilter): UserRow[] {
  const q = query.trim().toLowerCase();
  return users.filter(
    (user) =>
      (!role || user.role === role) &&
      (!q || [user.display_name, user.email ?? ""].some((text) => text.toLowerCase().includes(q))),
  );
}
