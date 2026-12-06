import { copyText } from "@/features/themes/lib/clipboard";
import { useId, useState } from "react";
import { usePluginOn } from "@/api/queries/plugins";
import { Link, useSearchParams } from "react-router";
import {
  DEFAULT_HOST,
  downloadHostsExport,
  useDeleteHost,
  useHostHealth,
  useHosts,
  useUpdateHost,
} from "@/api/queries/hosts";
import { useUrlText } from "@/lib/use-url-text";
import { useServices } from "@/api/queries/services";
import { useThemes } from "@/api/queries/themes";
import type { HostBinding, HostHealth } from "@/api/types";
import {
  Button,
  Callout,
  ConfirmDialog,
  Empty,
  Input,
  Select,
  Loading,
  PageHeader,
  Table,
  type TableColumn,
  Tag,
  toast,
} from "@/components/ui";
import { errorText } from "@/features/themes/lib/errors";
import { listOf } from "@/features/themes/lib/list";
import { downloadCsv } from "@/lib/csv";
import { fromClusterforge } from "@/features/services/lib/services";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { BulkHostsDialog } from "./components/BulkHostsDialog";
import { HuisstijlDialog } from "./components/HuisstijlDialog";
import { NpmHostsDialog } from "./components/NpmHostsDialog";
import { HostCheckBar } from "./components/HostCheckBar";
import { HostDialog, type HostDialogTarget } from "./components/HostDialog";
import { HostStatus } from "./components/HostStatus";
import { ImportHostsDialog } from "./components/ImportHostsDialog";
import { NpmConfigDialog } from "./components/NpmConfigDialog";
import { NpmSnippet } from "./components/NpmSnippet";
import { UnboundHosts } from "./components/UnboundHosts";
import {
  COLOR_VARIANTS,
  type ColorVariant,
  colorVariantOf,
  filterHosts,
  hasProblem,
  HOST_ERROR_KEYS,
  hostnamesText,
  hostsToCsv,
  isDefaultHost,
  type LightMode,
  lightModeOf,
  nextLightMode,
  toInput,
  withColorVariant,
  withLightMode,
  isBareHost,
} from "./lib/hosts";

/**
 * Hosts (`/hosts`): elke proxy host in NPM krijgt dezelfde `sub_filter`-regel met `$host`; hier
 * stel je per host in welke thema's en scripts hij krijgt. Hosts zonder eigen rij volgen `*`.
 * Per koppeling een status (laatste controle, laatst geladen); hosts die de regel laadden zonder
 * eigen rij staan apart onderaan. Met de selectiekolom pas je veel koppelingen tegelijk aan
 * (bulkactie).
 */
export function HostsPage() {
  const i18n = useI18n();
  const { t, tc } = i18n;
  const hosts = useHosts();
  const health = useHostHealth();
  const services = useServices();
  // R17-10: een naam in de stapel die een thema is, linkt naar zijn editor.
  const themes = useThemes({ limit: 200 });
  const editorLinks = new Map(
    (themes.data?.items ?? []).map((theme) => [
      theme.slug,
      `/editor/${encodeURIComponent(theme.id)}`,
    ]),
  );
  const { mutate: updateHost } = useUpdateHost();
  const remove = useDeleteHost();
  const listTitleId = useId();

  // Zoekterm en "alleen problemen" staan in de URL (R4-5): ?q=…&problemen=1, deelbaar en
  // bruikbaar als link vanaf het dashboard. Typen vervangt de geschiedenis, geen nieuwe stap.
  const [params, setParams] = useSearchParams();
  const query = params.get("q") ?? "";
  const onlyProblems = params.get("problemen") === "1";
  // R12-4: alleen hosts zonder stijlen (?zonder=1): die krijgen niets van cssthema.
  const onlyBare = params.get("zonder") === "1";
  // R16-3: alleen uitgeschakelde hosts (?uit=1).
  const onlyOff = params.get("uit") === "1";
  const setParam = (key: string, value: string | null) =>
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        if (value) next.set(key, value);
        else next.delete(key);
        return next;
      },
      { replace: true },
    );
  const [queryText, setQuery] = useUrlText(query, (value) => setParam("q", value || null));
  const setOnlyProblems = (on: boolean) => setParam("problemen", on ? "1" : null);
  const setOnlyBare = (on: boolean) => setParam("zonder", on ? "1" : null);
  const setOnlyOff = (on: boolean) => setParam("uit", on ? "1" : null);
  const [dialog, setDialog] = useState<HostDialogTarget | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<HostBinding | null>(null);
  const [toggling, setToggling] = useState<ReadonlySet<string>>(() => new Set());
  const [selected, setSelected] = useState<ReadonlySet<string>>(() => new Set());
  const [bulkOpen, setBulkOpen] = useState(false);
  const [npmConfigHost, setNpmConfigHost] = useState<string | null>(null);
  const npmOn = usePluginOn("npm");
  const huisstijlOn = usePluginOn("huisstijl");
  const checkOn = usePluginOn("hostcontrole");
  const [huisstijlOpen, setHuisstijlOpen] = useState(false);
  const [huisstijlExtra, setHuisstijlExtra] = useState<string[] | undefined>(undefined);
  const [npmOpen, setNpmOpen] = useState(false);
  const [exporting, setExporting] = useState(false);

  const defaultLabel = t("hosts.defaultLabel");
  const nameOf = (host: HostBinding) =>
    isDefaultHost(host.hostname) ? defaultLabel : host.hostname;
  const list = listOf(hosts.data);
  // Hosts waarvan ClusterForge de pagina aanlevert (zelfde hostnaam als de dienst).
  const clusterforgeHosts = new Set(
    (services.data ?? []).filter(fromClusterforge).map((service) => service.hostname.toLowerCase()),
  );
  const healthByHost = new Map<string, HostHealth>(
    (health.data?.hosts ?? []).map((item) => [item.hostname, item]),
  );
  const problems = list.filter((host) => hasProblem(healthByHost.get(host.hostname))).length;
  const bare = list.filter(isBareHost).length;
  const off = list.filter((host) => !host.enabled).length;
  const visible = filterHosts(list, query, defaultLabel).filter(
    (host) =>
      (!onlyProblems || hasProblem(healthByHost.get(host.hostname))) &&
      (!onlyBare || isBareHost(host)) &&
      (!onlyOff || !host.enabled),
  );
  const copyableNames = visible.filter((host) => !isDefaultHost(host.hostname));
  const hasDefault = list.some((host) => isDefaultHost(host.hostname));
  const defaultHost = list.find((host) => isDefaultHost(host.hostname));
  // Alleen namen die nog bestaan (na verwijderen of een import blijft er niets hangen).
  const chosen = list.filter((host) => selected.has(host.hostname)).map((host) => host.hostname);
  const allVisibleChosen =
    visible.length > 0 && visible.every((host) => selected.has(host.hostname));
  const someVisibleChosen = visible.some((host) => selected.has(host.hostname));

  const toggleSelected = (hostname: string, on: boolean) =>
    setSelected((previous) => {
      const next = new Set(previous);
      if (on) next.add(hostname);
      else next.delete(hostname);
      return next;
    });

  const toggleAllVisible = (on: boolean) =>
    setSelected((previous) => {
      const next = new Set(previous);
      for (const host of visible) {
        if (on) next.add(host.hostname);
        else next.delete(host.hostname);
      }
      return next;
    });

  const setBusy = (id: string, on: boolean) =>
    setToggling((previous) => {
      const next = new Set(previous);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });

  const lightLabel = (mode: LightMode) =>
    t(mode === "uit" ? "hosts.lightUit" : mode === "auto" ? "hosts.lightAuto" : "hosts.lightLicht");

  // R2-9: licht/donker in één klik, zonder het huisstijlvenster.
  const cycleLight = (host: HostBinding) => {
    const next = nextLightMode(lightModeOf(host.styles));
    const styles = withLightMode(host.styles ?? [], next);
    setBusy(host.id, true);
    updateHost(
      { id: host.id, body: { ...toInput(host), styles } },
      {
        onSuccess: (saved) =>
          toast.ok(t("hosts.lightSaved", { host: nameOf(saved), mode: lightLabel(next) })),
        onError: (error) => toast.err(errorText(error, i18n, HOST_ERROR_KEYS)),
        onSettled: () => setBusy(host.id, false),
      },
    );
  };

  // R3-4: kleurvariant per host, zonder het bewerkvenster.
  const setColor = (host: HostBinding, variant: ColorVariant | null) => {
    setBusy(host.id, true);
    updateHost(
      {
        id: host.id,
        body: { ...toInput(host), styles: withColorVariant(host.styles ?? [], variant) },
      },
      {
        onSuccess: (saved) =>
          toast.ok(
            t("hosts.colorSaved", {
              host: nameOf(saved),
              variant: variant ? t(`hosts.color_${variant}`) : t("hosts.colorNone"),
            }),
          ),
        onError: (error) => toast.err(errorText(error, i18n, HOST_ERROR_KEYS)),
        onSettled: () => setBusy(host.id, false),
      },
    );
  };

  const toggle = (host: HostBinding) => {
    setBusy(host.id, true);
    updateHost(
      { id: host.id, body: { ...toInput(host), enabled: !host.enabled } },
      {
        onSuccess: (saved) =>
          toast.ok(
            t(saved.enabled ? "hosts.toggledOn" : "hosts.toggledOff", { host: nameOf(saved) }),
          ),
        onError: (error) => toast.err(errorText(error, i18n, HOST_ERROR_KEYS)),
        onSettled: () => setBusy(host.id, false),
      },
    );
  };

  const confirmDelete = () => {
    const host = pendingDelete;
    if (!host) return;
    remove.mutate(host.id, {
      onSuccess: () => {
        setPendingDelete(null);
        toast.ok(t("hosts.deleted", { host: nameOf(host) }));
      },
      onError: (error) => {
        setPendingDelete(null);
        toast.err(errorText(error, i18n, HOST_ERROR_KEYS));
      },
    });
  };

  const openDefault = () =>
    setDialog({ mode: "new", initial: { hostname: DEFAULT_HOST, styles: [], scripts: [] } });

  /** Koppeling voor een host die nu `*` volgt: begint met wat hij nu al krijgt. */
  const openBind = (hostname: string) =>
    setDialog({
      mode: "new",
      initial: {
        hostname,
        styles: [...(defaultHost?.styles ?? [])],
        scripts: [...(defaultHost?.scripts ?? [])],
      },
    });

  const columns: TableColumn<HostBinding>[] = [
    {
      key: "select",
      header: (
        <input
          type="checkbox"
          aria-label={t("hosts.selectAll")}
          checked={allVisibleChosen}
          ref={(element) => {
            if (element) element.indeterminate = someVisibleChosen && !allVisibleChosen;
          }}
          onChange={(event) => toggleAllVisible(event.target.checked)}
          className={CHECKBOX}
        />
      ),
      className: "w-[1%]",
      cell: (host) => (
        <input
          type="checkbox"
          aria-label={t("hosts.selectHost", { host: nameOf(host) })}
          checked={selected.has(host.hostname)}
          onChange={(event) => toggleSelected(host.hostname, event.target.checked)}
          className={CHECKBOX}
        />
      ),
    },
    {
      key: "host",
      header: t("hosts.colHost"),
      sortValue: (host) => host.hostname,
      cell: (host) => (
        <span className={cn("block min-w-[12ch]", !host.enabled && "opacity-60")}>
          <b className="break-words text-heading">{nameOf(host)}</b>
          {!isDefaultHost(host.hostname) && (
            <button
              type="button"
              data-testid="host-copy"
              aria-label={t("hosts.copyHostNamed", { host: host.hostname })}
              title={t("hosts.copyHost")}
              className="ml-1 cursor-pointer rounded border-0 bg-transparent px-1 text-[12px] text-dim hover:text-heading focus-visible:outline-2 focus-visible:outline-white"
              onClick={() =>
                void copyText(host.hostname).then((ok) =>
                  ok
                    ? toast.ok(t("hosts.hostCopied", { host: host.hostname }))
                    : toast.err(t("hosts.copyFailed")),
                )
              }
            >
              ⧉
            </button>
          )}
          {clusterforgeHosts.has(host.hostname.toLowerCase()) && (
            <Link
              to={`/services?q=${encodeURIComponent(host.hostname)}&filter=clusterforge`}
              title={t("hosts.fromClusterforgeHint")}
              data-testid="host-clusterforge"
              className="ml-1.5 no-underline"
            >
              <Tag tone="ok">{t("hosts.fromClusterforge")}</Tag>
            </Link>
          )}
          {host.note && <span className="mt-0.5 block text-[11.5px] text-dim">{host.note}</span>}
        </span>
      ),
    },
    {
      key: "status",
      header: t("hosts.colStatus"),
      // R6-7: oplopend = problemen eerst (fout, waarschuwing, onbekend, ok, uit).
      sortValue: (host) => {
        if (!host.enabled) return 5;
        const health = healthByHost.get(host.hostname);
        return { error: 0, warn: 1, unknown: 2, ok: 3 }[health?.level ?? "unknown"] ?? 4;
      },
      cell: (host) => (
        <HostStatus
          health={healthByHost.get(host.hostname)}
          enabled={host.enabled}
          name={nameOf(host)}
        />
      ),
    },
    {
      key: "styles",
      header: t("hosts.colStyles"),
      // R13-4: sorteren op aantal stijlen (meeste of minste eerst).
      sortValue: (host) => (host.styles ?? []).length,
      cell: (host) => (
        <NameTags
          names={host.styles ?? []}
          empty={t("hosts.noStyles")}
          ordered
          links={editorLinks}
          linkTitle={(name) => t("hosts.openThemeEditor", { name })}
        />
      ),
    },
    {
      key: "scripts",
      header: t("hosts.colScripts"),
      sortValue: (host) => (host.scripts ?? []).length,
      cell: (host) => <NameTags names={host.scripts ?? []} empty={t("hosts.noScripts")} />,
    },
    {
      key: "light",
      header: t("hosts.colLight"),
      className: "w-[1%] whitespace-nowrap",
      cell: (host) => {
        const mode = lightModeOf(host.styles);
        return (
          <Button
            variant="mini"
            aria-label={t("hosts.lightNamed", {
              host: nameOf(host),
              mode: lightLabel(mode),
              next: lightLabel(nextLightMode(mode)),
            })}
            title={t("hosts.lightTitle")}
            disabled={toggling.has(host.id)}
            aria-busy={toggling.has(host.id) || undefined}
            onClick={() => cycleLight(host)}
          >
            {lightLabel(mode)}
          </Button>
        );
      },
    },
    {
      key: "color",
      header: t("hosts.colColor"),
      className: "w-[1%] whitespace-nowrap",
      cell: (host) => (
        <Select
          aria-label={t("hosts.colorNamed", { host: nameOf(host) })}
          value={colorVariantOf(host.styles) ?? ""}
          disabled={toggling.has(host.id)}
          onChange={(event) => setColor(host, (event.target.value || null) as ColorVariant | null)}
          className="w-auto py-[3px] text-[12px]"
        >
          <option value="">{t("hosts.colorNone")}</option>
          {COLOR_VARIANTS.map((variant) => (
            <option key={variant} value={variant}>
              {t(`hosts.color_${variant}`)}
            </option>
          ))}
        </Select>
      ),
    },
    {
      key: "enabled",
      header: t("hosts.colEnabled"),
      sortValue: (host) => (host.enabled ? 0 : 1),
      className: "w-[70px]",
      cell: (host) => (
        <Button
          variant="mini"
          role="switch"
          aria-checked={host.enabled}
          aria-label={t("hosts.toggleNamed", { host: nameOf(host) })}
          disabled={toggling.has(host.id)}
          aria-busy={toggling.has(host.id) || undefined}
          onClick={() => toggle(host)}
          className={cn(host.enabled ? "text-ok" : "text-dim")}
        >
          {host.enabled ? `● ${t("hosts.on")}` : `○ ${t("hosts.off")}`}
        </Button>
      ),
    },
    {
      key: "actions",
      header: <span className="sr-only">{t("hosts.colActions")}</span>,
      // `relative`: het sr-only-label (position: absolute) blijft binnen de scrollende tabel, en
      // de pagina scrolt op een telefoon niet horizontaal (FE-7).
      className: "relative w-[1%] whitespace-nowrap",
      cell: (host) => (
        <span className="flex flex-wrap justify-end gap-1 lg:flex-nowrap">
          <a
            href={host.css_url}
            target="_blank"
            rel="noreferrer"
            className="rounded-[7px] border border-white/12 bg-white/7 px-2.5 py-[5px] text-[12.5px] text-fg no-underline hover:bg-white/16 hover:text-white"
            aria-label={t("hosts.openCssNamed", { host: nameOf(host) })}
            title={host.css_url}
          >
            CSS ↗
          </a>
          <a
            href={host.js_url}
            target="_blank"
            rel="noreferrer"
            className="rounded-[7px] border border-white/12 bg-white/7 px-2.5 py-[5px] text-[12.5px] text-fg no-underline hover:bg-white/16 hover:text-white"
            aria-label={t("hosts.openJsNamed", { host: nameOf(host) })}
            title={host.js_url}
          >
            JS ↗
          </a>
          {npmOn && !isDefaultHost(host.hostname) && (
            <Button
              variant="mini"
              aria-label={t("hosts.npmConfigNamed", { host: nameOf(host) })}
              onClick={() => setNpmConfigHost(host.hostname)}
            >
              ⧉ {t("hosts.npmConfig")}
            </Button>
          )}
          <Button
            variant="mini"
            aria-label={t("hosts.editNamed", { host: nameOf(host) })}
            onClick={() => setDialog({ mode: "edit", host })}
          >
            ✎ {t("hosts.edit")}
          </Button>
          <Button
            variant="mini"
            tone="danger"
            aria-label={t("hosts.deleteNamed", { host: nameOf(host) })}
            onClick={() => setPendingDelete(host)}
          >
            ✕
          </Button>
        </span>
      ),
    },
  ];

  const actions = (
    <>
      <Button onClick={() => setDialog({ mode: "new" })}>+ {t("hosts.new")}</Button>
      <Button variant="alt" onClick={() => setImportOpen(true)}>
        <span aria-hidden>📥</span>
        {t("hosts.import")}
      </Button>
      {npmOn && (
        <Button variant="alt" onClick={() => setNpmOpen(true)}>
          <span aria-hidden>🔌</span>
          {t("hosts.npm")}
        </Button>
      )}
      {huisstijlOn && (
        <Button
          variant="alt"
          onClick={() => {
            setHuisstijlExtra(undefined);
            setHuisstijlOpen(true);
          }}
        >
          <span aria-hidden>🎨</span>
          {t("hosts.huisstijl")}
        </Button>
      )}
      <Button
        variant="alt"
        disabled={exporting}
        aria-busy={exporting || undefined}
        onClick={async () => {
          setExporting(true);
          try {
            await downloadHostsExport();
          } catch (error) {
            toast.err(errorText(error, i18n, HOST_ERROR_KEYS));
          } finally {
            setExporting(false);
          }
        }}
      >
        <span aria-hidden>📤</span>
        {t("hosts.export")}
      </Button>
    </>
  );

  return (
    <div>
      <PageHeader title={t("hosts.title")} hint={t("hosts.hint")} actions={actions} />
      <Callout className="max-w-[90ch]">{t("hosts.intro")}</Callout>

      <NpmSnippet />

      {hosts.isSuccess && !hasDefault && (
        <Callout
          tone="mid"
          title={t("hosts.defaultMissingTitle")}
          actions={
            <Button size="sm" onClick={openDefault}>
              {t("hosts.setDefault")}
            </Button>
          }
        >
          {t("hosts.defaultMissingText")}
        </Callout>
      )}

      {checkOn && <HostCheckBar />}

      <section aria-labelledby={listTitleId} aria-busy={hosts.isFetching || undefined}>
        <div className="mb-2 flex flex-wrap items-center justify-between gap-x-4 gap-y-2.5">
          <h2 id={listTitleId} className="m-0 text-[13px] font-bold text-heading">
            {t("hosts.listTitle")}
          </h2>
          {hosts.isSuccess && (
            <p role="status" className="m-0 text-[12px] text-muted">
              {query.trim() || onlyProblems || onlyBare || onlyOff
                ? t("hosts.filtered", { shown: visible.length, total: list.length })
                : tc("hosts.summary", list.length)}
            </p>
          )}
        </div>
        <div role="search" className="mb-2 flex flex-wrap items-center gap-2">
          <Input
            type="search"
            data-slash-search
            aria-keyshortcuts="/"
            value={queryText}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t("hosts.searchPlaceholder")}
            aria-label={t("hosts.search")}
            className="max-w-[420px] min-w-[180px] flex-1"
          />
          <Button
            variant="mini"
            aria-pressed={onlyProblems}
            onClick={() => setOnlyProblems(!onlyProblems)}
            className={cn(onlyProblems && "border-white/40 bg-white/16")}
          >
            ⚠ {t("hosts.onlyProblems", { count: problems })}
          </Button>
          <Button
            variant="mini"
            aria-pressed={onlyBare}
            onClick={() => setOnlyBare(!onlyBare)}
            title={t("hosts.onlyBareHint")}
            className={cn(onlyBare && "border-white/40 bg-white/16")}
          >
            ∅ {t("hosts.onlyBare", { count: bare })}
          </Button>
          <Button
            variant="mini"
            aria-pressed={onlyOff}
            onClick={() => setOnlyOff(!onlyOff)}
            title={t("hosts.onlyOffHint")}
            className={cn(onlyOff && "border-white/40 bg-white/16")}
          >
            ⏻ {t("hosts.onlyOff", { count: off })}
          </Button>
          <Button
            variant="mini"
            onClick={() => void hosts.refetch()}
            disabled={hosts.isFetching}
            aria-busy={hosts.isFetching || undefined}
          >
            ⟳ {t("hosts.refresh")}
          </Button>
          {visible.length > 0 && (
            <Button
              variant="mini"
              title={t("hosts.csvHint")}
              onClick={() =>
                downloadCsv(
                  "cssthema-hosts",
                  hostsToCsv(visible, (name) => healthByHost.get(name)),
                )
              }
            >
              ⬇ {t("hosts.csv", { count: visible.length })}
            </Button>
          )}
          {copyableNames.length > 0 && (
            <Button
              variant="mini"
              title={t("hosts.copyNamesHint")}
              onClick={() =>
                void copyText(hostnamesText(visible)).then((ok) =>
                  ok
                    ? toast.ok(tc("hosts.copyNamesDone", copyableNames.length))
                    : toast.err(t("hosts.copyFailed")),
                )
              }
            >
              ⧉ {t("hosts.copyNames", { count: copyableNames.length })}
            </Button>
          )}
          {list.length > 0 && (
            <span className="flex flex-wrap items-center gap-2">
              <Button variant="mini" onClick={() => setBulkOpen(true)}>
                {t("hosts.bulk")}
              </Button>
              {chosen.length > 0 && (
                <>
                  <span className="text-[12px] text-muted">
                    {tc("hosts.selected", chosen.length)}
                  </span>
                  <Button variant="mini" onClick={() => setSelected(new Set())}>
                    {t("hosts.clearSelection")}
                  </Button>
                </>
              )}
            </span>
          )}
        </div>

        {hosts.isPending ? (
          <Loading label={t("hosts.loading")} />
        ) : hosts.isError && !hosts.data ? (
          <Callout
            tone="err"
            title={t("hosts.loadError")}
            actions={
              <Button variant="alt" size="sm" onClick={() => void hosts.refetch()}>
                ⟳ {t("hosts.refresh")}
              </Button>
            }
          >
            {errorText(hosts.error, i18n, HOST_ERROR_KEYS)}
          </Callout>
        ) : list.length === 0 ? (
          <Callout
            title={t("hosts.emptyTitle")}
            actions={
              <>
                <Button size="sm" onClick={openDefault}>
                  {t("hosts.setDefault")}
                </Button>
                <Button variant="alt" size="sm" onClick={() => setImportOpen(true)}>
                  {t("hosts.import")}
                </Button>
              </>
            }
          >
            {t("hosts.emptyText")}
          </Callout>
        ) : visible.length === 0 ? (
          <Empty>
            {onlyOff && !onlyBare && !onlyProblems && !query.trim()
              ? t("hosts.noOff")
              : onlyBare && !onlyProblems && !query.trim()
                ? t("hosts.noBare")
                : onlyProblems && !query.trim()
                  ? t("hosts.noProblems")
                  : t("hosts.noMatch", { q: query.trim() })}
          </Empty>
        ) : (
          <Table
            columns={columns}
            rows={visible}
            rowKey={(host) => host.id}
            caption={t("hosts.listTitle")}
          />
        )}
      </section>

      <UnboundHosts onBind={openBind} />

      <HostDialog
        target={dialog}
        onClose={() => setDialog(null)}
        onSaved={(host, created) => {
          setDialog(null);
          toast.ok(t(created ? "hosts.created" : "hosts.saved", { host: nameOf(host) }));
        }}
      />

      <NpmConfigDialog hostname={npmConfigHost} onClose={() => setNpmConfigHost(null)} />

      <ImportHostsDialog open={importOpen} onClose={() => setImportOpen(false)} />

      <HuisstijlDialog
        open={huisstijlOpen}
        extraHostnames={huisstijlExtra}
        onClose={() => setHuisstijlOpen(false)}
      />

      <NpmHostsDialog
        open={npmOpen}
        onClose={() => setNpmOpen(false)}
        onHuisstijl={(hostnames) => {
          setNpmOpen(false);
          setHuisstijlExtra(hostnames);
          setHuisstijlOpen(true);
        }}
      />

      <BulkHostsDialog
        open={bulkOpen}
        selected={chosen}
        total={list.length}
        onClose={() => setBulkOpen(false)}
        onDone={() => {
          setBulkOpen(false);
          setSelected(new Set());
        }}
      />

      <ConfirmDialog
        open={pendingDelete !== null}
        tone="danger"
        busy={remove.isPending}
        command={`cssthema hosts rm ${pendingDelete?.hostname ?? ""}`}
        title={t("hosts.deleteTitle", { host: pendingDelete ? nameOf(pendingDelete) : "" })}
        confirmLabel={`⚡ ${t("hosts.deleteConfirm")}`}
        onConfirm={confirmDelete}
        onCancel={() => setPendingDelete(null)}
      >
        {pendingDelete &&
          (isDefaultHost(pendingDelete.hostname)
            ? t("hosts.deleteDefaultText")
            : t("hosts.deleteText", { host: pendingDelete.hostname }))}
      </ConfirmDialog>
    </div>
  );
}

const CHECKBOX =
  "size-3.5 accent-[#bbb] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white";

/** Namen als tags; thema's genummerd (laadvolgorde). */
function NameTags({
  names,
  empty,
  ordered = false,
  links,
  linkTitle,
}: {
  names: readonly string[];
  empty: string;
  ordered?: boolean;
  /** Naam → adres van de editor; namen zonder thema (losse bestanden) blijven een label. */
  links?: ReadonlyMap<string, string>;
  linkTitle?: (name: string) => string;
}) {
  if (!names.length) return <span className="text-[12px] text-dim">{empty}</span>;
  const Tagged = ordered ? "ol" : "ul";
  return (
    <Tagged className="m-0 flex list-none flex-wrap gap-1 p-0">
      {names.map((name, index) => {
        const tag = (
          <Tag>
            {ordered && <span className="text-dim">{index + 1}.</span>}
            {name}
          </Tag>
        );
        const to = links?.get(name);
        return (
          <li key={name}>
            {to ? (
              <Link
                to={to}
                data-testid="host-theme-link"
                title={linkTitle?.(name)}
                className="no-underline hover:underline focus-visible:outline-2 focus-visible:outline-white"
              >
                {tag}
              </Link>
            ) : (
              tag
            )}
          </li>
        );
      })}
    </Tagged>
  );
}
