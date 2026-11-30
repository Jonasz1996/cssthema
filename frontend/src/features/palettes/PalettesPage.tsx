import { useId, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { useCreatePalette, useDeletePalette, usePalettes } from "@/api/queries/palettes";
import { saveBlob } from "@/api/client";
import type { Palette } from "@/api/types";
import { useShellCommand } from "@/app/shell-command";
import {
  Button,
  ButtonLink,
  Callout,
  Code,
  ConfirmDialog,
  Empty,
  Input,
  Loading,
  PageHeader,
  Pre,
  Table,
  type TableColumn,
  Tag,
  toast,
} from "@/components/ui";
import { copyText } from "@/features/themes/lib/clipboard";
import { errorText } from "@/features/themes/lib/errors";
import { listOf } from "@/features/themes/lib/list";
import { type MessageKey, useI18n } from "@/lib/i18n";
import { prefersReducedMotion } from "@/lib/motion";
import { PaletteEditor } from "./components/PaletteEditor";
import { ContrastReport } from "./components/ContrastReport";
import { PalettePreview } from "./components/PalettePreview";
import { PaletteSwatches } from "./components/PaletteSwatches";
import { type PaletteFileError, paletteToFile, parsePaletteFile } from "./lib/palette-file";
import { filterPalettes } from "./lib/filter";
import { orderedTokens, paletteCss, tokenKind, tokenVar } from "./lib/tokens";

type TokenRow = [name: string, value: string];

async function copyWithToast(text: string, done: string, failed: string) {
  if (await copyText(text)) toast.ok(done);
  else toast.err(failed);
}

function TokenSample({ name, value }: { name: string; value: string }) {
  switch (tokenKind(name, value)) {
    case "color":
      return (
        <span
          aria-hidden
          className="inline-block size-5 rounded-[5px] border border-white/20 align-middle"
          style={{ background: value }}
        />
      );
    case "length":
      return (
        <span
          aria-hidden
          className="inline-block size-5 border border-white/50 bg-white/10 align-middle"
          style={{ borderRadius: value }}
        />
      );
    case "font":
      return (
        <span aria-hidden className="text-[15px] text-heading" style={{ fontFamily: value }}>
          Aa
        </span>
      );
    default:
      return null;
  }
}

function tokenColumns(t: ReturnType<typeof useI18n>["t"]): TableColumn<TokenRow>[] {
  return [
    {
      key: "token",
      header: t("palettes.colToken"),
      // Kopieerknoppen rechts uitgelijnd in de kolom, alle cellen verticaal gecentreerd.
      className: "align-middle",
      cell: ([name]) => (
        <span className="flex items-center justify-between gap-1.5">
          <Code>{tokenVar(name)}</Code>
          <Button
            variant="mini"
            size="icon"
            className="size-6 text-[11px]"
            aria-label={t("palettes.copyVar", { name: `var(${tokenVar(name)})` })}
            title={t("palettes.copyVar", { name: `var(${tokenVar(name)})` })}
            onClick={() =>
              void copyWithToast(
                `var(${tokenVar(name)})`,
                t("palettes.copied", { text: `var(${tokenVar(name)})` }),
                t("palettes.copyFailed"),
              )
            }
          >
            ⧉
          </Button>
        </span>
      ),
    },
    {
      key: "sample",
      header: t("palettes.colSample"),
      cell: ([name, value]) => <TokenSample name={name} value={value} />,
      className: "w-[90px] align-middle",
    },
    {
      key: "value",
      header: t("palettes.colValue"),
      cell: ([, value]) => <Code className="break-all">{value}</Code>,
      className: "align-middle",
    },
  ];
}

interface PaletteDetailProps {
  palette: Palette;
  /** Na dupliceren of verwijderen: een ander palet tonen (slug, of `null` = het eerste). */
  onSelect: (slug: string | null, edit?: boolean) => void;
  editing: boolean;
  onEditing: (editing: boolean) => void;
}

function PaletteDetail({ palette, onSelect, editing, onEditing }: PaletteDetailProps) {
  const i18n = useI18n();
  const { t, tc } = i18n;
  const titleId = useId();
  const css = paletteCss(palette.tokens);
  const create = useCreatePalette();
  const remove = useDeletePalette();
  const [confirmDelete, setConfirmDelete] = useState(false);

  const duplicate = () =>
    create.mutate(
      { name: t("palettes.copyName", { name: palette.name }), from_palette_id: palette.id },
      {
        onSuccess: (copy) => {
          toast.ok(t("palettes.duplicated", { name: copy.name }));
          onSelect(copy.slug, true);
        },
        onError: (error) => toast.err(errorText(error, i18n)),
      },
    );

  return (
    <article aria-labelledby={titleId} className="min-w-0" data-palette-detail={palette.slug}>
      <header className="flex flex-wrap items-center gap-2">
        <h2 id={titleId} className="m-0 text-[18px] font-bold text-heading">
          {palette.name}
        </h2>
        {palette.is_builtin && <Tag>{t("palettes.builtin")}</Tag>}
        <Tag>{palette.slug}</Tag>
        <span className="ml-auto flex flex-wrap gap-1.5">
          <Button
            variant="mini"
            onClick={duplicate}
            disabled={create.isPending}
            data-testid="palette-duplicate"
          >
            ⧉ {t("palettes.duplicate")}
          </Button>
          <Button
            variant="mini"
            title={t("palettes.exportJsonHint")}
            onClick={() =>
              saveBlob(
                new Blob([paletteToFile(palette)], { type: "application/json" }),
                `palet-${palette.slug}.json`,
              )
            }
            data-testid="palette-export"
          >
            ⬇ {t("palettes.exportJson")}
          </Button>
          {!palette.is_builtin && !editing && (
            <Button variant="mini" onClick={() => onEditing(true)} data-testid="palette-edit">
              ✎ {t("palettes.edit")}
            </Button>
          )}
          {!palette.is_builtin && (
            <Button
              variant="mini"
              onClick={() => setConfirmDelete(true)}
              disabled={palette.theme_count > 0}
              title={palette.theme_count > 0 ? t("palettes.deleteInUse") : undefined}
              data-testid="palette-delete"
            >
              🗑 {t("palettes.delete")}
            </Button>
          )}
        </span>
      </header>
      <ConfirmDialog
        open={confirmDelete}
        title={t("palettes.deleteTitle", { name: palette.name })}
        confirmLabel={t("palettes.delete")}
        tone="danger"
        busy={remove.isPending}
        onCancel={() => setConfirmDelete(false)}
        onConfirm={() =>
          remove.mutate(palette.id, {
            onSuccess: () => {
              setConfirmDelete(false);
              toast.ok(t("palettes.deleted", { name: palette.name }));
              onSelect(null);
            },
            onError: (error) => {
              setConfirmDelete(false);
              toast.err(errorText(error, i18n));
            },
          })
        }
      >
        {t("palettes.deleteBody")}
      </ConfirmDialog>
      <p className="mt-1.5 mb-3.5 text-[12.5px] leading-[1.6] text-muted">
        {palette.is_builtin ? t("palettes.builtinHint") : t("palettes.customHint")}{" "}
        {palette.theme_count > 0 ? (
          <Link to={`/themes?palette=${palette.id}`} className="text-fg underline hover:text-white">
            {tc("palettes.usedBy", palette.theme_count)} →
          </Link>
        ) : (
          t("palettes.unused")
        )}
      </p>

      {editing ? (
        <PaletteEditor key={palette.id} palette={palette} onDone={() => onEditing(false)} />
      ) : (
        <PaletteView palette={palette} css={css} />
      )}
    </article>
  );
}

function PaletteView({ palette, css }: { palette: Palette; css: string }) {
  const { t } = useI18n();
  const columns = tokenColumns(t);
  return (
    <>
      <PalettePreview palette={palette} />
      <div className="mt-3">
        <ContrastReport tokens={palette.tokens} />
      </div>

      <h3 className="mt-5 mb-0 text-[13px] font-bold text-heading">{t("palettes.tokens")}</h3>
      <Table
        columns={columns}
        rows={orderedTokens(palette.tokens)}
        rowKey={([name]) => name}
        caption={t("palettes.tokensCaption", { name: palette.name })}
      />

      <div className="mt-5 mb-1.5 flex flex-wrap items-center gap-2">
        <h3 className="m-0 text-[13px] font-bold text-heading">{t("palettes.css")}</h3>
        <Button
          variant="mini"
          onClick={() => void copyWithToast(css, t("palettes.cssCopied"), t("palettes.copyFailed"))}
        >
          ⧉ {t("palettes.copyCss")}
        </Button>
      </div>
      <p className="mt-0 mb-2 text-[12px] text-dim">{t("palettes.cssHint")}</p>
      <Pre data-palette-css="">{css}</Pre>
    </>
  );
}

/**
 * Paletten (`/palettes`, docs/04 § 3.10): de ingebouwde paletten met kleurstalen, een
 * voorbeeld en hun tokens als `--ct-*`-variabelen. Eigen paletten maak je door er een te dupliceren; die kun je bewerken en verwijderen (D8).
 */
const IMPORT_ERRORS: Record<PaletteFileError, MessageKey> = {
  json: "palettes.importError_json",
  format: "palettes.importError_format",
  tokens: "palettes.importError_tokens",
};

/** Knop "Palet importeren": leest een JSON-bestand (export van R7-6) en maakt er een nieuw palet van. */
function ImportPaletteButton({ onImported }: { onImported: (slug: string) => void }) {
  const i18n = useI18n();
  const { t } = i18n;
  const input = useRef<HTMLInputElement>(null);
  const create = useCreatePalette();

  const onFile = async (file: File) => {
    const parsed = parsePaletteFile(await file.text(), file.name.replace(/\.json$/i, ""));
    if (!parsed.ok) {
      toast.err(t(IMPORT_ERRORS[parsed.error]));
      return;
    }
    create.mutate(
      { name: parsed.name, tokens: parsed.tokens },
      {
        onSuccess: (palette) => {
          toast.ok(t("palettes.imported", { name: palette.name }));
          onImported(palette.slug);
        },
        onError: (error) => toast.err(errorText(error, i18n)),
      },
    );
  };

  return (
    <>
      <input
        ref={input}
        type="file"
        accept="application/json,.json"
        hidden
        data-testid="palette-import-input"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) void onFile(file);
        }}
      />
      <Button
        variant="alt"
        onClick={() => input.current?.click()}
        disabled={create.isPending}
        aria-busy={create.isPending || undefined}
      >
        <span aria-hidden>📥</span>
        {t("palettes.importJson")}
      </Button>
    </>
  );
}

export function PalettesPage() {
  const i18n = useI18n();
  const { t, tc } = i18n;
  const [params, setParams] = useSearchParams();
  // Bewerken hoort bij één palet: een ander palet kiezen sluit het formulier.
  const [editingId, setEditingId] = useState<string | null>(null);
  const palettes = usePalettes();
  const list = listOf(palettes.data);
  const selected = list.find((palette) => palette.slug === params.get("palette")) ?? list[0];
  const detailRef = useRef<HTMLDivElement>(null);
  // Zoeken op naam of slug (R9-5); het gekozen palet blijft rechts staan.
  const [query, setQuery] = useState("");
  const shown = filterPalettes(list, query);

  useShellCommand(selected ? `cssthema palettes ${selected.slug}` : null);

  // Op een smal scherm staat het detail onder de lijst: na een keuze ernaartoe scrollen.
  const revealDetail = () => {
    if (!window.matchMedia?.("(max-width: 767px)").matches) return;
    requestAnimationFrame(() =>
      detailRef.current?.scrollIntoView({
        behavior: prefersReducedMotion() ? "auto" : "smooth",
        block: "start",
      }),
    );
  };

  return (
    <section>
      <PageHeader
        title={t("palettes.title")}
        hint={t("palettes.hint")}
        actions={<ImportPaletteButton onImported={(slug) => setParams({ palette: slug })} />}
      />
      {palettes.isPending ? (
        <Loading />
      ) : palettes.isError ? (
        <Callout
          tone="err"
          title={t("palettes.loadError")}
          actions={
            <Button variant="alt" size="sm" onClick={() => void palettes.refetch()}>
              ⟳ {t("themes.retry")}
            </Button>
          }
        >
          {errorText(palettes.error, i18n)}
        </Callout>
      ) : !selected ? (
        <Empty>{t("palettes.empty")}</Empty>
      ) : (
        <div className="grid gap-5 md:grid-cols-[minmax(220px,280px)_minmax(0,1fr)]">
          <nav aria-label={t("palettes.listLabel")} className="min-w-0">
            {list.length > 1 && (
              <Input
                type="search"
                data-slash-search
                aria-keyshortcuts="/"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={t("palettes.searchPlaceholder")}
                aria-label={t("palettes.search")}
                className="mb-2 w-full"
              />
            )}
            {shown.length === 0 && (
              <p className="m-0 text-[12.5px] text-muted">{t("palettes.noMatch")}</p>
            )}
            <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
              {shown.map((palette) => (
                <li key={palette.id}>
                  <ButtonLink
                    to={`?palette=${encodeURIComponent(palette.slug)}`}
                    replace
                    preventScrollReset
                    size="sm"
                    active={palette.id === selected.id}
                    onClick={revealDetail}
                    className="w-full justify-start gap-2.5 text-left"
                  >
                    <PaletteSwatches palette={palette} size="md" />
                    <span className="min-w-0 flex-1 truncate">{palette.name}</span>
                    {/* Visueel alleen het aantal; voor schermlezers een zin, na een spatie
                        (die flex niet toont) zodat de naam niet aan elkaar plakt. */}
                    {palette.theme_count > 0 && (
                      <>
                        <span aria-hidden className="text-[11px] font-normal text-muted">
                          {palette.theme_count}
                        </span>{" "}
                        <span className="sr-only">
                          {tc("palettes.usedBy", palette.theme_count)}
                        </span>
                      </>
                    )}
                  </ButtonLink>
                </li>
              ))}
            </ul>
          </nav>
          <div ref={detailRef} className="min-w-0 scroll-mt-4">
            <PaletteDetail
              palette={selected}
              editing={editingId === selected.id || editingId === `slug:${selected.slug}`}
              onEditing={(editing) => setEditingId(editing ? selected.id : null)}
              onSelect={(slug, edit) => {
                setParams(slug ? { palette: slug } : {}, { replace: true });
                setEditingId(edit ? `slug:${slug}` : null);
              }}
            />
          </div>
        </div>
      )}
    </section>
  );
}
