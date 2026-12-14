import { isApiError } from "@/api/client";
import { usePlugins, useSetPlugin } from "@/api/queries/plugins";
import { Category, Checkbox, Loading, Tag, toast } from "@/components/ui";
import { useI18n } from "@/lib/i18n";

function errorText(error: unknown): string {
  if (isApiError(error)) return error.detail ?? error.title;
  return error instanceof Error ? error.message : String(error);
}

/**
 * Beheer › Plugins (alleen Admin): optionele onderdelen aan- of uitzetten. De kern (thema's,
 * hosts, scripts, aanmelden) staat er niet tussen en blijft altijd werken.
 */
export function PluginsSection() {
  const { t } = useI18n();
  const query = usePlugins();
  const save = useSetPlugin();
  if (query.isError && isApiError(query.error) && query.error.status === 403) return null;
  const off = query.data?.filter((plugin) => !plugin.enabled).length ?? 0;
  return (
    <Category
      title={t("beheer.plugins")}
      meta={
        query.data ? (
          <Tag data-testid="plugins-status">
            {t("beheer.pluginsCount", { on: query.data.length - off, all: query.data.length })}
          </Tag>
        ) : null
      }
      defaultOpen={false}
      storageKey="cssthema.beheer.plugins"
    >
      <div className="grid gap-2.5 px-3.5 pb-3" data-testid="plugins">
        <p className="m-0 text-[12.5px] text-muted">{t("beheer.pluginsHint")}</p>
        {query.isPending ? (
          <Loading />
        ) : !query.data ? (
          <p className="m-0 text-err">{errorText(query.error)}</p>
        ) : (
          query.data.map((plugin) => (
            <div key={plugin.key} className="grid gap-0.5">
              <div className="flex flex-wrap items-center gap-2">
                <Checkbox
                  label={plugin.title}
                  checked={plugin.enabled}
                  disabled={plugin.source === "omgeving" || save.isPending}
                  onChange={(event) =>
                    save.mutate(
                      { key: plugin.key, enabled: event.target.checked },
                      {
                        onSuccess: () =>
                          toast.ok(
                            event.target.checked
                              ? t("beheer.pluginOn", { name: plugin.title })
                              : t("beheer.pluginOff", { name: plugin.title }),
                          ),
                        onError: (error) => toast.err(errorText(error)),
                      },
                    )
                  }
                  data-testid={`plugin-${plugin.key}`}
                />
                {plugin.experimental && (
                  <Tag
                    tone="mid"
                    title={t("beheer.pluginExperimentalHint")}
                    data-testid={`plugin-experimental-${plugin.key}`}
                  >
                    {t("beheer.pluginExperimental")}
                  </Tag>
                )}
              </div>
              <span className="pl-6 text-[12px] text-muted">
                {plugin.description}
                {plugin.source === "omgeving" && ` ${t("beheer.pluginFromEnv")}`}
              </span>
            </div>
          ))
        )}
      </div>
    </Category>
  );
}
