import { useMutation } from "@tanstack/react-query";
import { api, send, type ApiError } from "../client";
import type { AiProposal, AiProposalRequest } from "../types";

/**
 * CSS-voorstel van Claude voor de app op een snapshot (stappenplan D6). De server slaat niets
 * op: de editor zet de CSS in de draft en de gebruiker kijkt hem na in de preview.
 */
export async function proposeCss(
  themeId: string,
  request: AiProposalRequest,
  signal?: AbortSignal,
): Promise<AiProposal> {
  const { data } = await send(
    api.POST("/api/v1/themes/{theme_id}/ai-voorstel", {
      params: { path: { theme_id: themeId } },
      body: request,
      signal,
    }),
  );
  return data;
}

export function useProposeCss(themeId: string) {
  return useMutation<AiProposal, ApiError, AiProposalRequest>({
    mutationFn: (request) => proposeCss(themeId, request),
  });
}
