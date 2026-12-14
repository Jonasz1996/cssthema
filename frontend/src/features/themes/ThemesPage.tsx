import { useEffect, useId, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router";
import { flattenPages } from "@/api/queries/options";
import { useUrlText } from "@/lib/use-url-text";
import { usePalettes } from "@/api/queries/palettes";
import { useHosts } from "@/api/queries/hosts";
import { useServices } from "@/api/queries/services";
import {
  exportAllThemes,
  fetchTheme,
  useDeleteTheme,
  useUpdateTheme,
  useThemes,
  useThemesInfinite,
} from "@/api/queries/themes";
import { tagCounts } from "./lib/tag-counts";
import { withAddedTags } from "./lib/bulk-tag";
import { parseTags } from "@/features/editor/lib/theme-settings";
import { lastPageChange, serviceOfTheme } from "@/features/services/lib/services";
import type { Theme } from "@/api/types";
import { useShellCommand } from "@/app/shell-command";
import {
  Button,
  ButtonLink,
  Callout,
  ConfirmDialog,
  Empty,
  Field,
  Input,
  Loading,
  PageHeader,
  Select,
  toast,
} from "@/components/ui";
import { downloadCsv } from "@/lib/csv";
import { cn } from "@/lib/utils";
import { useI18n, type MessageKey } from "@/lib/i18n";
import { BulkDraftsDialog, type BulkScope } from "./components/BulkDraftsDialog";
import { DuplicateThemeDialog } from "./components/DuplicateThemeDialog";
import { FavoritesBar } from "./components/FavoritesBar";
import { NewThemeDialog } from "./components/NewThemeDialog";
import { ThemeCard, type ThemeShots } from "./components/ThemeCard";
import { CssSearchResults } from "./components/CssSearchResults";
import { useDebouncedValue } from "./hooks/use-debounced-value";
import { useThemeCommands } from "./hooks/use-theme-commands";
import { editorPath, type ThemeAction } from "./lib/actions";
import { errorText } from "./lib/errors";
import {
  type BrowserFilters,
  EMPTY_FILTERS,
  hasActiveFilters,
  matchesStatus,
  PAGE_SIZE,
  parseFilters,
  shouldLoadMore,
  STATUS_FILTERS,
  type StatusFilter,
  THEME_SORTS,
  toApiFilters,
  writeFilters,
} from "./lib/filters";
import { listOf } from "./lib/list";
import { themesToCsv } from "./lib/themes-csv";

const STATUS_LABELS: Record<StatusFilter, MessageKey> = {
  all: "themes.statusAll",
  live: "themes.statusLive",
  dirty: "themes.statusDirty",
  stale: "themes.statusStale",
  never: "themes.statusNever",
  unused: "themes.statusUnused",
  deleted: "themes.statusDeleted",
};

const SORT_LABELS: Record<(typeof THEME_SORTS)[number], MessageKey> = {
  "-updated_at": "themes.sortUpdated",
  name: "themes.sortName",
  "-created_at": "themes.sortCreated",
  "-size": "themes.sortSize",
};

interface PendingDelete {
  theme: Theme;
  card: HTMLElement | null;
  hard: boolean;
}

/** Terminalcommando dat de huidige filters weergeeft, bv. `cssthema themes --status live`. */
function shellCommand(filters: BrowserFilters, paletteSlug: string | undefined): string {
  const parts = ["cssthema themes"];
  if (filters.q.trim()) parts.push(`--search ${JSON.stringify(filters.q.trim())}`);
  if (filters.status !== "all") parts.push(`--status ${filters.status}`);
  if (filters.tag) parts.push(`--tag ${filters.tag}`);
  if (filters.mine) parts.push("--mine");
  if (paletteSlug) parts.push(`--palette ${paletteSlug}`);
  return parts.join(" ");
}

/**
 * Themabrowser (`/themes`, docs/04 § 3.5 zonder screenshots): kaarten met status, zoeken en
 * filteren (bewaard in de URL), nieuw thema, en per kaart openen, dupliceren, exporteren, URL
 * kopiëren, verwijderen en herstellen. Paginering met "meer laden".
 */
export function ThemesPage() {
  const i18n = useI18n();
  const { t, tc } = i18n;
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const filters = parseFilters(params);
  const debouncedQ = useDebouncedValue(filters.q, 250);
  const apiFilters = toApiFilters({ ...filters, q: debouncedQ });

  const themes = useThemesInfinite(apiFilters);
  // R13-3: tags met aantal, uit de eerste 200 thema's (zelfde bron als de tagvoorstellen).
  const tags = tagCounts(useThemes({ limit: 200 }).data?.items ?? []);
  const paletteList = listOf(usePalettes().data);
  const paletteById = new Map(paletteList.map((palette) => [palette.id, palette]));
  // Welke hosts (aan) elk thema laden (R4-4): slug → hostnamen. Zolang de lijst laadt: niets tonen.
  const hostList = useHosts().data;
  const hostsBySlug = new Map<string, string[]>();
  for (const host of hostList ?? []) {
    if (!host.enabled) continue;
    for (const style of host.styles ?? []) {
      hostsBySlug.set(style, [...(hostsBySlug.get(style) ?? []), host.hostname]);
    }
  }

  const usedSlugs = hostList ? new Set(hostsBySlug.keys()) : null;

  // Wanneer ClusterForge de app-pagina van de dienst van een thema het laatst zag veranderen
  // (gekoppeld, of geraden uit de slug zoals in de editor).
  const servicesQuery = useServices();
  const serviceList = listOf(servicesQuery.data);
  const pageChangedOf = (theme: Theme) => {
    const service = serviceOfTheme(theme, serviceList);
    return service ? lastPageChange(service) : null;
  };
  // Voor/na (D5): de nieuwste snapshot met screenshots van de gekoppelde dienst.
  const shotsByService = new Map<string, ThemeShots>();
  for (const service of serviceList) {
    const snapshot = service.snapshots.find(
      (item) => item.screenshots.origineel || item.screenshots.met_thema,
    );
    if (snapshot) {
      shotsByService.set(service.id, {
        hostname: service.hostname,
        before: snapshot.screenshots.origineel,
        after: snapshot.screenshots.met_thema,
      });
    }
  }
  const commands = useThemeCommands();

  const filterKey = `${JSON.stringify(apiFilters)}|${filters.status}`;
  const [wanted, setWanted] = useState({ key: filterKey, count: PAGE_SIZE });
  const wantedCount = wanted.key === filterKey ? wanted.count : PAGE_SIZE;
  const matching = listOf(flattenPages(themes.data)).filter((theme) =>
    matchesStatus(theme, filters.status, usedSlugs),
  );
  const visible = matching.slice(0, wantedCount);
  const hasMore = matching.length > wantedCount || Boolean(themes.hasNextPage);

  const { hasNextPage, isFetching, fetchNextPage } = themes;
  useEffect(() => {
    if (
      shouldLoadMore({
        visible: matching.length,
        wanted: wantedCount,
        hasNextPage: Boolean(hasNextPage),
        isFetching,
      })
    ) {
      void fetchNextPage();
    }
  }, [matching.length, wantedCount, hasNextPage, isFetching, fetchNextPage]);

  const [pendingDelete, setPendingDelete] = useState<PendingDelete | null>(null);
  const [duplicating, setDuplicating] = useState<Theme | null>(null);
  // Bulk-actie op drafts: selectiemodus, de selectie (id → lock_version) en de dialoog.
  const [selecting, setSelecting] = useState(false);
  const [selection, setSelection] = useState<Map<string, number>>(() => new Map());
  const [bulkScope, setBulkScope] = useState<BulkScope | undefined>(undefined);
  const [exportingAll, setExportingAll] = useState(false);
  const resultsRef = useRef<HTMLElement>(null);
  const resultsTitleId = useId();
  const tagListId = useId();
  const newOpen = params.get("new") === "1";
  // R16-1: "Thema maken" vanuit Services opent dit venster voor die dienst.
  const serviceId = newOpen ? (params.get("dienst") ?? "") : "";
  const forService = serviceId
    ? (serviceList.find((service) => service.id === serviceId) ?? null)
    : null;

  useShellCommand(shellCommand(filters, paletteById.get(filters.palette)?.slug));

  const update = (patch: Partial<BrowserFilters>) =>
    setParams((previous) => writeFilters(previous, { ...parseFilters(previous), ...patch }), {
      replace: true,
    });

  const [qText, setQText] = useUrlText(filters.q, (q) => update({ q }));

  const setNewOpen = (open: boolean) =>
    setParams(
      (previous) => {
        const next = new URLSearchParams(previous);
        if (open) next.set("new", "1");
        else {
          next.delete("new");
          next.delete("dienst");
        }
        return next;
      },
      { replace: true },
    );

  const onAction = (action: ThemeAction, theme: Theme, card: HTMLElement | null) => {
    switch (action) {
      case "duplicate":
        setDuplicating(theme);
        break;
      case "export-css":
        void commands.exportTheme(theme, "css");
        break;
      case "export-bundle":
        void commands.exportTheme(theme, "bundle");
        break;
      case "copy-url":
        void commands.copyUrl(theme);
        break;
      case "copy-link":
        void commands.copyLinkTag(theme);
        break;
      case "copy-slug":
        void commands.copySlug(theme);
        break;
      case "delete":
        setPendingDelete({ theme, card, hard: false });
        break;
      case "purge":
        setPendingDelete({ theme, card, hard: true });
        break;
      case "restore":
        // Herstelde thema's vallen uit het filter "Verwijderd" (de enige plek met deze actie):
        // de focus gaat dan, net als na verwijderen, naar de resultaten in plaats van naar <body>.
        void commands.restore(theme, card).then((ok) => {
          if (ok) resultsRef.current?.focus();
        });
        break;
    }
  };

  const confirmDelete = () => {
    const target = pendingDelete;
    setPendingDelete(null);
    if (!target) return;
    void commands.remove(target.theme, target.card, { hard: target.hard }).then((ok) => {
      if (ok) resultsRef.current?.focus();
    });
  };

  const toggleSelected = (theme: Theme, on: boolean) =>
    setSelection((previous) => {
      const next = new Map(previous);
      if (on) next.set(theme.id, theme.lock_version);
      else next.delete(theme.id);
      return next;
    });
  const selectVisibleDirty = () =>
    setSelection((previous) => {
      const next = new Map(previous);
      for (const theme of visible) {
        if (theme.draft_dirty && !theme.deleted_at) next.set(theme.id, theme.lock_version);
      }
      return next;
    });
  const stopSelecting = () => {
    setSelecting(false);
    setSelection(new Map());
  };
  const selectVisible = () =>
    setSelection((previous) => {
      const next = new Map(previous);
      for (const theme of visible) {
        if (!theme.deleted_at) next.set(theme.id, theme.lock_version);
      }
      return next;
    });

  // R6-2: de selectie in één keer naar de prullenbak (soft delete, terug via "Verwijderd").
  const [trashOpen, setTrashOpen] = useState(false);
  const [trashing, setTrashing] = useState(false);
  const { mutateAsync: deleteAsync } = useDeleteTheme();
  const trashSelection = async () => {
    setTrashing(true);
    let done = 0;
    const failed: string[] = [];
    for (const id of selection.keys()) {
      try {
        await deleteAsync({ themeId: id, hard: false });
        done += 1;
      } catch (failure: unknown) {
        failed.push(errorText(failure, i18n));
      }
    }
    setTrashing(false);
    setTrashOpen(false);
    stopSelecting();
    if (done > 0) toast.ok(tc("themes.trashDone", done));
    if (failed.length > 0) toast.err(`${tc("themes.trashFailed", failed.length)}: ${failed[0]}`);
  };

  // R17-5: een tag toevoegen aan de hele selectie (verse toestand per thema, dan PATCH).
  const [tagOpen, setTagOpen] = useState(false);
  const [tagText, setTagText] = useState("");
  const [tagging, setTagging] = useState(false);
  const { mutateAsync: updateAsync } = useUpdateTheme();
  const tagSelection = async () => {
    setTagging(true);
    let done = 0;
    const failed: string[] = [];
    for (const id of selection.keys()) {
      try {
        const theme = await fetchTheme(id);
        const tags = withAddedTags(theme.tags, tagText);
        if (!tags) continue;
        await updateAsync({ themeId: id, lockVersion: theme.lock_version, patch: { tags } });
        done += 1;
      } catch (failure: unknown) {
        failed.push(errorText(failure, i18n));
      }
    }
    setTagging(false);
    setTagOpen(false);
    setTagText("");
    stopSelecting();
    if (failed.length === 0) toast.ok(tc("themes.tagDone", done));
    else toast.err(`${tc("themes.tagFailed", failed.length)}: ${failed[0]}`);
  };

  const openBulkForSelection = () =>
    setBulkScope([...selection].map(([id, lockVersion]) => ({ id, lock_version: lockVersion })));

  const filtered = hasActiveFilters(filters);
  const countText = themes.isPending
    ? ""
    : `${tc("themes.count", visible.length)}${hasMore ? ` · ${t("themes.countMore")}` : ""}`;

  return (
    <section>
      <PageHeader
        title={t("themes.title")}
        hint={t("themes.hint")}
        actions={
          <>
            <Button onClick={() => setNewOpen(true)}>+ {t("themes.new")}</Button>
            <ButtonLink to="/import">
              <span aria-hidden>📥</span>
              {t("themes.importLink")}
            </ButtonLink>
            <Button variant="alt" onClick={() => setBulkScope(null)}>
              <span aria-hidden>🧹</span>
              {t("themes.bulkOpen")}
            </Button>
            <Button
              variant="alt"
              title={t("themes.exportAllHint")}
              disabled={exportingAll}
              aria-busy={exportingAll || undefined}
              onClick={() => {
                setExportingAll(true);
                exportAllThemes()
                  .catch((failure: unknown) => toast.err(errorText(failure, i18n)))
                  .finally(() => setExportingAll(false));
              }}
            >
              <span aria-hidden>📦</span>
              {t(exportingAll ? "themes.exportAllBusy" : "themes.exportAll")}
            </Button>
          </>
        }
      />

      <div
        role="search"
        aria-label={t("themes.filtersLabel")}
        className="mb-3 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-[minmax(0,2fr)_repeat(3,minmax(0,1fr))]"
      >
        <Input
          type="search"
          data-slash-search
          aria-keyshortcuts="/"
          value={qText}
          onChange={(event) => setQText(event.target.value)}
          placeholder={t("themes.searchPlaceholder")}
          aria-label={t("themes.search")}
          className="sm:col-span-2 lg:col-span-1"
        />
        <Select
          value={filters.status}
          onChange={(event) => update({ status: event.target.value as StatusFilter })}
          aria-label={t("themes.filterStatus")}
        >
          {STATUS_FILTERS.map((status) => (
            <option key={status} value={status}>
              {t(STATUS_LABELS[status])}
            </option>
          ))}
        </Select>
        <Select
          value={filters.palette}
          onChange={(event) => update({ palette: event.target.value })}
          aria-label={t("themes.filterPalette")}
        >
          <option value="">{t("themes.allPalettes")}</option>
          {paletteList.map((palette) => (
            <option key={palette.id} value={palette.id}>
              {palette.name}
            </option>
          ))}
        </Select>
        <Select
          value={filters.sort}
          onChange={(event) => update({ sort: event.target.value as BrowserFilters["sort"] })}
          aria-label={t("themes.sortLabel")}
        >
          {THEME_SORTS.map((sort) => (
            <option key={sort} value={sort}>
              {t(SORT_LABELS[sort])}
            </option>
          ))}
        </Select>
        <Button
          variant="mini"
          aria-pressed={filters.mine}
          onClick={() => update({ mine: !filters.mine })}
          title={t("themes.mineHint")}
          className={cn(filters.mine && "border-white/40 bg-white/16")}
        >
          👤 {t("themes.mine")}
        </Button>
        {tags.length > 0 && (
          <Select
            value={filters.tag}
            onChange={(event) => update({ tag: event.target.value })}
            aria-label={t("themes.filterTag")}
          >
            <option value="">{t("themes.allTags")}</option>
            {tags.map(([tag, count]) => (
              <option key={tag} value={tag}>
                #{tag} ({count})
              </option>
            ))}
            {filters.tag && !tags.some(([tag]) => tag === filters.tag) && (
              <option value={filters.tag}>#{filters.tag}</option>
            )}
          </Select>
        )}
        {filters.tag && (
          <Button
            variant="mini"
            aria-pressed
            onClick={() => update({ tag: "" })}
            aria-label={t("themes.tagFilterClear", { tag: filters.tag })}
            className="border-white/40 bg-white/16"
            data-tag-filter={filters.tag}
          >
            {t("themes.tagFilter", { tag: filters.tag })} <span aria-hidden>✕</span>
          </Button>
        )}
      </div>

      <section
        ref={resultsRef}
        tabIndex={-1}
        aria-labelledby={resultsTitleId}
        aria-busy={themes.isFetching || undefined}
        className="outline-none"
      >
        <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
          <h2 id={resultsTitleId} className="m-0 text-[13px] font-bold text-heading">
            {t("themes.results")}
          </h2>
          <div className="flex flex-wrap items-center gap-2">
            <p role="status" className="m-0 text-[12px] text-muted">
              {countText}
            </p>
            {matching.length > 0 && (
              <Button
                variant="mini"
                title={t("themes.csvHint")}
                onClick={() =>
                  downloadCsv(
                    "cssthema-themas",
                    themesToCsv(matching, (slug) => hostsBySlug.get(slug)?.length ?? 0),
                  )
                }
              >
                ⬇ {t("themes.csv", { count: matching.length })}
              </Button>
            )}
            <Button
              variant="mini"
              aria-pressed={selecting}
              onClick={() => (selecting ? stopSelecting() : setSelecting(true))}
            >
              {selecting ? t("themes.selectModeOff") : `☑ ${t("themes.selectMode")}`}
            </Button>
          </div>
        </div>

        {selecting && (
          <div
            role="toolbar"
            aria-label={t("themes.bulkSelected")}
            className="mb-2.5 flex flex-wrap items-center gap-2 rounded-[10px] border border-line-strong bg-white/4 px-3 py-2"
          >
            <span className="text-[12.5px] font-bold text-heading" aria-live="polite">
              {tc("themes.selectedCount", selection.size)}
            </span>
            <Button variant="mini" onClick={selectVisible}>
              {t("themes.selectVisible")}
            </Button>
            <Button variant="mini" onClick={selectVisibleDirty}>
              {t("themes.selectVisibleDirty")}
            </Button>
            <Button
              variant="mini"
              onClick={() => setSelection(new Map())}
              disabled={selection.size === 0}
            >
              {t("themes.selectClear")}
            </Button>
            <Button size="sm" onClick={openBulkForSelection} disabled={selection.size === 0}>
              🧹 {t("themes.bulkSelected")}
            </Button>
            <Button
              size="sm"
              variant="alt"
              onClick={() => setTagOpen(true)}
              disabled={selection.size === 0}
            >
              <span aria-hidden># </span>
              {t("themes.tagSelected")}
            </Button>
            <Button
              size="sm"
              variant="alt"
              onClick={() => setTrashOpen(true)}
              disabled={selection.size === 0}
            >
              <span aria-hidden>🗑 </span>
              {t("themes.trashSelected")}
            </Button>
          </div>
        )}

        <FavoritesBar />
        <CssSearchResults query={debouncedQ} />

        {themes.isPending ? (
          <Loading label={t("themes.loading")} />
        ) : themes.isError && !themes.data ? (
          <Callout
            tone="err"
            title={t("themes.loadError")}
            actions={
              <Button variant="alt" size="sm" onClick={() => void themes.refetch()}>
                ⟳ {t("themes.retry")}
              </Button>
            }
          >
            {errorText(themes.error, i18n)}
          </Callout>
        ) : visible.length === 0 && !hasMore ? (
          filtered ? (
            <div className="flex flex-wrap items-center gap-2.5">
              <Empty>{t("themes.noResults")}</Empty>
              <Button variant="mini" onClick={() => update(EMPTY_FILTERS)}>
                {t("themes.clearFilters")}
              </Button>
            </div>
          ) : (
            <Callout
              title={t("themes.emptyTitle")}
              actions={
                <>
                  <Button size="sm" onClick={() => setNewOpen(true)}>
                    + {t("themes.new")}
                  </Button>
                  <ButtonLink size="sm" to="/import">
                    <span aria-hidden>📥</span>
                    {t("themes.emptyImport")}
                  </ButtonLink>
                </>
              }
            >
              {t("themes.emptyText")}
            </Callout>
          )
        ) : (
          <ul className="m-0 grid list-none grid-cols-[repeat(auto-fill,minmax(min(300px,100%),1fr))] gap-2.5 p-0">
            {visible.map((theme) => (
              <li key={`${theme.id}:${theme.deleted_at ?? ""}`} className="min-w-0">
                <ThemeCard
                  theme={theme}
                  palette={theme.palette_id ? paletteById.get(theme.palette_id) : null}
                  busy={commands.busyIds.has(theme.id)}
                  pageChangedAt={pageChangedOf(theme)}
                  onAction={onAction}
                  shots={theme.service_id ? shotsByService.get(theme.service_id) : null}
                  selectable={selecting}
                  selected={selection.has(theme.id)}
                  onSelectedChange={toggleSelected}
                  usedBy={hostList ? (hostsBySlug.get(theme.slug) ?? []) : null}
                  service={serviceOfTheme(theme, serviceList) ?? null}
                />
              </li>
            ))}
          </ul>
        )}

        {hasMore && !themes.isPending && (
          <div className="mt-4 flex justify-center">
            <Button
              variant="alt"
              onClick={() => setWanted({ key: filterKey, count: wantedCount + PAGE_SIZE })}
              disabled={themes.isFetchingNextPage}
              aria-busy={themes.isFetchingNextPage || undefined}
            >
              {themes.isFetchingNextPage ? t("themes.loading") : `↓ ${t("themes.loadMore")}`}
            </Button>
          </div>
        )}
      </section>

      <NewThemeDialog
        key={forService?.id ?? "nieuw"}
        open={newOpen && (!serviceId || !servicesQuery.isPending)}
        service={forService}
        initialPaletteId={filters.palette}
        onClose={() => setNewOpen(false)}
        onCreated={(theme) => {
          setNewOpen(false);
          toast.ok(t("themes.created", { name: theme.name }));
          void navigate(editorPath(theme.id));
        }}
      />

      <DuplicateThemeDialog
        theme={duplicating}
        onClose={() => setDuplicating(null)}
        onDuplicated={(copy) => {
          setDuplicating(null);
          toast.ok(
            <span>
              {t("themes.duplicated", { name: copy.name })}{" "}
              <Link to={editorPath(copy.id)} className="text-white underline">
                {t("themes.actionOpen")}
              </Link>
            </span>,
          );
        }}
      />

      <BulkDraftsDialog
        open={bulkScope !== undefined}
        scope={bulkScope ?? null}
        onClose={() => setBulkScope(undefined)}
        onDone={() => {
          if (bulkScope) stopSelecting();
        }}
      />

      <ConfirmDialog
        open={tagOpen}
        command={`cssthema tag ${tc("themes.commandCount", selection.size)}`}
        title={tc("themes.tagTitle", selection.size)}
        confirmLabel={t("themes.tagSelected")}
        busy={tagging}
        onConfirm={() => {
          if (parseTags(tagText).length > 0) void tagSelection();
        }}
        onCancel={() => {
          setTagOpen(false);
          setTagText("");
        }}
      >
        <Field label={t("themes.tagField")} hint={t("themes.tagHint")}>
          <Input
            value={tagText}
            onChange={(event) => setTagText(event.target.value)}
            list={`${tagListId}-tags`}
            maxLength={200}
            autoComplete="off"
            disabled={tagging}
          />
        </Field>
        <datalist id={`${tagListId}-tags`}>
          {tags.map(([tag]) => (
            <option key={tag} value={tag} />
          ))}
        </datalist>
      </ConfirmDialog>

      <ConfirmDialog
        open={trashOpen}
        tone="danger"
        command={`cssthema rm ${tc("themes.commandCount", selection.size)}`}
        title={tc("themes.trashTitle", selection.size)}
        confirmLabel={t("themes.trashSelected")}
        busy={trashing}
        onConfirm={() => void trashSelection()}
        onCancel={() => setTrashOpen(false)}
      >
        {t("themes.trashText")}
      </ConfirmDialog>

      <ConfirmDialog
        open={pendingDelete !== null}
        tone="danger"
        command={`cssthema rm${pendingDelete?.hard ? " --hard" : ""} ${pendingDelete?.theme.slug ?? ""}`}
        title={
          pendingDelete?.hard
            ? t("themes.purgeTitle", { name: pendingDelete.theme.name })
            : t("themes.deleteTitle", { name: pendingDelete?.theme.name ?? "" })
        }
        confirmLabel={
          pendingDelete?.hard ? `✕ ${t("themes.purgeConfirm")}` : `⚡ ${t("themes.deleteConfirm")}`
        }
        onConfirm={confirmDelete}
        onCancel={() => setPendingDelete(null)}
      >
        {pendingDelete &&
          (pendingDelete.hard
            ? t("themes.purgeText")
            : t("themes.deleteText", { file: `/${pendingDelete.theme.slug}.css` }))}
      </ConfirmDialog>
    </section>
  );
}
