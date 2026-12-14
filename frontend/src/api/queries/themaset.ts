import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, send, shouldRetry } from "../client";
import type { components } from "../schema";

export type Themaset = components["schemas"]["Themaset"];
export type CtTheme = components["schemas"]["CtThemeView"];
export type CtHost = components["schemas"]["CtHost"];
export type CtHostInput = components["schemas"]["CtHostInput"];

export const themasetKeys = {
  all: ["themaset"] as const,
  npm: (hostname: string) => ["themaset", "npm", hostname] as const,
};

/** Pagina Themaset (plugin themaset; 404 als hij uit staat). */
export function useThemaset() {
  return useQuery({
    queryKey: themasetKeys.all,
    queryFn: async ({ signal }) => (await send(api.GET("/api/v1/themaset", { signal }))).data,
    retry: shouldRetry,
    refetchOnWindowFocus: false,
  });
}

export function useSaveThemasetSettings() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (body: { domein: string; bron: string }) =>
      (await send(api.PUT("/api/v1/themaset/instellingen", { body }))).data,
    onSuccess: (data) => {
      client.setQueryData(themasetKeys.all, data);
      void client.invalidateQueries({ queryKey: ["themaset", "npm"] });
    },
  });
}

export function usePutCtHost() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async ({ hostname, body }: { hostname: string; body: CtHostInput }) =>
      (
        await send(
          api.PUT("/api/v1/themaset/hosts/{hostname}", { params: { path: { hostname } }, body }),
        )
      ).data,
    onSuccess: (data, { hostname }) => {
      client.setQueryData(themasetKeys.all, data);
      void client.invalidateQueries({ queryKey: themasetKeys.npm(hostname) });
    },
  });
}

export function useDeleteCtHost() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (hostname: string) =>
      (
        await send(
          api.DELETE("/api/v1/themaset/hosts/{hostname}", { params: { path: { hostname } } }),
        )
      ).data,
    onSuccess: (data) => client.setQueryData(themasetKeys.all, data),
  });
}

/** Het blok voor NPM > Advanced van één host. */
export function useCtNpmFragment(hostname: string | null) {
  return useQuery({
    queryKey: themasetKeys.npm(hostname ?? ""),
    queryFn: async ({ signal }) =>
      (
        await send(
          api.GET("/api/v1/themaset/hosts/{hostname}/npm", {
            params: { path: { hostname: hostname! } },
            signal,
          }),
        )
      ).data,
    enabled: hostname !== null,
    retry: shouldRetry,
  });
}
