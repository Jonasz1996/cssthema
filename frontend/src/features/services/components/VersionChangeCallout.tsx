import { Link } from "react-router";
import { usePluginOn } from "@/api/queries/plugins";
import { useServices } from "@/api/queries/services";
import { Callout } from "@/components/ui";
import { formatDateTime, formatRelativeTime } from "@/features/themes/lib/format";
import { listOf } from "@/features/themes/lib/list";
import { useI18n } from "@/lib/i18n";
import { recentVersionChanges } from "../lib/services";

/** Zoveel regels toont de melding; de rest staat op Services (filter ClusterForge). */
const MAX_LINES = 5;

/**
 * V5: melding op Dashboard en Services als een app de laatste dagen een nieuwe versie kreeg
 * (bv. Zabbix 7.4 → 8.0). cssthema schreef dan al een voorstel in de draft van het thema
 * (V3/V4); de link opent die draft in de editor, waar Publiceren draft en live naast elkaar
 * toont. Zonder thema: link om er een te maken.
 */
export function VersionChangeCallout() {
  const { t, tc, locale } = useI18n();
  // Hoort bij de plugin versiedetectie: staat die uit, dan geen melding.
  const on = usePluginOn("versiedetectie");
  const changes = recentVersionChanges(listOf(useServices().data));
  if (!on || changes.length === 0) return null;
  return (
    <Callout
      tone="mid"
      data-testid="version-changes"
      title={`⬆ ${tc("services.versionChangesTitle", changes.length)}`}
    >
      <p className="m-0">{t("services.versionChangesText")}</p>
      <ul className="m-0 mt-1.5 list-none p-0">
        {changes.slice(0, MAX_LINES).map(({ service, from, to, at }) => {
          const theme = service.themes[0];
          return (
            <li key={service.id} data-testid="version-change" className="py-0.5">
              <strong>{service.name}</strong> {from} → {to}{" "}
              <time className="text-dim" dateTime={at} title={formatDateTime(at, locale)}>
                ({formatRelativeTime(at, locale)})
              </time>
              {" · "}
              {theme ? (
                <Link to={`/editor/${encodeURIComponent(theme.id)}`} className="underline">
                  {t("services.versionChangeOpen", { name: theme.name })}
                </Link>
              ) : (
                <Link
                  to={`/themes?new=1&dienst=${encodeURIComponent(service.id)}`}
                  className="underline"
                >
                  {t("services.versionChangeNoTheme")}
                </Link>
              )}
            </li>
          );
        })}
      </ul>
      {changes.length > MAX_LINES && (
        <p className="m-0 mt-1">
          <Link to="/services?filter=clusterforge" className="underline">
            {tc("services.versionChangesMore", changes.length - MAX_LINES)}
          </Link>
        </p>
      )}
    </Callout>
  );
}
