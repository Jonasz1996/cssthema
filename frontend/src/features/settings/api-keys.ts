import type { ApiKey } from "@/api/queries/security";

/** Na zoveel dagen zonder gebruik is een actieve key verdacht (R6-4). */
export const STALE_DAYS = 90;

/** Actief (niet ingetrokken of verlopen) maar al `STALE_DAYS` niet gebruikt (of nooit, sinds het maken). */
export function isStaleKey(
  key: Pick<ApiKey, "revoked_at" | "expires_at" | "last_used_at" | "created_at">,
  now: Date = new Date(),
): boolean {
  if (key.revoked_at) return false;
  if (key.expires_at && new Date(key.expires_at) < now) return false;
  const since = new Date(key.last_used_at ?? key.created_at);
  return now.getTime() - since.getTime() > STALE_DAYS * 24 * 60 * 60 * 1000;
}
