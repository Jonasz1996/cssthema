import { toCsv } from "@/lib/csv";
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
    user.last_login_at ?? "",
  ]);
  return toCsv(header, rows);
}
