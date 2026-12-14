import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, send, shouldRetry } from "../client";
import type { components } from "../schema";

export type PluginState = components["schemas"]["PluginState"];

/** Sleutels van de plugins in de backend (`cssthema.plugins`). */
export type PluginKey =
  | "huisstijl"
  | "npm"
  | "hostcontrole"
  | "ai"
  | "clusterforge"
  | "importer"
  | "paletten"
  | "lokale-bestanden"
  | "versiedetectie"
  | "stapelcontrole"
  | "ongetest"
  | "contrastcheck"
  | "ntfy"
  | "updates"
  | "themaset";

export const pluginKeys = {
  all: ["plugins"] as const,
  disabled: ["plugins", "uit"] as const,
};

/** Beheer › Plugins (403 voor wie geen Admin is). */
export function usePlugins() {
  return useQuery({
    queryKey: pluginKeys.all,
    queryFn: async ({ signal }) => (await send(api.GET("/api/v1/plugins", { signal }))).data,
    retry: shouldRetry,
  });
}

/** Welke plugins uit staan; voor iedereen, zodat het dashboard hun knoppen verbergt. */
export function useDisabledPlugins() {
  return useQuery({
    queryKey: pluginKeys.disabled,
    queryFn: async ({ signal }) => {
      const { data } = await send(api.GET("/api/v1/plugins/uit", { signal }));
      // Een oudere api (of een proxy) die iets anders antwoordt: dan staat alles aan.
      return Array.isArray(data) ? data : [];
    },
    staleTime: 60_000,
    retry: shouldRetry,
  });
}

/**
 * Staat deze plugin aan? Tijdens het laden (of als de vraag mislukt) wel: een knop die dan
 * toch 404 geeft, is beter dan een functie die stil verdwijnt.
 */
export function usePluginOn(key: PluginKey): boolean {
  const { data } = useDisabledPlugins();
  return !(data ?? []).includes(key);
}

export function useSetPlugin() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async ({ key, enabled }: { key: string; enabled: boolean }) =>
      (
        await send(
          api.PUT("/api/v1/plugins/{key}", { params: { path: { key } }, body: { enabled } }),
        )
      ).data,
    onSuccess: (data) => {
      client.setQueryData(pluginKeys.all, data);
      client.setQueryData(
        pluginKeys.disabled,
        data.filter((plugin) => !plugin.enabled).map((plugin) => plugin.key),
      );
    },
  });
}
