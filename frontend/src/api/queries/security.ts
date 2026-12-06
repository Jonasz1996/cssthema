import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
  keepPreviousData,
} from "@tanstack/react-query";
import { api, saveBlob, send, sendDownload, shouldRetry } from "../client";
import type { components } from "../schema";

/** Beheer (docs/05 § 4.2, § 4.12): versie, API-keys en de audit-log. */

export type ApiKey = components["schemas"]["ApiKeyOut"];
export type ApiKeyCreated = components["schemas"]["ApiKeyCreated"];
export type ApiKeyScope = components["schemas"]["ApiKeyScope"];
export type AuditEntry = components["schemas"]["AuditEntry"];
export type MetaInfo = components["schemas"]["MetaInfo"];
export type SystemInfo = components["schemas"]["SystemInfo"];
export type SsoSettings = components["schemas"]["SsoSettings"];
export type SsoSettingsUpdate = components["schemas"]["SsoSettingsUpdate"];

export const API_KEY_SCOPES: readonly ApiKeyScope[] = [
  "themes:read",
  "themes:write",
  "themes:publish",
  "services:read",
  "services:write",
  "audit:read",
  "snapshots:push",
];

export const securityKeys = {
  meta: ["meta"] as const,
  apiKeys: ["api-keys"] as const,
  audit: ["audit"] as const,
  system: ["system"] as const,
  sso: ["settings", "sso"] as const,
};

export function useMeta() {
  return useQuery({
    queryKey: securityKeys.meta,
    queryFn: async ({ signal }) => (await send(api.GET("/api/v1/meta", { signal }))).data,
    staleTime: 5 * 60_000,
    retry: shouldRetry,
  });
}

/** Systeeminfo voor Beheer (R4-10); 403 voor wie geen Admin is (dan geen nieuwe poging). */
export function useSystemInfo() {
  return useQuery({
    queryKey: securityKeys.system,
    queryFn: async ({ signal }) => (await send(api.GET("/api/v1/system", { signal }))).data,
    staleTime: 60_000,
    retry: shouldRetry,
  });
}

export function useApiKeys() {
  return useQuery({
    queryKey: securityKeys.apiKeys,
    queryFn: async ({ signal }) => (await send(api.GET("/api/v1/api-keys", { signal }))).data,
    retry: shouldRetry,
  });
}

export interface CreateApiKeyInput {
  name: string;
  scopes: ApiKeyScope[];
  expires_at?: string | null;
}

export function useCreateApiKey() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (body: CreateApiKeyInput) =>
      (await send(api.POST("/api/v1/api-keys", { body }))).data,
    onSuccess: () =>
      Promise.all([
        client.invalidateQueries({ queryKey: securityKeys.apiKeys }),
        client.invalidateQueries({ queryKey: securityKeys.audit }),
      ]),
  });
}

/** Een key hernoemen (R10-6); geheim en scopes blijven. */
export function useRenameApiKey() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async ({ keyId, name }: { keyId: string; name: string }) =>
      (
        await send(
          api.PATCH("/api/v1/api-keys/{key_id}", {
            params: { path: { key_id: keyId } },
            body: { name },
          }),
        )
      ).data,
    onSuccess: () =>
      Promise.all([
        client.invalidateQueries({ queryKey: securityKeys.apiKeys }),
        client.invalidateQueries({ queryKey: securityKeys.audit }),
      ]),
  });
}

export function useRevokeApiKey() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (keyId: string) => {
      await send(api.DELETE("/api/v1/api-keys/{key_id}", { params: { path: { key_id: keyId } } }));
    },
    onSuccess: () =>
      Promise.all([
        client.invalidateQueries({ queryKey: securityKeys.apiKeys }),
        client.invalidateQueries({ queryKey: securityKeys.audit }),
      ]),
  });
}

/**
 * Audit log, nieuwste eerst; `action` filtert op het begin van de actie (bv. `theme.`), `actor`
 * op het id van een gebruiker of API-key (R9-7).
 */
export function useAudit(
  pageSize = 50,
  action = "",
  actor = "",
  period: { since?: string; until?: string } = {},
) {
  const prefix = action.trim();
  const since = period.since || undefined;
  const until = period.until || undefined;
  return useInfiniteQuery({
    queryKey: [...securityKeys.audit, pageSize, prefix, actor, since, until],
    // Bij een andere filter de vorige lijst tonen tot de nieuwe er is (geen flits naar "laden").
    placeholderData: keepPreviousData,
    initialPageParam: null as number | null,
    queryFn: async ({ pageParam, signal }) =>
      (
        await send(
          api.GET("/api/v1/audit", {
            params: {
              query: {
                limit: pageSize,
                before_id: pageParam ?? undefined,
                action: prefix || undefined,
                actor: actor || undefined,
                since,
                until,
              },
            },
            signal,
          }),
        )
      ).data,
    getNextPageParam: (last) => last.next_before_id ?? null,
    retry: shouldRetry,
  });
}

export interface AuditExportFilter {
  /** Begin van de actie, bv. `theme.` of `account.login`. */
  action?: string;
  /** `YYYY-MM-DD`, inclusief. */
  since?: string;
  until?: string;
  /** Id van een gebruiker of API-key (R9-7). */
  actor?: string;
}

/** `GET /audit/export.csv` (R3-10): de audit-log als CSV, opgeslagen als bestand. */
export async function downloadAuditCsv(filter: AuditExportFilter): Promise<void> {
  const query = {
    action: filter.action?.trim() || undefined,
    since: filter.since || undefined,
    until: filter.until || undefined,
    actor: filter.actor || undefined,
  };
  const file = await sendDownload(
    api.GET("/api/v1/audit/export.csv", { params: { query }, parseAs: "blob" }),
    "cssthema-audit.csv",
  );
  saveBlob(file.blob, file.filename);
}

/** Beheer > Authentik: wat er ingesteld is (403 voor wie geen Admin is). Het secret komt nooit mee. */
export function useSsoSettings() {
  return useQuery({
    queryKey: securityKeys.sso,
    queryFn: async ({ signal }) => (await send(api.GET("/api/v1/settings/sso", { signal }))).data,
    retry: shouldRetry,
    // Een formulier: niet stil verversen terwijl de admin typt.
    refetchOnWindowFocus: false,
  });
}

export function useSaveSsoSettings() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (body: SsoSettingsUpdate) =>
      (await send(api.PUT("/api/v1/settings/sso", { body }))).data,
    onSuccess: (data) => {
      client.setQueryData(securityKeys.sso, data);
      return Promise.all([
        client.invalidateQueries({ queryKey: ["auth"] }),
        client.invalidateQueries({ queryKey: securityKeys.system }),
        client.invalidateQueries({ queryKey: securityKeys.audit }),
      ]);
    },
  });
}

export async function testSsoIssuer(issuer: string) {
  return (await send(api.POST("/api/v1/settings/sso/test", { body: { issuer } }))).data;
}
