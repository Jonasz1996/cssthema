import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";
import { api, send } from "@/api/client";
import { AUTH_KEY, type AuthState, useAuthState } from "@/features/auth/queries";
import { useMeta } from "@/features/themes/hooks/use-meta";
import { isLocale, type Locale, setLocale as applyLocale } from "@/lib/i18n";
import { writeStorage } from "@/lib/storage";
import { browserLocale, DEFAULT_LOCALE_STORAGE_KEY, LOCALE_STORAGE_KEY } from "./ui-store";

/**
 * Welke taal geldt: de keuze van het account (Mijn account), anders de keuze in deze browser
 * (knop in de balk), anders de standaardtaal van de installatie (Beheer > Systeem of
 * DEFAULT_LANGUAGE, via `/meta`). Een taal die dit dashboard niet kent, telt niet.
 */
export function pickLocale(
  own: string | null | undefined,
  browser: string | null,
  installation: string | null | undefined,
): Locale | null {
  for (const candidate of [own, browser, installation]) {
    if (isLocale(candidate)) return candidate;
  }
  return null;
}

/** Past de taal toe zodra het account en de standaardtaal bekend zijn (in de shell). */
export function useLanguageSync(): void {
  const auth = useAuthState();
  const meta = useMeta();
  const own = auth.data?.user?.language;
  const installation = meta.data?.default_language;
  useEffect(() => {
    if (isLocale(installation)) writeStorage(DEFAULT_LOCALE_STORAGE_KEY, installation);
    const locale = pickLocale(own, browserLocale(), installation);
    if (locale) applyLocale(locale);
  }, [own, installation]);
}

/** Je eigen taal bewaren (geldt dan op elke browser waar je aanmeldt); null = standaardtaal. */
export function useSetOwnLanguage() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async (language: string | null) =>
      (await send(api.PUT("/api/v1/account/taal", { body: { language } }))).data,
    onSuccess: (data) => {
      client.setQueryData<AuthState>(AUTH_KEY, (state) =>
        state?.user
          ? { ...state, user: { ...state.user, language: data.language ?? null } }
          : state,
      );
      if (data.language && isLocale(data.language)) {
        applyLocale(data.language);
        writeStorage(LOCALE_STORAGE_KEY, data.language);
      } else {
        writeStorage(LOCALE_STORAGE_KEY, null);
      }
    },
  });
}
