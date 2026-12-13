import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { api, isApiError, send, shouldRetry } from "@/api/client";
import { useSetOwnLanguage } from "@/app/language";
import { Category, Field, Select, toast } from "@/components/ui";
import { useAuthState } from "@/features/auth/queries";
import { LOCALES, translateIn, useI18n } from "@/lib/i18n";

const DEFAULT_KEY = ["settings", "taal"] as const;

function name(code: string): string {
  return translateIn(code, "common.languageName");
}

/**
 * Beheer › Taal: je eigen taal (elk account, geldt op elke browser) en, voor een admin, de
 * standaardtaal van deze installatie voor wie zelf niets koos. De lijst = de vertaalbestanden.
 */
export function LanguageSection() {
  const { t } = useI18n();
  const auth = useAuthState();
  const client = useQueryClient();
  const saveOwn = useSetOwnLanguage();
  const installation = useQuery({
    queryKey: DEFAULT_KEY,
    queryFn: async ({ signal }) => (await send(api.GET("/api/v1/settings/taal", { signal }))).data,
    retry: shouldRetry,
  });
  const saveDefault = useMutation({
    mutationFn: async (language: string) =>
      (await send(api.PUT("/api/v1/settings/taal", { body: { language } }))).data,
    onSuccess: (data) => {
      client.setQueryData(DEFAULT_KEY, data);
      void client.invalidateQueries({ queryKey: ["meta"] });
      toast.ok(t("beheer.languageSaved"));
    },
    onError: (error) =>
      toast.err(isApiError(error) ? (error.detail ?? error.title) : String(error)),
  });
  const user = auth.data?.user;
  const canSaveOwn = !!user && auth.data?.mode !== "geen";
  const admin = installation.isSuccess;
  if (!canSaveOwn && !admin) return null;
  return (
    <Category title={t("beheer.language")} defaultOpen={false} storageKey="cssthema.beheer.taal">
      <div className="grid gap-3 px-3.5 pb-3 sm:grid-cols-2" data-testid="language-settings">
        {canSaveOwn && (
          <Field label={t("beheer.languageOwn")} hint={t("beheer.languageOwnHint")}>
            <Select
              value={user?.language ?? ""}
              disabled={saveOwn.isPending}
              onChange={(e) =>
                saveOwn.mutate(e.target.value || null, {
                  onSuccess: () => toast.ok(t("beheer.languageSaved")),
                })
              }
              data-testid="language-own"
            >
              <option value="">{t("beheer.languageUseDefault")}</option>
              {LOCALES.map((code) => (
                <option key={code} value={code} lang={code}>
                  {name(code)}
                </option>
              ))}
            </Select>
          </Field>
        )}
        {admin && installation.data && (
          <Field
            label={t("beheer.languageDefault")}
            hint={
              installation.data.source === "omgeving"
                ? t("beheer.languageDefaultEnv")
                : t("beheer.languageDefaultHint")
            }
          >
            <Select
              value={installation.data.language}
              disabled={installation.data.source === "omgeving" || saveDefault.isPending}
              onChange={(e) => saveDefault.mutate(e.target.value)}
              data-testid="language-default"
            >
              {LOCALES.map((code) => (
                <option key={code} value={code} lang={code}>
                  {name(code)}
                </option>
              ))}
            </Select>
          </Field>
        )}
      </div>
    </Category>
  );
}
