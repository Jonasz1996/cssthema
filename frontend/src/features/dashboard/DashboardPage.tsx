import { Link } from "react-router";
import { HealthError } from "@/api/client";
import { useDashboard } from "@/api/queries/dashboard";
import { useHealth } from "@/api/queries/health";
import { usePluginOn } from "@/api/queries/plugins";
import { useHostHealth, useHosts } from "@/api/queries/hosts";
import { useSystemInfo } from "@/api/queries/security";
import type { Theme } from "@/api/types";
import {
  Button,
  ButtonLink,
  Callout,
  Category,
  Code,
  Empty,
  ItemRow,
  Kpi,
  KpiGrid,
  Loading,
  PageHeader,
  Tag,
} from "@/components/ui";
import { healthSummary, isBareHost } from "@/features/hosts/lib/hosts";
import { useServices } from "@/api/queries/services";
import { useThemes } from "@/api/queries/themes";
import { AgentQuietCallout } from "@/features/services/components/AgentQuietCallout";
import { VersionChangeCallout } from "@/features/services/components/VersionChangeCallout";
import { RepoUpdatesCallout } from "@/features/hosts/components/RepoUpdatesCallout";
import {
  changedAfterPublish,
  fromClusterforge,
  lastPublishByService,
} from "@/features/services/lib/services";
import { FavoritesBar } from "@/features/themes/components/FavoritesBar";
import { ThemeStatusTags } from "@/features/themes/components/ThemeStatusTags";
import { editorPath } from "@/features/themes/lib/actions";
import { errorText } from "@/features/themes/lib/errors";
import { formatDateTime, formatRelativeTime } from "@/features/themes/lib/format";
import { countOf, listOf } from "@/features/themes/lib/list";
import { themeSeverity } from "@/features/themes/lib/status";
import { useEditorStore } from "@/features/editor/store";
import { BACKUP_WARN_HOURS, backupTooOld, lowDisks } from "./disks";
import { type I18n, intlLocale, type MessageKey, useI18n } from "@/lib/i18n";

/** Getal voor een KPI-tegel; "—" zolang het (nog) niet bekend is. */
function kpiValue(value: number | null, locale: string): string {
  return value === null ? "—" : value.toLocaleString(locale);
}

const CHECK_LABELS: Readonly<Record<string, MessageKey>> = {
  database: "dashboard.checkDatabase",
  redis: "dashboard.checkRedis",
};

/** Wat er mis is met een health-endpoint, per onderdeel als `/readyz` dat meegaf. */
function healthErrorText(error: Error | null, { t }: Pick<I18n, "t">): string {
  if (!(error instanceof HealthError)) return t("dashboard.healthUnreachable");
  const checks = Object.entries(error.checks);
  if (!checks.length) return t("dashboard.healthHttp", { status: error.status });
  const parts = checks.map(([name, value]) => {
    const key = CHECK_LABELS[name];
    const status = value === "ok" ? t("common.statusOk") : t("common.statusError");
    return `${key ? t(key) : name}: ${status}`;
  });
  return t("dashboard.healthChecks", { checks: parts.join(" · ") });
}

function HealthRow({
  path,
  label,
  hint,
}: {
  path: "/healthz" | "/readyz";
  label: MessageKey;
  hint: MessageKey;
}) {
  const i18n = useI18n();
  const { t } = i18n;
  const { isPending, isError, error } = useHealth(path);
  const state = isPending ? "checking" : isError ? "error" : "ok";
  return (
    <ItemRow
      data-health={path}
      severity={state === "ok" ? "ok" : state === "error" ? "err" : "default"}
      title={t(label)}
      tags={
        <Tag tone={state === "ok" ? "ok" : state === "error" ? "err" : "default"}>
          {state === "ok"
            ? t("common.statusOk")
            : state === "error"
              ? t("common.statusError")
              : t("common.statusChecking")}
        </Tag>
      }
    >
      {state === "error" ? healthErrorText(error, i18n) : t(hint)}
    </ItemRow>
  );
}

/**
 * Z3: app-thema's waarvan de kop "NIET getest" zegt (bv. alleen de loginpagina vastgelegd).
 * Ter info: zo weet je welke thema's je nog eens op een ingelogd scherm moet bekijken.
 */
function UntestedCallout() {
  const { t, tc } = useI18n();
  const themes = useThemes({ limit: 200 });
  const on = usePluginOn("ongetest");
  const untested = (themes.data?.items ?? []).filter((theme) => theme.untested);
  if (!on || untested.length === 0) return null;
  return (
    <Callout
      tone="mid"
      data-testid="untested-themes"
      title={`🧪 ${tc("dashboard.untestedTitle", untested.length)}`}
    >
      <p className="m-0">{t("dashboard.untestedText")}</p>
      <ul className="m-0 mt-1.5 flex list-none flex-wrap gap-1.5 p-0">
        {untested.slice(0, 12).map((theme) => (
          <li key={theme.id}>
            <Link to={`/editor/${encodeURIComponent(theme.id)}`} className="underline">
              {theme.slug}
            </Link>
          </li>
        ))}
        {untested.length > 12 && <li>…</li>}
      </ul>
    </Callout>
  );
}

/** Waarschuwing "geen recente back-up" (R6-6); alleen voor een Admin, alleen zonder Docker. */
function BackupWarning() {
  const { t, locale } = useI18n();
  const info = useSystemInfo();
  if (!backupTooOld(info.data)) return null;
  const at = info.data?.backup_at;
  return (
    <Callout
      tone="err"
      data-backup-warning=""
      title={`🗄 ${t("dashboard.backupOldTitle", { hours: BACKUP_WARN_HOURS })}`}
      actions={
        <ButtonLink variant="alt" size="sm" to="/settings">
          {t("dashboard.diskLowAction")}
        </ButtonLink>
      }
    >
      {at
        ? t("dashboard.backupOldLast", { time: formatDateTime(at, locale) })
        : t("dashboard.backupNever")}{" "}
      {t(
        info.data?.backup_clusterforge
          ? "dashboard.backupOldHelpClusterforge"
          : "dashboard.backupOldHelp",
      )}
    </Callout>
  );
}

/** Waarschuwing "schijf bijna vol" uit Beheer › Systeem (R4-10); alleen voor een Admin. */
function DiskWarning() {
  const { t, locale } = useI18n();
  const info = useSystemInfo();
  const low = lowDisks(info.data);
  if (low.length === 0) return null;
  return (
    <Callout
      tone="err"
      data-disk-warning=""
      title={`💾 ${t("dashboard.diskLowTitle")}`}
      actions={
        <ButtonLink variant="alt" size="sm" to="/settings">
          {t("dashboard.diskLowAction")}
        </ButtonLink>
      }
    >
      <ul className="m-0 list-none p-0">
        {low.map((disk) => (
          <li key={disk.name}>
            {t("dashboard.diskLowLine", {
              name: disk.name,
              path: disk.path,
              percent: new Intl.NumberFormat(intlLocale(locale), {
                style: "percent",
                maximumFractionDigits: 0,
              }).format((disk.free_bytes ?? 0) / (disk.total_bytes ?? 1)),
            })}
          </li>
        ))}
      </ul>
      <p className="m-0 mt-1">{t("dashboard.diskLowHelp")}</p>
    </Callout>
  );
}

/** KPI "Hosts met fout": uit de laatste controle van de Hosts-pagina (`GET /hosts/health`). */
function HostErrorsKpi() {
  const { t, locale } = useI18n();
  const health = useHostHealth();
  const summary = health.isSuccess ? healthSummary(health.data.hosts) : null;
  const errors = summary?.error ?? null;
  return (
    <Kpi
      label={t("hosts.kpiErrors")}
      value={kpiValue(errors, intlLocale(locale))}
      tone={errors ? "bad" : "default"}
      sub={
        summary ? (
          <Link
            to={errors ? "/hosts?problemen=1" : "/hosts"}
            className="text-muted hover:text-white"
          >
            {t("hosts.kpiErrorsSub")} →
          </Link>
        ) : undefined
      }
    />
  );
}

/** KPI "Hosts zonder thema" (R16-2): hosts zonder eigen thema, klik opent Hosts gefilterd. */
function BareHostsKpi() {
  const { t, locale } = useI18n();
  const hosts = useHosts();
  const bare = hosts.isSuccess ? listOf(hosts.data).filter(isBareHost).length : null;
  return (
    <Kpi
      label={t("hosts.kpiBare")}
      value={kpiValue(bare, intlLocale(locale))}
      tone={bare ? "mid" : "default"}
      sub={
        bare !== null ? (
          <Link
            to={bare ? "/hosts?zonder=1" : "/hosts"}
            className="text-muted hover:text-white"
            data-testid="kpi-bare-hosts"
          >
            {t("hosts.kpiErrorsSub")} →
          </Link>
        ) : undefined
      }
    />
  );
}

/** KPI "Diensten zonder thema" (R17-2): apps met een pagina maar nog geen thema. */
function ServicesWithoutThemeKpi() {
  const { t, locale } = useI18n();
  const services = useServices();
  const list = listOf(services.data);
  if (services.isSuccess && list.length === 0) return null;
  const count = services.isSuccess
    ? list.filter((service) => service.themes.length === 0).length
    : null;
  return (
    <Kpi
      label={t("dashboard.kpiServicesNoTheme")}
      value={kpiValue(count, intlLocale(locale))}
      tone={count ? "mid" : "default"}
      sub={
        count !== null ? (
          <Link
            to={count ? "/services?filter=notheme" : "/services"}
            className="text-muted hover:text-white"
            data-testid="kpi-services-no-theme"
          >
            {t("dashboard.toServices")} →
          </Link>
        ) : undefined
      }
    />
  );
}

/**
 * KPI "Van ClusterForge": diensten waarvan ClusterForge de pagina aanlevert, met hoeveel er
 * veranderden na de publicatie van hun thema. Zonder ClusterForge geen tegel.
 */
function ClusterforgeKpi() {
  const { t, locale } = useI18n();
  const services = listOf(useServices().data).filter(fromClusterforge);
  const themes = useThemes({ limit: 200 }, { enabled: services.length > 0 });
  if (services.length === 0) return null;
  const published = lastPublishByService(themes.data?.items ?? [], services);
  const changed = themes.isSuccess
    ? services.filter((service) => changedAfterPublish(service, published)).length
    : null;
  return (
    <Kpi
      label={t("dashboard.kpiClusterforge")}
      value={kpiValue(services.length, intlLocale(locale))}
      tone={changed ? "mid" : "default"}
      sub={
        changed ? (
          <Link to="/services?filter=changed" className="text-muted hover:text-white">
            {t("dashboard.kpiClusterforgeChanged", { n: changed })} →
          </Link>
        ) : (
          <Link to="/services?filter=clusterforge" className="text-muted hover:text-white">
            {t("dashboard.kpiClusterforgeSub")} →
          </Link>
        )
      }
    />
  );
}

function RecentRow({ theme }: { theme: Theme }) {
  const { t, locale } = useI18n();
  const updated = theme.draft_updated_at ?? theme.updated_at;
  const author = theme.draft_updated_by?.display_name ?? theme.created_by?.display_name;
  return (
    <ItemRow
      data-recent={theme.slug}
      severity={themeSeverity(theme)}
      title={theme.name}
      tags={<ThemeStatusTags theme={theme} />}
      meta={
        <>
          <Code>/{theme.slug}.css</Code>
          {" · "}
          <time dateTime={updated} title={formatDateTime(updated, locale)}>
            {t("themes.updatedAgo", { time: formatRelativeTime(updated, locale) })}
          </time>
          {author && ` · ${t("dashboard.byUser", { name: author })}`}
        </>
      }
      actions={
        <ButtonLink
          variant="mini"
          to={editorPath(theme.id)}
          aria-label={t("themes.openNamed", { name: theme.name })}
        >
          ✎ {t("themes.actionOpen")}
        </ButtonLink>
      }
    />
  );
}

/** R12-7: de thema's die je in deze browser het laatst in de editor opende. */
function LastOpened() {
  const { t } = useI18n();
  const recent = useEditorStore((state) => state.recent);
  const clearRecent = useEditorStore((state) => state.clearRecent);
  if (recent.length === 0) return null;
  return (
    <nav
      aria-label={t("dashboard.lastOpened")}
      className="mb-4 flex flex-wrap items-center gap-1.5"
    >
      <span className="text-[12px] text-dim">{t("dashboard.lastOpened")}:</span>
      {recent.map((tab) => (
        <ButtonLink key={tab.id} variant="mini" to={editorPath(tab.id)} title={`/${tab.slug}.css`}>
          ✎ {tab.name}
        </ButtonLink>
      ))}
      <Button
        variant="mini"
        onClick={clearRecent}
        aria-label={t("dashboard.lastOpenedClear")}
        title={t("dashboard.lastOpenedClear")}
      >
        ✕
      </Button>
    </nav>
  );
}

/**
 * Dashboard (docs/04 § 3.1, F-PL-02 basis): KPI's uit `GET /dashboard`, een opvallend blok als
 * er handgemaakte CSS-bestanden te importeren zijn, recent gewijzigde thema's en de
 * systeemstatus.
 */
export function DashboardPage() {
  const i18n = useI18n();
  const { t, tc, locale } = i18n;
  const dashboard = useDashboard();
  const data = dashboard.data;
  const intl = intlLocale(locale);

  const total = countOf(data?.themes_total);
  const published = countOf(data?.themes_published);
  const dirty = countOf(data?.themes_draft_dirty);
  const deleted = countOf(data?.themes_deleted);
  const stale = countOf(data?.themes_draft_stale) ?? 0;
  const palettes = countOf(data?.palettes_total);
  const recent = listOf(data?.recent);
  const localDir = typeof data?.local_files?.dir === "string" ? data.local_files.dir : "";
  const localTotal = countOf(data?.local_files?.total);
  const importable = countOf(data?.local_files?.importable) ?? 0;

  return (
    <section>
      <PageHeader
        title={t("dashboard.title")}
        hint={t("dashboard.hint")}
        actions={
          <>
            <ButtonLink variant="primary" to="/themes?new=1">
              + {t("dashboard.newTheme")}
            </ButtonLink>
            <ButtonLink to="/themes">
              <span aria-hidden>🎨</span>
              {t("dashboard.allThemes")}
            </ButtonLink>
          </>
        }
      />

      <LastOpened />
      <FavoritesBar />
      <DiskWarning />
      <BackupWarning />

      {importable > 0 && (
        <Callout
          tone="mid"
          data-local-files-callout=""
          title={`📂 ${tc("dashboard.localFilesTitle", importable)}`}
          actions={
            <ButtonLink variant="primary" size="sm" to="/import">
              <span aria-hidden>📥</span>
              {t("dashboard.localFilesAction")}
            </ButtonLink>
          }
        >
          {t("dashboard.localFilesText", { dir: localDir })}
        </Callout>
      )}

      {stale > 0 && (
        <Callout
          tone="mid"
          data-stale-drafts-callout=""
          title={`⏳ ${tc("dashboard.staleDraftsTitle", stale)}`}
          actions={
            <ButtonLink variant="primary" size="sm" to="/themes?status=stale">
              {t("dashboard.staleDraftsAction")}
            </ButtonLink>
          }
        >
          {t("dashboard.staleDraftsText")}
        </Callout>
      )}

      <AgentQuietCallout link />
      <VersionChangeCallout />
      <UntestedCallout />
      <RepoUpdatesCallout />

      {dashboard.isError && (
        <Callout
          tone="err"
          title={t("dashboard.loadError")}
          actions={
            <Button variant="alt" size="sm" onClick={() => void dashboard.refetch()}>
              ⟳ {t("themes.retry")}
            </Button>
          }
        >
          {errorText(dashboard.error, i18n)}
        </Callout>
      )}

      <KpiGrid className="mb-5" aria-busy={dashboard.isPending || undefined}>
        <Kpi
          label={t("dashboard.kpiThemes")}
          value={kpiValue(total, intl)}
          sub={
            total || deleted ? (
              <>
                {total ? (
                  <Link to="/themes" className="text-muted hover:text-white">
                    {t("dashboard.view")} →
                  </Link>
                ) : null}
                {total && deleted ? " · " : null}
                {deleted ? (
                  <Link to="/themes?status=deleted" className="text-muted hover:text-white">
                    {tc("dashboard.kpiDeleted", deleted)}
                  </Link>
                ) : null}
              </>
            ) : undefined
          }
        />
        <Kpi
          label={t("dashboard.kpiPublished")}
          value={kpiValue(published, intl)}
          tone={published ? "ok" : "default"}
          sub={
            published ? (
              <Link to="/themes?status=live" className="text-muted hover:text-white">
                {t("dashboard.view")} →
              </Link>
            ) : undefined
          }
        />
        <Kpi
          label={t("dashboard.kpiDraftDirty")}
          value={kpiValue(dirty, intl)}
          tone={dirty ? "mid" : "default"}
          sub={
            dirty ? (
              <Link to="/themes?status=dirty" className="text-muted hover:text-white">
                {t("dashboard.kpiDraftDirtySub")} →
              </Link>
            ) : undefined
          }
        />
        <Kpi
          label={t("dashboard.kpiPalettes")}
          value={kpiValue(palettes, intl)}
          sub={
            palettes ? (
              <Link to="/palettes" className="text-muted hover:text-white">
                {t("dashboard.view")} →
              </Link>
            ) : undefined
          }
        />
        <HostErrorsKpi />
        <BareHostsKpi />
        <ServicesWithoutThemeKpi />
        <ClusterforgeKpi />
      </KpiGrid>

      <Category
        title={t("dashboard.recent")}
        count={dashboard.isPending ? undefined : recent.length}
        storageKey="dashboard.recent"
      >
        {dashboard.isPending ? (
          <Loading />
        ) : recent.length ? (
          recent.map((theme) => <RecentRow key={theme.id} theme={theme} />)
        ) : (
          <Empty>{t("dashboard.recentEmpty")}</Empty>
        )}
        {/* Niet in de kop: een link in <summary> is voor schermlezers onbruikbaar (R3-8). */}
        <p className="m-0 mt-1.5 text-right text-[11.5px]">
          <Link to="/themes" className="text-dim hover:text-white">
            {t("dashboard.allThemes")} →
          </Link>
        </p>
      </Category>

      <Category title={t("dashboard.systemStatus")} storageKey="dashboard.system">
        <HealthRow path="/healthz" label="dashboard.liveness" hint="dashboard.livenessHint" />
        <HealthRow path="/readyz" label="dashboard.readiness" hint="dashboard.readinessHint" />
        {localTotal !== null && (
          <ItemRow
            data-local-files=""
            severity={importable > 0 ? "mid" : "ok"}
            title={t("dashboard.localFiles")}
            tags={
              <>
                <Tag>{tc("dashboard.localFilesTotal", localTotal)}</Tag>
                {importable > 0 && (
                  <Tag tone="mid">{tc("dashboard.localFilesImportable", importable)}</Tag>
                )}
              </>
            }
            actions={
              localTotal > 0 ? (
                <ButtonLink variant="mini" to="/import">
                  {t("dashboard.localFilesOpen")}
                </ButtonLink>
              ) : undefined
            }
          >
            {t("dashboard.localFilesHint")} <Code>{localDir}</Code>
          </ItemRow>
        )}
      </Category>
    </section>
  );
}
