import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, send, shouldRetry } from "../client";
import type { components } from "../schema";

export type OverInfo = components["schemas"]["OverInfo"];
export type ReleaseCheck = components["schemas"]["ReleaseCheck"];
export type Release = components["schemas"]["Release"];
export type UpdateStatus = components["schemas"]["UpdateStatus"];
export type OverSettingsUpdate = components["schemas"]["OverSettingsUpdate"];
export type UpdateStart = components["schemas"]["UpdateStart"];

export const overKeys = {
  info: ["over"] as const,
  releases: ["over", "releases"] as const,
  update: ["over", "update"] as const,
};

/** Beheer › Over & updates (403 voor wie geen Admin is, 404 als de plugin uit staat). */
export function useOver(enabled = true) {
  return useQuery({
    queryKey: overKeys.info,
    queryFn: async ({ signal }) => (await send(api.GET("/api/v1/over", { signal }))).data,
    retry: shouldRetry,
    enabled,
    refetchOnWindowFocus: false,
  });
}

export function useReleases(enabled = true) {
  return useQuery({
    queryKey: overKeys.releases,
    queryFn: async ({ signal }) => (await send(api.GET("/api/v1/over/releases", { signal }))).data,
    retry: shouldRetry,
    enabled,
    staleTime: 10 * 60_000,
    refetchOnWindowFocus: false,
  });
}

export function useRefreshReleases() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async () =>
      (await send(api.GET("/api/v1/over/releases", { params: { query: { vernieuwen: true } } })))
        .data,
    onSuccess: (data) => client.setQueryData(overKeys.releases, data),
  });
}

/** Voortgang van de zelfupdate; elke 3 s zolang er een loopt. */
export function useUpdateStatus(enabled = true) {
  return useQuery({
    queryKey: overKeys.update,
    queryFn: async ({ signal }) => (await send(api.GET("/api/v1/over/update", { signal }))).data,
    retry: shouldRetry,
    enabled,
    refetchInterval: (query) =>
      ["aangevraagd", "bezig"].includes(query.state.data?.state ?? "") ? 3000 : false,
  });
}

export function useStartUpdate() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (body: UpdateStart) =>
      (await send(api.POST("/api/v1/over/update", { body }))).data,
    onSuccess: (data) => client.setQueryData(overKeys.update, data),
  });
}

export function useSaveOverSettings() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (body: OverSettingsUpdate) =>
      (await send(api.PUT("/api/v1/over/instellingen", { body }))).data,
    onSuccess: (data) => {
      client.setQueryData(overKeys.info, data);
      void client.invalidateQueries({ queryKey: overKeys.releases });
    },
  });
}
