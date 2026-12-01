import { type QueryClient, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { api, send, shouldRetry, subscribeAuthChanged } from "@/api/client";
import type { components } from "@/api/schema";

export type AuthState = components["schemas"]["AuthState"];

export const AUTH_KEY = ["auth", "me"] as const;

export type OwnLogin = components["schemas"]["OwnLogin"];

/** De laatste aanmeldingen van je eigen account (R5-4). */
export function useRecentLogins(enabled = true) {
  return useQuery({
    queryKey: ["auth", "logins"],
    queryFn: async ({ signal }) => (await send(api.GET("/api/v1/auth/logins", { signal }))).data,
    enabled,
    retry: shouldRetry,
  });
}

/** Wie is aangemeld (`GET /auth/me`); herlaadt na een 401/403 van een andere call. */
export function useAuthState() {
  const client = useQueryClient();
  useEffect(
    () => subscribeAuthChanged(() => void client.invalidateQueries({ queryKey: AUTH_KEY })),
    [client],
  );
  return useQuery({
    queryKey: AUTH_KEY,
    queryFn: async ({ signal }) => (await send(api.GET("/api/v1/auth/me", { signal }))).data,
    staleTime: 60_000,
  });
}

/** Na aanmelden, wachtwoord of MFA: de nieuwe toestand in de cache, de rest opnieuw laden. */
export function useSetAuthState() {
  const client = useQueryClient();
  return (state: AuthState) => {
    client.setQueryData(AUTH_KEY, state);
    if (state.user && !state.must_change_password && !state.mfa_setup_required) {
      void client.invalidateQueries({ predicate: (query) => query.queryKey[0] !== "auth" });
    }
  };
}

/**
 * Het commando voor de beheerder. Een e-mailadres met tekens buiten de gewone set komt tussen
 * enkele aanhalingstekens, zodat het letterlijk gekopieerd en geplakt kan worden.
 */
export function resetCommand(email: string): string | null {
  const value = email.trim().toLowerCase();
  if (!/^[^@\s]+@[^@\s]+$/.test(value)) return null;
  const safe = /^[a-z0-9@._+-]+$/.test(value) ? value : `'${value.replaceAll("'", "'\\''")}'`;
  return `cssthema-account reset ${safe}`;
}

/**
 * Afmelden (`everywhere`: alle sessies van dit account, R4-7). Een Authentik-gebruiker gaat
 * daarna naar het afmeldscherm van Authentik (R3-6); anders wist de cache en toont de app de login.
 */
export async function logout(
  client: QueryClient,
  mode: AuthState["mode"],
  { everywhere = false }: { everywhere?: boolean } = {},
): Promise<void> {
  const result = everywhere
    ? (await send(api.POST("/api/v1/auth/logout-everywhere"))).data
    : (await api.POST("/api/v1/auth/logout").catch(() => undefined))?.data;
  const redirect = result?.redirect_to;
  if (redirect) {
    window.location.assign(redirect);
    return;
  }
  const sso = client.getQueryData<AuthState>(AUTH_KEY)?.sso_available ?? mode === "oidc";
  client.removeQueries({ predicate: (query) => query.queryKey[0] !== "auth" });
  client.setQueryData<AuthState>(AUTH_KEY, {
    mode,
    user: null,
    must_change_password: false,
    mfa_setup_required: false,
    sso_available: sso,
    sso_linked: false,
    local_login: false,
  });
}
