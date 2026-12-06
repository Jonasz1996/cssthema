import {
  queryOptions,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from "@tanstack/react-query";
import { api, saveBlob, send, sendDownload, shouldRetry, type ApiError } from "../client";
import type {
  HostBinding,
  HostBindingInput,
  HostBulkRequest,
  HostBulkResult,
  HostCheckStarted,
  HostDriftAccepted,
  HostHealthOverview,
  HostImportRequest,
  HostImportResult,
  HostNpmConfig,
  HostOptions,
  HuisstijlPlan,
  HuisstijlRequest,
  NpmFetchRequest,
  NpmFetchResult,
} from "../types";
import { hostKeys } from "./keys";
import type { QueryHookOptions } from "./options";

/**
 * Host-koppelingen: welke thema's en scripts elke proxy host krijgt via
 * `/host/<hostnaam>.css|.js`. In NPM staat overal dezelfde `sub_filter`-regel met `$host`; de
 * koppeling `*` geldt voor elke host zonder eigen rij.
 */

export const DEFAULT_HOST = "*";

/** Zo vaak `GET /hosts/health` opnieuw zolang een controle loopt. */
export const HOST_CHECK_POLL_MS = 2000;

// --- fetchers -------------------------------------------------------------------------------

export async function fetchHosts(signal?: AbortSignal): Promise<HostBinding[]> {
  const { data } = await send(api.GET("/api/v1/hosts", { signal }));
  return data;
}

export async function fetchHostOptions(signal?: AbortSignal): Promise<HostOptions> {
  const { data } = await send(api.GET("/api/v1/hosts/options", { signal }));
  return data;
}

export async function createHost(body: HostBindingInput): Promise<HostBinding> {
  const { data } = await send(api.POST("/api/v1/hosts", { body }));
  return data;
}

export interface UpdateHostInput {
  id: string;
  body: HostBindingInput;
}

export async function updateHost({ id, body }: UpdateHostInput): Promise<HostBinding> {
  const { data } = await send(
    api.PUT("/api/v1/hosts/{binding_id}", { params: { path: { binding_id: id } }, body }),
  );
  return data;
}

export async function deleteHost(id: string): Promise<void> {
  await send(api.DELETE("/api/v1/hosts/{binding_id}", { params: { path: { binding_id: id } } }));
}

export async function importHosts(body: HostImportRequest): Promise<HostImportResult> {
  const { data } = await send(api.POST("/api/v1/hosts/import", { body }));
  return data;
}

export type NpmVariant = HostNpmConfig["variant"];

export async function fetchNpmConfig(
  hostname: string,
  variant: NpmVariant,
  signal?: AbortSignal,
): Promise<HostNpmConfig> {
  const { data } = await send(
    api.GET("/api/v1/hosts/npm-config", { params: { query: { hostname, variant } }, signal }),
  );
  return data;
}

export async function fetchHostHealth(signal?: AbortSignal): Promise<HostHealthOverview> {
  const { data } = await send(api.GET("/api/v1/hosts/health", { signal }));
  return data;
}

/** Alle hosts controleren, of met `hostnames` alleen die (R3-2). */
export async function startHostCheck(hostnames?: string[]): Promise<HostCheckStarted> {
  const { data } = await send(
    api.POST("/api/v1/hosts/check", hostnames ? { body: { hostnames } } : {}),
  );
  return data;
}

export async function acceptDrift(hostnames: string[] | null): Promise<HostDriftAccepted> {
  const { data } = await send(api.POST("/api/v1/hosts/drift/accept", { body: { hostnames } }));
  return data;
}

export async function forgetSeenHost(hostname: string): Promise<void> {
  await send(api.DELETE("/api/v1/hosts/seen/{hostname}", { params: { path: { hostname } } }));
}

export async function forgetAllSeenHosts(): Promise<void> {
  await send(api.DELETE("/api/v1/hosts/seen"));
}

export async function bulkHosts(body: HostBulkRequest): Promise<HostBulkResult> {
  const { data } = await send(api.POST("/api/v1/hosts/bulk", { body }));
  return data;
}

export async function huisstijlHosts(body: HuisstijlRequest): Promise<HuisstijlPlan> {
  const { data } = await send(api.POST("/api/v1/hosts/huisstijl", { body }));
  return data;
}

export async function fetchNpmHosts(body: NpmFetchRequest): Promise<NpmFetchResult> {
  const { data } = await send(api.POST("/api/v1/hosts/npm", { body }));
  return data;
}

// --- query-opties ---------------------------------------------------------------------------

export const hostQueries = {
  list: () =>
    queryOptions<HostBinding[], ApiError>({
      queryKey: hostKeys.list(),
      queryFn: ({ signal }) => fetchHosts(signal),
      retry: shouldRetry,
    }),
  options: () =>
    queryOptions<HostOptions, ApiError>({
      queryKey: hostKeys.options(),
      queryFn: ({ signal }) => fetchHostOptions(signal),
      retry: shouldRetry,
    }),
  /** Ververst om de {@link HOST_CHECK_POLL_MS} zolang `check_running`. */
  health: () =>
    queryOptions<HostHealthOverview, ApiError>({
      queryKey: hostKeys.health(),
      queryFn: ({ signal }) => fetchHostHealth(signal),
      retry: shouldRetry,
      refetchInterval: (query) => (query.state.data?.check_running ? HOST_CHECK_POLL_MS : false),
    }),
};

// --- cache ----------------------------------------------------------------------------------

/** Zelfde volgorde als de server: `*` eerst, daarna op hostnaam. */
export function compareHosts(a: HostBinding, b: HostBinding): number {
  if (a.hostname === b.hostname) return 0;
  if (a.hostname === DEFAULT_HOST) return -1;
  if (b.hostname === DEFAULT_HOST) return 1;
  return a.hostname < b.hostname ? -1 : 1;
}

function putHost(queryClient: QueryClient, host: HostBinding): void {
  queryClient.setQueryData<HostBinding[]>(hostKeys.list(), (old) =>
    old ? [...old.filter((item) => item.id !== host.id), host].sort(compareHosts) : old,
  );
}

/**
 * Alles onder `["hosts"]`: een nieuwe of gewiste koppeling verandert ook `bound`, de status en
 * de preview-stapels en het gebruik van een thema in de editor.
 */
function refreshHosts(queryClient: QueryClient): void {
  void queryClient.invalidateQueries({ queryKey: hostKeys.all });
}

function refreshHealth(queryClient: QueryClient): void {
  void queryClient.invalidateQueries({ queryKey: hostKeys.health() });
}

// --- hooks ----------------------------------------------------------------------------------

/** Alle koppelingen, `*` eerst. */
export function useHosts(options: QueryHookOptions = {}) {
  return useQuery({ ...hostQueries.list(), ...options });
}

/** Te kiezen thema's en scripts, en de `sub_filter`-regel voor NPM. */
export function useHostOptions(options: QueryHookOptions = {}) {
  return useQuery({ ...hostQueries.options(), ...options });
}

/** Het vaste Advanced-blok voor één host (knop "NPM-config kopiëren"). */
export function useNpmConfig(hostname: string | null, variant: NpmVariant) {
  return useQuery({
    queryKey: hostKeys.npmConfig(hostname ?? "", variant),
    queryFn: ({ signal }) => fetchNpmConfig(hostname ?? "", variant, signal),
    enabled: hostname !== null,
    retry: shouldRetry,
  });
}

/** Per host: laatst geladen, ontbrekende onderdelen en de laatste controle. */
export function useHostHealth(options: QueryHookOptions = {}) {
  return useQuery({ ...hostQueries.health(), ...options });
}

/**
 * `POST /hosts/check` (202): de controle loopt op de achtergrond. `started: false` betekent dat
 * er al een liep; in beide gevallen gaat de cache op `check_running`, zodat het pollen start.
 */
export function useStartHostCheck() {
  const queryClient = useQueryClient();
  return useMutation<HostCheckStarted, ApiError, string[] | void>({
    mutationFn: (hostnames) => startHostCheck(hostnames ?? undefined),
    onSuccess: () => {
      queryClient.setQueryData<HostHealthOverview>(hostKeys.health(), (old) =>
        old ? { ...old, check_running: true } : old,
      );
      refreshHealth(queryClient);
    },
  });
}

/**
 * `POST /hosts/drift/accept`: de huidige pagina wordt de nieuwe basis van de thema-controle
 * (na het thema bijgewerkt te hebben, of als de melding vals was).
 */
export function useAcceptDrift() {
  const queryClient = useQueryClient();
  return useMutation<HostDriftAccepted, ApiError, string[] | null>({
    mutationFn: acceptDrift,
    onSettled: () => refreshHealth(queryClient),
  });
}

/** `DELETE /hosts/seen/{hostname}`: de host verdwijnt uit "laatst geladen". */
export function useForgetSeenHost() {
  const queryClient = useQueryClient();
  return useMutation<void, ApiError, string>({
    mutationFn: forgetSeenHost,
    onSuccess: (_data, hostname) => {
      queryClient.setQueryData<HostHealthOverview>(hostKeys.health(), (old) =>
        old
          ? {
              ...old,
              hosts: old.hosts.filter((host) => host.bound || host.hostname !== hostname),
            }
          : old,
      );
      refreshHealth(queryClient);
    },
    onError: () => refreshHealth(queryClient),
  });
}

/** `DELETE /hosts/seen`: elke host zonder eigen koppeling verdwijnt uit "laatst geladen". */
export function useForgetAllSeenHosts() {
  const queryClient = useQueryClient();
  return useMutation<void, ApiError, void>({
    mutationFn: forgetAllSeenHosts,
    onSettled: () => refreshHealth(queryClient),
  });
}

/**
 * `POST /hosts/bulk`: één wijziging voor veel koppelingen (naam toevoegen, weghalen, vervangen,
 * aan/uit). Fouten: 422 `validation_error`.
 */
export function useBulkHosts() {
  const queryClient = useQueryClient();
  return useMutation<HostBulkResult, ApiError, HostBulkRequest>({
    mutationFn: bulkHosts,
    onSuccess: () => refreshHosts(queryClient),
  });
}

/** Themapakket (B4): huisstijl voor Authentik (login en e-mails) en NPM, als zip. */
/** `GET /hosts/export` (R4-3): alle koppelingen als JSON-bestand. */
export async function downloadHostsExport(): Promise<void> {
  const file = await sendDownload(
    api.GET("/api/v1/hosts/export", { parseAs: "blob" }),
    "cssthema-hosts.json",
  );
  saveBlob(file.blob, file.filename);
}

export async function downloadHuisstijlPackage(): Promise<void> {
  const file = await sendDownload(
    api.GET("/api/v1/hosts/huisstijl/pakket", { parseAs: "blob" }),
    "cssthema-themapakket.zip",
  );
  saveBlob(file.blob, file.filename);
}

/** De e-mails van het themapakket met voorbeeldgegevens (R2-4); alleen als `enabled`. */
export function useHuisstijlEmails(enabled: boolean) {
  return useQuery({
    queryKey: hostKeys.emails(),
    queryFn: ({ signal }) =>
      send(api.GET("/api/v1/hosts/huisstijl/pakket/emails", { signal })).then((r) => r.data),
    enabled,
    retry: shouldRetry,
    staleTime: 5 * 60_000,
  });
}

/**
 * `POST /hosts/huisstijl`: zonder `apply` een droge run (verandert niets), met `apply` de
 * huisstijl op de gekozen hosts zetten en ontbrekende thema's uit de repo publiceren.
 */
export function useHuisstijlHosts() {
  const queryClient = useQueryClient();
  return useMutation<HuisstijlPlan, ApiError, HuisstijlRequest>({
    mutationFn: huisstijlHosts,
    onSuccess: (plan) => {
      if (plan.applied) refreshHosts(queryClient);
    },
  });
}

/**
 * `POST /hosts/npm`: inloggen bij NPM (met 2FA) en de proxy hosts lezen; niets wordt bewaard.
 * Fouten: 422 `npm_login_failed`, 502 `npm_unavailable`.
 */
export function useNpmHosts() {
  return useMutation<NpmFetchResult, ApiError, NpmFetchRequest>({ mutationFn: fetchNpmHosts });
}

/** `POST /hosts`. Fouten: 409 `host_conflict`, 422 `validation_error` (veldfouten). */
export function useCreateHost() {
  const queryClient = useQueryClient();
  return useMutation<HostBinding, ApiError, HostBindingInput>({
    mutationFn: createHost,
    onSuccess: (host) => {
      putHost(queryClient, host);
      refreshHosts(queryClient);
    },
  });
}

/** `PUT /hosts/{id}` (ook voor aan/uit). Fouten: 404, 409 `host_conflict`, 422. */
export function useUpdateHost() {
  const queryClient = useQueryClient();
  return useMutation<HostBinding, ApiError, UpdateHostInput>({
    mutationFn: updateHost,
    onSuccess: (host) => {
      putHost(queryClient, host);
      refreshHosts(queryClient);
    },
  });
}

/** `DELETE /hosts/{id}`: de host volgt daarna `*`. */
export function useDeleteHost() {
  const queryClient = useQueryClient();
  return useMutation<void, ApiError, string>({
    mutationFn: deleteHost,
    onSuccess: (_data, id) => {
      queryClient.setQueryData<HostBinding[]>(hostKeys.list(), (old) =>
        old ? old.filter((item) => item.id !== id) : old,
      );
      refreshHosts(queryClient);
    },
    onError: () => refreshHosts(queryClient),
  });
}

/** `POST /hosts/import`: koppelingen overnemen uit een NPM-config. */
export function useImportHosts() {
  const queryClient = useQueryClient();
  return useMutation<HostImportResult, ApiError, HostImportRequest>({
    mutationFn: importHosts,
    onSuccess: () => refreshHosts(queryClient),
  });
}

/** Z4: thema's uit de repo die anders zijn dan hun live versie (na een update van cssthema). */
export function useRepoThemeUpdates(enabled = true) {
  return useQuery({
    queryKey: hostKeys.repoUpdates(),
    queryFn: ({ signal }) =>
      send(api.GET("/api/v1/hosts/huisstijl/updates", { signal })).then((r) => r.data),
    enabled,
    retry: shouldRetry,
    staleTime: 5 * 60_000,
  });
}

/** Z4: de repo-versie van deze thema's publiceren (nieuwe versie, terug te draaien). */
export function useApplyRepoThemeUpdates() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (slugs: string[]) =>
      send(api.POST("/api/v1/hosts/huisstijl/updates", { body: { slugs } })).then((r) => r.data),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: hostKeys.repoUpdates() });
      void queryClient.invalidateQueries({ queryKey: ["themes"] });
    },
  });
}
