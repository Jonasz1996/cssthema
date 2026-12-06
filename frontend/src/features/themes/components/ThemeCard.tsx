import { useEffect, useId, useState } from "react";
import { useNavigate, Link } from "react-router";
import type { Palette, Theme } from "@/api/types";
import { Button, ButtonLink, Tag } from "@/components/ui";
import { itemRowVariants } from "@/components/ui/item-row";
import { PaletteSwatches } from "@/features/palettes/components/PaletteSwatches";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { editorPath, type ThemeAction } from "../lib/actions";
import { formatBytes, formatDateTime, formatRelativeTime } from "../lib/format";
import { isLargeTheme } from "../lib/size";
import { isDeleted, themeSeverity } from "../lib/status";
import { useFavorites } from "../favorites";
import { ActionMenu, type ActionMenuItem } from "./ActionMenu";
import { ThemeStatusTags } from "./ThemeStatusTags";

export interface ThemeCardProps {
  theme: Theme;
  /** Het gekoppelde palet (als het geladen is). */
  palette?: Palette | null;
  /** Er loopt een actie op dit thema: knoppen uit. */
  busy?: boolean;
  /** ClusterForge zag de app-pagina van de gekoppelde dienst toen veranderen. */
  pageChangedAt?: string | null;
  onAction: (action: ThemeAction, theme: Theme, card: HTMLElement | null) => void;
  /** Voor/na-screenshots van de gekoppelde dienst (D5), als die er zijn. */
  shots?: ThemeShots | null;
  /** Selectiemodus (bulk-actie op drafts): toont een vinkje op de kaart. */
  selectable?: boolean;
  selected?: boolean;
  onSelectedChange?: (theme: Theme, selected: boolean) => void;
  /** Hostnamen waarop dit thema geladen wordt (pagina Hosts); `*` = de standaard voor alle hosts. */
  usedBy?: readonly string[] | null;
  /** De dienst (app) van dit thema: gekoppeld of herkend aan de slug (R17-3). */
  service?: { name: string; hostname: string } | null;
}

export interface ThemeShots {
  hostname: string;
  before?: string;
  after?: string;
}

function Shot({ url, label, name }: { url: string | undefined; label: string; name: string }) {
  const { t } = useI18n();
  const [broken, setBroken] = useState(false);
  return (
    <figure className="m-0 min-w-0 flex-1">
      {url && !broken ? (
        <img
          src={url}
          alt={t("themes.shotAlt", { shot: label, name })}
          loading="lazy"
          decoding="async"
          width={160}
          height={100}
          onError={() => setBroken(true)}
          className="block aspect-[16/10] h-auto w-full rounded-md border border-white/12 bg-black/30 object-cover object-top"
        />
      ) : (
        <span className="flex aspect-[16/10] w-full items-center justify-center rounded-md border border-dashed border-white/15 text-[11px] text-dim">
          {t("themes.shotMissing")}
        </span>
      )}
      <figcaption className="mt-0.5 text-center text-[11px] text-dim">{label}</figcaption>
    </figure>
  );
}

type I18n = ReturnType<typeof useI18n>;

/** "Gebruikt door 3 hosts" (titel = de namen), of "Op geen enkele host" (R4-4). */
function UsedBy({
  hosts,
  slug,
  t,
  tc,
}: {
  hosts: readonly string[];
  slug: string;
  t: I18n["t"];
  tc: I18n["tc"];
}) {
  const everywhere = hosts.includes("*");
  const named = hosts.filter((host) => host !== "*");
  const label = everywhere
    ? t("themes.usedByAll")
    : named.length === 0
      ? t("themes.usedByNone")
      : tc("themes.usedBy", named.length);
  return (
    <p
      className="m-0 mt-1 truncate text-[12px] text-muted"
      data-theme-used-by={everywhere ? "*" : named.length}
      title={named.length > 0 ? named.join(", ") : undefined}
    >
      <span aria-hidden>🌐 </span>
      {hosts.length > 0 ? (
        // R14-2: naar Hosts, gefilterd op dit thema (de zoekterm zoekt ook in themanamen).
        <Link
          to={`/hosts?q=${encodeURIComponent(slug)}`}
          className="text-muted underline-offset-2 hover:text-fg hover:underline"
          aria-label={t("themes.usedByOpen", { slug })}
        >
          {label}
          {everywhere && named.length > 0 && ` (+${tc("themes.usedBy", named.length)})`}
        </Link>
      ) : (
        label
      )}
    </p>
  );
}

/**
 * Kaart in de themabrowser (docs/04 § 3.5): naam, URL, status-badges, palet, laatste wijziging
 * en grootte, met `Openen` en een actiemenu (`⋯`). Is het thema aan een dienst met screenshots
 * gekoppeld, dan staan die erbij als voor/na (D5).
 */
export function ThemeCard({
  theme,
  palette,
  busy = false,
  pageChangedAt = null,
  onAction,
  shots,
  selectable = false,
  selected = false,
  onSelectedChange,
  usedBy,
  service,
}: ThemeCardProps) {
  const { t, tc, locale } = useI18n();
  const navigate = useNavigate();
  // Het element zelf (voor de effecten bij verwijderen/herstellen), als state zodat de
  // handlers het mogen gebruiken.
  const [card, setCard] = useState<HTMLElement | null>(null);
  const titleId = useId();
  const deleted = isDeleted(theme);
  const run = (action: ThemeAction) => () => onAction(action, theme, card);

  const items: ActionMenuItem[] = deleted
    ? [
        { id: "restore", label: `↺ ${t("themes.actionRestore")}`, onSelect: run("restore") },
        {
          id: "purge",
          label: `✕ ${t("themes.actionPurge")}`,
          onSelect: run("purge"),
          tone: "danger",
        },
      ]
    : [
        {
          id: "open",
          label: `✎ ${t("themes.actionOpen")}`,
          onSelect: () => navigate(editorPath(theme.id)),
        },
        { id: "duplicate", label: `⧉ ${t("themes.actionDuplicate")}`, onSelect: run("duplicate") },
        {
          id: "export-css",
          label: `⤓ ${t("themes.actionExportCss")}`,
          onSelect: run("export-css"),
          disabled: !theme.published_version,
          hint: theme.published_version ? undefined : t("themes.exportCssNeedsLive"),
        },
        {
          id: "export-bundle",
          label: `⤓ ${t("themes.actionExportBundle")}`,
          onSelect: run("export-bundle"),
        },
        { id: "copy-url", label: `🔗 ${t("themes.actionCopyUrl")}`, onSelect: run("copy-url") },
        {
          id: "copy-link",
          label: `</> ${t("themes.actionCopyLink")}`,
          onSelect: run("copy-link"),
        },
        { id: "copy-slug", label: `# ${t("themes.actionCopySlug")}`, onSelect: run("copy-slug") },
        {
          id: "delete",
          label: `⚡ ${t("themes.actionDelete")}`,
          onSelect: run("delete"),
          tone: "danger",
        },
      ];

  const updated = theme.draft_updated_at ?? theme.updated_at;

  return (
    <article
      ref={setCard}
      aria-labelledby={titleId}
      aria-busy={busy || undefined}
      data-theme-card={theme.slug}
      className={cn(
        itemRowVariants({ severity: themeSeverity(theme) }),
        "mb-0 flex h-full min-w-0 flex-col py-3",
        deleted && "opacity-80",
        selected && "ring-1 ring-white/40",
      )}
    >
      <div className="flex items-start gap-2">
        {selectable && !deleted && (
          <input
            type="checkbox"
            checked={selected}
            onChange={(event) => onSelectedChange?.(theme, event.target.checked)}
            aria-label={t("themes.selectTheme", { name: theme.name })}
            className="mt-1 size-4 shrink-0 accent-[#bbb] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
          />
        )}
        <div className="min-w-0 flex-1">
          <h3
            id={titleId}
            className="m-0 text-[14px] leading-snug font-bold break-words text-heading"
          >
            {theme.name}
          </h3>
          <p className="m-0 mt-0.5 truncate text-[12px] text-code" title={theme.public_url}>
            /{theme.slug}.css
          </p>
        </div>
        {!deleted && <FavoriteStar theme={theme} />}
        <ActionMenu
          label={t("themes.actionsFor", { name: theme.name })}
          items={items}
          disabled={busy}
        />
      </div>

      <div className="mt-2 flex flex-wrap gap-1.5">
        <ThemeStatusTags theme={theme} />
        {!deleted &&
          pageChangedAt &&
          theme.published_version &&
          Date.parse(pageChangedAt) > Date.parse(theme.published_version.created_at) && (
            <Tag
              tone="mid"
              data-testid="theme-page-changed"
              title={t("themes.pageChangedHint", {
                time: formatRelativeTime(pageChangedAt, locale),
              })}
            >
              {t("themes.pageChanged")}
            </Tag>
          )}
        {theme.untested && (
          <Tag tone="warn" data-testid="theme-untested" title={t("themes.untestedHint")}>
            {t("themes.untested")}
          </Tag>
        )}
        {theme.tags.map((tag) => (
          <Link
            key={tag}
            to={`/themes?tag=${encodeURIComponent(tag)}`}
            title={t("themes.filterByTag", { tag })}
            className="rounded-full no-underline focus-visible:outline-2 focus-visible:outline-offset-2"
          >
            <Tag className="cursor-pointer hover:bg-white/14">#{tag}</Tag>
          </Link>
        ))}
      </div>

      {theme.shadowed_by_file && !deleted && (
        <p className="m-0 mt-2 text-[12px] leading-[1.5] text-err">
          <span aria-hidden>⚠ </span>
          {t("themes.shadowedNote", { file: `${theme.slug}.css` })}
        </p>
      )}
      {theme.description && (
        <p className="m-0 mt-2 line-clamp-2 text-[12.5px] leading-[1.5] text-body">
          {theme.description}
        </p>
      )}

      {shots && (shots.before || shots.after) && (
        <div className="mt-2 flex gap-2" data-theme-shots={shots.hostname}>
          <Shot url={shots.before} label={t("themes.shotBefore")} name={shots.hostname} />
          <Shot url={shots.after} label={t("themes.shotAfter")} name={shots.hostname} />
        </div>
      )}

      <p className="m-0 mt-2 flex min-w-0 items-center gap-2 text-[12px] text-muted">
        <PaletteSwatches palette={theme.palette_id ? palette : null} />
        <span className="truncate">
          {theme.palette_id ? (palette?.name ?? t("themes.paletteUnknown")) : t("themes.noPalette")}
        </span>
      </p>

      {service && !deleted && (
        <p className="m-0 mt-1.5 text-[12px] text-muted">
          <Link
            to={`/services?q=${encodeURIComponent(service.hostname)}`}
            className="hover:text-white"
            data-testid="theme-service"
            title={t("themes.serviceHint", { host: service.hostname })}
          >
            📸 {service.name}
          </Link>
        </p>
      )}
      {usedBy && !deleted && <UsedBy hosts={usedBy} slug={theme.slug} t={t} tc={tc} />}

      <div className="mt-auto flex items-center justify-between gap-2 pt-3 text-[11.5px] text-dim">
        <span className="min-w-0 truncate">
          {deleted && theme.deleted_at ? (
            <time dateTime={theme.deleted_at} title={formatDateTime(theme.deleted_at, locale)}>
              {t("themes.deletedAgo", { time: formatRelativeTime(theme.deleted_at, locale) })}
            </time>
          ) : (
            <time dateTime={updated} title={formatDateTime(updated, locale)}>
              {theme.draft_updated_by
                ? t("themes.updatedAgoBy", {
                    time: formatRelativeTime(updated, locale),
                    name: theme.draft_updated_by.display_name,
                  })
                : t("themes.updatedAgo", { time: formatRelativeTime(updated, locale) })}
            </time>
          )}
          {" · "}
          {isLargeTheme(theme.draft_size_bytes) ? (
            <span className="text-mid" title={t("themes.largeHint")}>
              ⚠ {formatBytes(theme.draft_size_bytes, locale)}
              <span className="sr-only"> ({t("themes.large")})</span>
            </span>
          ) : (
            formatBytes(theme.draft_size_bytes, locale)
          )}
        </span>
        {deleted ? (
          <Button
            variant="mini"
            className="flex-none"
            onClick={run("restore")}
            disabled={busy}
            aria-label={t("themes.restoreNamed", { name: theme.name })}
          >
            ↺ {t("themes.actionRestore")}
          </Button>
        ) : (
          <ButtonLink
            variant="mini"
            className="flex-none"
            to={editorPath(theme.id)}
            aria-label={t("themes.openNamed", { name: theme.name })}
          >
            ✎ {t("themes.actionOpen")}
          </ButtonLink>
        )}
      </div>
    </article>
  );
}

/** Ster: thema als favoriet in deze browser (R16-10). */
function FavoriteStar({ theme }: { theme: Pick<Theme, "id" | "name" | "slug"> }) {
  const { t } = useI18n();
  const on = useFavorites((state) => state.favorites.some((item) => item.id === theme.id));
  const toggle = useFavorites((state) => state.toggle);
  const sync = useFavorites((state) => state.sync);
  // Hernoemd thema: de link in de favorietenbalk volgt.
  useEffect(() => {
    if (on) sync({ id: theme.id, name: theme.name, slug: theme.slug });
  }, [on, sync, theme.id, theme.name, theme.slug]);
  const label = on
    ? t("themes.favoriteOff", { name: theme.name })
    : t("themes.favoriteOn", { name: theme.name });
  return (
    <button
      type="button"
      aria-pressed={on}
      aria-label={label}
      title={label}
      onClick={() => toggle(theme)}
      className={cn(
        "cursor-pointer rounded border-0 bg-transparent px-1 text-[15px] leading-none",
        "focus-visible:outline-2 focus-visible:outline-white",
        on ? "text-mid" : "text-dim hover:text-heading",
      )}
    >
      {on ? "★" : "☆"}
    </button>
  );
}
