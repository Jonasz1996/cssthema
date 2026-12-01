import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, send } from "@/api/client";
import type { components } from "@/api/schema";

export type UserRow = components["schemas"]["UserOut"];
export type UserUpdate = components["schemas"]["UserUpdate"];
export type LoginEvent = components["schemas"]["LoginEvent"];

const USERS_KEY = ["users"] as const;

export function useUsers() {
  return useQuery({
    queryKey: [...USERS_KEY, "list"],
    queryFn: async ({ signal }) => (await send(api.GET("/api/v1/users", { signal }))).data,
  });
}

export function useLoginEvents() {
  return useQuery({
    queryKey: [...USERS_KEY, "logins"],
    queryFn: async ({ signal }) =>
      (await send(api.GET("/api/v1/users/logins", { params: { query: { limit: 100 } }, signal })))
        .data,
  });
}

export function useUpdateUser() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, body }: { id: string; body: UserUpdate }) =>
      (
        await send(
          api.PATCH("/api/v1/users/{user_id}", { params: { path: { user_id: id } }, body }),
        )
      ).data,
    onSettled: () => void client.invalidateQueries({ queryKey: USERS_KEY }),
  });
}

/** Authentik ontkoppelen voor een ander lokaal account (R16-5, Admin). */
export function useSsoUnlinkUser() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) =>
      (
        await send(
          api.POST("/api/v1/users/{user_id}/sso-unlink", { params: { path: { user_id: id } } }),
        )
      ).data,
    onSettled: () => void client.invalidateQueries({ queryKey: USERS_KEY }),
  });
}
