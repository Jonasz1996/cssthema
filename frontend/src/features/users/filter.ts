import { toCsv } from "@/lib/csv";
import type { UserRow } from "./queries";

export type RoleFilter = "" | UserRow["role"];

/**
 * Zoeken op naam of e-mail en filteren op rol (R8-8); `noMfa` (R17-9) houdt alleen accounts
 * met een lokaal wachtwoord maar zonder MFA over (`mfa === false`).
 */
export function filterUsers(
  users: readonly UserRow[],
  query: string,
  role: RoleFilter,
  noMfa = false,
): UserRow[] {
  const q = query.trim().toLowerCase();
  return users.filter(
    (user) =>
      (!role || user.role === role) &&
      (!noMfa || user.mfa === false) &&
      (!q || [user.display_name, user.email ?? ""].some((text) => text.toLowerCase().includes(q))),
  );
}

export const USER_SORTS = ["naam", "rol", "aangemeld"] as const;
export type UserSort = (typeof USER_SORTS)[number];

const ROLE_ORDER: Record<UserRow["role"], number> = { admin: 0, editor: 1, viewer: 2 };

/**
 * Sorteren (R10-5): op naam (A-Z), op rol (admin, editor, viewer; dan naam) of op laatste
 * aanmelding (recentste eerst, nooit aangemeld onderaan).
 */
export function sortUsers(users: readonly UserRow[], sort: UserSort): UserRow[] {
  const byName = (a: UserRow, b: UserRow) =>
    a.display_name.localeCompare(b.display_name, undefined, { sensitivity: "base" });
  const login = (user: UserRow) => (user.last_login_at ? Date.parse(user.last_login_at) : -1);
  return [...users].sort((a, b) => {
    if (sort === "rol") return ROLE_ORDER[a.role] - ROLE_ORDER[b.role] || byName(a, b);
    if (sort === "aangemeld") return login(b) - login(a) || byName(a, b);
    return byName(a, b);
  });
}

/** De (gefilterde) gebruikerslijst als CSV (R9-4), in de volgorde van `users`. */
export function usersToCsv(users: readonly UserRow[]): string {
  const header = [
    "naam",
    "email",
    "rol",
    "bron",
    "rol_uit_groepen",
    "actief",
    "mfa",
    "authentik_gekoppeld",
    "laatst_aangemeld",
  ];
  const yesNo = (value: boolean | null) => (value === null ? "" : value ? "ja" : "nee");
  const rows = users.map((user) => [
    user.display_name,
    user.email ?? "",
    user.role,
    user.source,
    yesNo(user.follows_groups),
    yesNo(user.is_active),
    yesNo(user.mfa),
    user.source === "lokaal" ? yesNo(Boolean(user.sso_linked)) : "",
    user.last_login_at ?? "",
  ]);
  return toCsv(header, rows);
}
