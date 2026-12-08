import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, send, shouldRetry } from "../client";
import type { components } from "../schema";

export type NtfySettings = components["schemas"]["NtfySettings"];
export type NtfySettingsUpdate = components["schemas"]["NtfySettingsUpdate"];

export const ntfyKeys = { settings: ["settings", "ntfy"] as const };

/** Beheer › Meldingen (ntfy) (403 voor wie geen Admin is, 404 als de plugin uit staat). */
export function useNtfySettings(enabled = true) {
  return useQuery({
    queryKey: ntfyKeys.settings,
    queryFn: async ({ signal }) => (await send(api.GET("/api/v1/settings/ntfy", { signal }))).data,
    retry: shouldRetry,
    enabled,
    // Een formulier: niet stil verversen terwijl de admin typt.
    refetchOnWindowFocus: false,
  });
}

export function useSaveNtfySettings() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (body: NtfySettingsUpdate) =>
      (await send(api.PUT("/api/v1/settings/ntfy", { body }))).data,
    onSuccess: (data) => client.setQueryData(ntfyKeys.settings, data),
  });
}

export async function sendNtfyTest() {
  return (await send(api.POST("/api/v1/settings/ntfy/test"))).data;
}
