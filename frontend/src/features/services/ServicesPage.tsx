import { useId, useState } from "react";
import { useSearchParams } from "react-router";
import { usePluginOn } from "@/api/queries/plugins";
import { useAgentCleanup, useDeleteService, useServices } from "@/api/queries/services";
import { downloadCsv } from "@/lib/csv";
import { useUrlText } from "@/lib/use-url-text";
import { useThemes } from "@/api/queries/themes";
import { useHosts } from "@/api/queries/hosts";
import type { ServiceSummary } from "@/api/types";
import {
  Button,
  Callout,
  Category,
  ConfirmDialog,
  Empty,
  Input,
  Loading,
  PageHeader,
  Select,
  toast,
} from "@/components/ui";
import { errorText } from "@/features/themes/lib/errors";
import { listOf } from "@/features/themes/lib/list";
import { type MessageKey, useI18n } from "@/lib/i18n";
import { AgentQuietCallout } from "./components/AgentQuietCallout";
import { BrowserClone } from "./components/BrowserClone";
import { VersionChangeCallout } from "./components/VersionChangeCallout";
import { CaptureHelp } from "./components/CaptureHelp";
import { CaptureUpload } from "./components/CaptureUpload";
import { PageUpload } from "./components/PageUpload";
import { UrlImport } from "./components/UrlImport";
import { ChangesDialog, type ChangesTarget } from "./components/ChangesDialog";
import { ScreenshotDialog, type ScreenshotTarget } from "./components/ScreenshotDialog";
import { ServiceCard } from "./components/ServiceCard";
import {
  AGENT_CLEANUP_DAYS,
  cleanupCandidates,
  filterCounts,
  filterServices,
  lastPublishByService,
  parseServiceSort,
  parseSnapshotFilter,
  SERVICE_SORTS,
  type ServiceSort,
  servicesToCsv,
  sortServices,
  SERVICE_ERROR_KEYS,
  SNAPSHOT_FILTERS,
  type SnapshotFilter,
} from "./lib/services";

const FILTER_LABELS: Record<SnapshotFilter, MessageKey> = {
  all: "services.filterAll",
  with: "services.filterWith",
  without: "services.filterWithout",
  clusterforge: "services.filterClusterforge",
  changed: "services.filterChanged",
  notheme: "services.filterNoTheme",
};

const SORT_LABELS: Record<ServiceSort, MessageKey> = {
  address: "services.sortAddress",
  name: "services.sortName",
  changed: "services.sortChanged",
  stale: "services.sortStale",
};

/**
 * Services (`/services`): de apps met hun vastgelegde pagina's. Bovenaan de wegen om een pagina
 * binnen te halen (kloon met je browser, URL, opgeslagen pagina, de zips van `vastleggen.py`);
 * daaronder per service de status van de laatste snapshot, frameworks, wanneer vastgelegd en
 * de screenshots (origineel, met thema, mobiel). Zoeken op naam en hostnaam, filteren op met of
 * zonder snapshot, en verwijderen.
 */
export function ServicesPage() {
  const i18n = useI18n();
  const { t, tc } = i18n;
  const services = useServices();
  // R17-7: welke diensten ook als host bestaan (link naar Hosts).
  const hostNames = new Set((useHosts().data ?? []).map((host) => host.hostname.toLowerCase()));
  const remove = useDeleteService();
  // De kloon bewaart via "Webpagina uploaden", dat bij de plugin Importer hoort.
  const importerOn = usePluginOn("importer");
  const listTitleId = useId();

  // Zoekterm en filter staan in de URL (`?q=…&filter=clusterforge`): zo linkt ClusterForge
  // rechtstreeks naar de dienst.
  const [params, setParams] = useSearchParams();
  const query = params.get("q") ?? "";
  const filter = parseSnapshotFilter(params.get("filter"));
  const setParam = (name: string, value: string, empty: string) =>
    setParams(
      (previous) => {
        const next = new URLSearchParams(previous);
        if (value === empty) next.delete(name);
        else next.set(name, value);
        return next;
      },
      { replace: true },
    );
  const [queryText, setQuery] = useUrlText(query, (value) => setParam("q", value, ""));
  const setFilter = (value: SnapshotFilter) => setParam("filter", value, "all");
  const sort = parseServiceSort(params.get("sort"));
  const setSort = (value: ServiceSort) => setParam("sort", value, "address");
  const [zoom, setZoom] = useState<ScreenshotTarget | null>(null);
  const [changes, setChanges] = useState<ChangesTarget | null>(null);
  const [pendingDelete, setPendingDelete] = useState<ServiceSummary | null>(null);
  const cleanup = useAgentCleanup();
  const [askCleanup, setAskCleanup] = useState(false);

  const list = listOf(services.data);
  // Alleen voor de filter "veranderd na publicatie": de thema's met hun dienst.
  const themes = useThemes({ limit: 200 }, { enabled: filter === "changed" });
  const published = lastPublishByService(themes.data?.items ?? [], list);
  const visible = sortServices(filterServices(list, query, filter, published), sort);
  const counts = filterCounts(list, published, themes.isSuccess);
  const filtered = query.trim() !== "" || filter !== "all";
  const oldAgents = filter === "clusterforge" ? cleanupCandidates(list) : [];

  const confirmCleanup = () => {
    cleanup.mutate(AGENT_CLEANUP_DAYS, {
      onSuccess: (result) => {
        setAskCleanup(false);
        toast.ok(
          t("services.cleanedUp", { snapshots: result.snapshots, services: result.services }),
        );
      },
      onError: (error) => {
        setAskCleanup(false);
        toast.err(errorText(error, i18n, SERVICE_ERROR_KEYS));
      },
    });
  };

  const confirmDelete = () => {
    const service = pendingDelete;
    if (!service) return;
    remove.mutate(service.id, {
      onSuccess: () => {
        setPendingDelete(null);
        toast.ok(t("services.deleted", { name: service.name }));
      },
      onError: (error) => {
        setPendingDelete(null);
        toast.err(errorText(error, i18n, SERVICE_ERROR_KEYS));
      },
    });
  };

  return (
    <div>
      <PageHeader title={t("services.title")} hint={t("services.hint")} />
      <Callout className="max-w-[90ch]">{t("services.intro")}</Callout>
      <AgentQuietCallout />
      <VersionChangeCallout />

      {importerOn && (
        <Category title={t("services.cloneTitle")} storageKey="services.clone" className="mb-4">
          <div className="px-1 pt-1 pb-1">
            <BrowserClone />
          </div>
        </Category>
      )}

      <Category title={t("services.urlTitle")} storageKey="services.url" className="mb-4">
        <div className="px-1 pt-1 pb-1">
          <UrlImport />
        </div>
      </Category>

      <Category title={t("services.pageTitle")} storageKey="services.page" className="mb-4">
        <div className="px-1 pt-1 pb-1">
          <PageUpload />
        </div>
      </Category>

      <CaptureUpload showHelp={list.length > 0} />

      <section aria-labelledby={listTitleId} aria-busy={services.isFetching || undefined}>
        <div className="mb-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-2.5">
          <h2 id={listTitleId} className="m-0 text-[13px] font-bold text-heading">
            {t("services.listTitle")}
          </h2>
          {services.isSuccess && (
            <p role="status" className="m-0 text-[12px] text-muted">
              {filtered
                ? t("services.filtered", { shown: visible.length, total: list.length })
                : tc("services.summary", list.length)}
            </p>
          )}
        </div>
        <div role="search" className="mb-2.5 flex flex-wrap items-center gap-2">
          <Input
            type="search"
            data-slash-search
            aria-keyshortcuts="/"
            value={queryText}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t("services.searchPlaceholder")}
            aria-label={t("services.search")}
            className="max-w-[420px] flex-1"
          />
          <div role="group" aria-label={t("services.filterLabel")} className="flex flex-wrap gap-1">
            {SNAPSHOT_FILTERS.map((value) => (
              <Button
                key={value}
                variant="mini"
                aria-pressed={filter === value}
                onClick={() => setFilter(value)}
              >
                {t(FILTER_LABELS[value])}
                {counts[value] != null && services.isSuccess && (
                  <span
                    aria-hidden="true"
                    className="ml-1 text-muted"
                    data-testid={`filter-count-${value}`}
                  >
                    {counts[value]}
                  </span>
                )}
              </Button>
            ))}
          </div>
          <Select
            aria-label={t("services.sortLabel")}
            value={sort}
            onChange={(event) => setSort(parseServiceSort(event.target.value))}
            className="w-auto py-1 pr-7 pl-2 text-[12px]"
            data-testid="services-sort"
          >
            {SERVICE_SORTS.map((value) => (
              <option key={value} value={value}>
                {t(SORT_LABELS[value])}
              </option>
            ))}
          </Select>
          <Button
            variant="mini"
            onClick={() => void services.refetch()}
            disabled={services.isFetching}
            aria-busy={services.isFetching || undefined}
          >
            ⟳ {t("services.refresh")}
          </Button>
          {visible.length > 0 && (
            <Button
              variant="mini"
              title={t("services.csvHint")}
              onClick={() => downloadCsv("cssthema-services", servicesToCsv(visible))}
            >
              ⬇ {t("services.csv", { count: visible.length })}
            </Button>
          )}
          {oldAgents.length > 0 && (
            <Button
              variant="mini"
              data-testid="agent-cleanup"
              title={t("services.cleanupHint", { days: AGENT_CLEANUP_DAYS })}
              onClick={() => setAskCleanup(true)}
            >
              {t("services.cleanup", { n: oldAgents.length })}
            </Button>
          )}
        </div>

        {services.isPending ? (
          <Loading label={t("services.loading")} />
        ) : services.isError && !services.data ? (
          <Callout
            tone="err"
            title={t("services.loadError")}
            actions={
              <Button variant="alt" size="sm" onClick={() => void services.refetch()}>
                ⟳ {t("services.refresh")}
              </Button>
            }
          >
            {errorText(services.error, i18n, SERVICE_ERROR_KEYS)}
          </Callout>
        ) : list.length === 0 ? (
          <Callout title={t("services.emptyTitle")} data-services-empty="">
            <p className="m-0 mb-3 max-w-[80ch] whitespace-normal text-fg">
              {t("services.emptyText")}
            </p>
            <CaptureHelp />
          </Callout>
        ) : visible.length === 0 ? (
          <Empty>
            {query.trim()
              ? t("services.noMatch", { q: query.trim() })
              : t("services.noMatchFilter")}
          </Empty>
        ) : (
          <ul
            aria-label={t("services.listTitle")}
            className="m-0 flex list-none flex-col gap-2 p-0"
          >
            {visible.map((service) => (
              <li key={service.id}>
                <ServiceCard
                  service={service}
                  onZoom={setZoom}
                  onDelete={setPendingDelete}
                  onChanges={setChanges}
                  onHosts={hostNames.has(service.hostname.toLowerCase())}
                />
              </li>
            ))}
          </ul>
        )}
      </section>

      <ScreenshotDialog target={zoom} onClose={() => setZoom(null)} />
      {changes && <ChangesDialog target={changes} onClose={() => setChanges(null)} />}

      <ConfirmDialog
        open={askCleanup}
        tone="danger"
        busy={cleanup.isPending}
        command={`cssthema services cleanup --days ${AGENT_CLEANUP_DAYS}`}
        title={t("services.cleanupTitle")}
        confirmLabel={`⚡ ${t("services.cleanupConfirm")}`}
        onConfirm={confirmCleanup}
        onCancel={() => setAskCleanup(false)}
      >
        {t("services.cleanupText", {
          days: AGENT_CLEANUP_DAYS,
          names: oldAgents.map((service) => service.hostname).join(", "),
        })}
      </ConfirmDialog>

      <ConfirmDialog
        open={pendingDelete !== null}
        tone="danger"
        busy={remove.isPending}
        command={`cssthema services rm ${pendingDelete?.slug ?? ""}`}
        title={t("services.deleteTitle", { name: pendingDelete?.name ?? "" })}
        confirmLabel={`⚡ ${t("services.deleteConfirm")}`}
        onConfirm={confirmDelete}
        onCancel={() => setPendingDelete(null)}
      >
        {pendingDelete &&
          tc("services.deleteText", pendingDelete.snapshots.length, {
            host: pendingDelete.hostname,
          })}
      </ConfirmDialog>
    </div>
  );
}
