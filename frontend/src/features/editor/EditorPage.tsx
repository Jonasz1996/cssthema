import {
  Suspense,
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router";
import { AUTH_EXPIRED, saveBlob } from "@/api/client";
import { useDraft, useLint, useSaveDraft, useThemeUsage } from "@/api/queries/editor";
import { usePalette } from "@/api/queries/palettes";
import { useExportTheme, useTheme } from "@/api/queries/themes";
import type { LintIssue } from "@/api/types";
import { useShellCommand } from "@/app/shell-command";
import { Button, ButtonLink, Callout, CardTitle, Loading, Tag, toast } from "@/components/ui";
import { intlLocale, t as translate, useI18n } from "@/lib/i18n";
import { useDocumentTitle } from "@/lib/use-document-title";
import { cn } from "@/lib/utils";
import { copyText } from "@/features/themes/lib/clipboard";
import {
  DEFAULT_TOKENS,
  orderedTokens,
  paletteCss as paletteRootCss,
} from "@/features/palettes/lib/tokens";
import { linkTag } from "@/features/themes/lib/link-tag";
import { errorText } from "@/features/themes/lib/errors";
import type { SaveState, SessionSnapshot } from "./autosave/draft-session";
import {
  closeSession,
  peekSession,
  useDebouncedSessionCss,
  useDraftSession,
  useSessionValue,
} from "./autosave/sessions";
import { CodeEditor, type CodeEditorHandle, type CursorPosition } from "./components/CodeEditor";
import { CommandPalette, type PaletteItem } from "./components/CommandPalette";
import { QuickOpen } from "./components/QuickOpen";
import { ConflictDialog } from "./components/ConflictDialog";
import { EditorTabs } from "./components/EditorTabs";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { Explorer } from "./components/Explorer";
import { MenuButton } from "./components/MenuButton";
import { ProblemsPanel } from "./components/ProblemsPanel";
import { PublishDialog } from "./components/PublishDialog";
import { Splitter } from "./components/Splitter";
import { ShortcutsDialog } from "./components/ShortcutsDialog";
import { DuplicateSelectorsDialog } from "./components/DuplicateSelectorsDialog";
import { GoToSelectorDialog } from "./components/GoToSelectorDialog";
import { ThemeColorsDialog } from "./components/ThemeColorsDialog";
import { UnknownTokensDialog } from "./components/UnknownTokensDialog";
import { type UnknownToken, unknownTokens } from "./lib/unknown-tokens";
import { type DuplicateSelector, duplicateSelectors } from "./lib/duplicate-selectors";
import { type SelectorPlace, selectorList } from "./lib/selector-list";
import { removeEmptyRules } from "./lib/empty-rules";
import { importantPositions, nextImportant } from "./lib/important";
import { colorsToTokens, replaceColor, type ThemeColor, themeColors } from "./lib/theme-colors";
import { StatusBar } from "./components/StatusBar";
import { ThemeSettingsDialog } from "./components/ThemeSettingsDialog";
import { useFillHeight, useMediaQuery } from "./lib/layout-hooks";
import { type EditorShortcut, editorShortcut, LINT_DEBOUNCE_MS } from "./lib/shortcuts";
import {
  findRule,
  lineOf,
  type PickedElement,
  previewSelector,
  ruleAtCursor,
  ruleForPick,
} from "./lib/rule-at-cursor";
import { lowContrastRules, withContrastWarnings } from "./lib/contrast-lint";
import { selectorDocument, unmatchedSelectors, withSelectorWarnings } from "./lib/selector-match";
import { collectSnapshotSymbols } from "./lib/snapshot-symbols";
import { themeStatusTags } from "./lib/theme-status";
import { disposeThemeModel } from "./monaco/load";
import type { ModelSnapshot } from "./monaco/providers";
import { PreviewPane } from "./preview/PreviewPane";
import { usePreviewSource } from "./preview/use-preview-source";
import { EXPLORER_WIDTH, nextFontSize, PREVIEW_SIZE, useEditorStore } from "./store";

/** Het monolithische basisthema en de kernmodule die er (via modules.py) uit gemaakt is. */
const GENERAL_THEME = "algemeen";
const MODULE_CORE = "alg-kern";

const selectConflict = (snapshot: SessionSnapshot): SaveState | null =>
  snapshot.state.kind === "conflict" ? snapshot.state : null;

/** Een tab met wijzigingen die nog niet op de server staan (conflict, offline, nog niet bewaard). */
const hasUnsavedWork = (themeId: string) => peekSession(themeId)?.getSnapshot().dirty ?? false;

/** Gesloten tab opruimen: Monaco-model weg, wachtende wijzigingen opslaan, sessie weg. */
function releaseTab(themeId: string): void {
  disposeThemeModel(themeId);
  // Opslaan mislukt: de tekst staat in de offline-buffer en komt terug bij heropenen.
  closeSession(themeId).catch(() => undefined);
}

/**
 * Editor voor één thema (`/editor/:themeId`, F-ED-01/03/04/06/08/10/11): tabs, verkenner,
 * Monaco met autosave en lint-markers, live preview, statusbalk, probleempaneel, publiceren
 * en conflictafhandeling. Monaco zit in een eigen chunk en laadt alleen hier.
 */
export function EditorPage() {
  const { themeId = "" } = useParams<{ themeId: string }>();
  const navigate = useNavigate();
  const i18n = useI18n();
  const { t } = i18n;
  const problemsId = useId();
  const explorerId = useId();
  const editorPanelId = useId();
  const previewId = useId();

  const themeQuery = useTheme(themeId);
  const draftQuery = useDraft(themeId);
  const theme = themeQuery.data;
  const paletteQuery = usePalette(theme?.palette_id);
  const palette = paletteQuery.data
    ? { name: paletteQuery.data.name, tokens: paletteQuery.data.tokens }
    : null;
  const { mutateAsync: save } = useSaveDraft();
  const session = useDraftSession(themeId, draftQuery.data, save);
  const lintCss = useDebouncedSessionCss(session, LINT_DEBOUNCE_MS);
  const lint = useLint(themeId, session ? lintCss : undefined);
  const exportTheme = useExportTheme();
  // De modules (alg-kern, alg-fw-*, alg-app-*) zijn losse kopieën van stukken van algemeen: een
  // wijziging hier bereikt de hosts op een modulestapel niet (review THM-3).
  const usage = useThemeUsage(theme?.slug).data;
  const moduleHosts = useThemeUsage(theme?.slug === GENERAL_THEME ? MODULE_CORE : null).data
    ?.hostnames.length;
  // Dezelfde bron als de preview (gedeelde keuze en cache): autocomplete op de classes, id's en
  // variabelen van die snapshot, ook als de preview verborgen is.
  const previewSource = usePreviewSource(theme);
  const snapshotData = previewSource.document.data;
  const snapshotPage = previewSource.selected?.snapshot.page;
  const snapshotCompletions = useMemo((): ModelSnapshot | null => {
    if (!previewSource.snapshotId || snapshotData?.id !== previewSource.snapshotId) return null;
    return {
      hostname: snapshotData.hostname,
      page: snapshotPage ?? snapshotData.title ?? snapshotData.hostname,
      symbols: collectSnapshotSymbols(snapshotData),
    };
  }, [previewSource.snapshotId, snapshotData, snapshotPage]);
  // "Selector matcht niets" (fase 2.11): de CSS tegen het document van dezelfde snapshot,
  // in de browser; komt als waarschuwingen bij de lint van de server.
  const selectorDoc = useMemo(
    () => (snapshotCompletions && snapshotData ? selectorDocument(snapshotData.html) : null),
    [snapshotCompletions, snapshotData],
  );
  const unmatched = useMemo(
    () => (selectorDoc && lintCss !== undefined ? unmatchedSelectors(lintCss, selectorDoc) : null),
    [selectorDoc, lintCss],
  );
  const snapshotName = snapshotCompletions
    ? `${snapshotCompletions.hostname} · ${snapshotCompletions.page}`
    : "";
  // Te laag contrast tussen color en achtergrond in één regel (R17-4).
  const lowContrast = useMemo(
    () => (lintCss !== undefined ? lowContrastRules(lintCss) : []),
    [lintCss],
  );
  const lintResult = useMemo(
    () =>
      withContrastWarnings(
        withSelectorWarnings(lint.data, unmatched, (selector) =>
          t("editor.selectorUnmatched", { selector, snapshot: snapshotName }),
        ),
        lowContrast,
        (item) =>
          t("editor.lowContrast", {
            ratio: item.ratio.toLocaleString(intlLocale(i18n.locale)),
            selector: item.selector,
          }),
      ),
    [lint.data, unmatched, t, snapshotName, lowContrast, i18n.locale],
  );

  const tabs = useEditorStore((state) => state.tabs);
  const openTab = useEditorStore((state) => state.openTab);
  const closeTab = useEditorStore((state) => state.closeTab);
  const layout = useEditorStore((state) => state.layout);
  const setLayout = useEditorStore((state) => state.setLayout);

  const narrow = useMediaQuery("(max-width: 899px)");
  const previewPosition = narrow ? "bottom" : layout.previewPosition;
  const workRef = useRef<HTMLDivElement>(null);
  // Op een telefoon lopen kop en knoppen over meerdere regels; met minstens 1000 px blijft er
  // voor editor en preview elk ~300 px over (de pagina scrolt dan, zoals de versiepagina).
  const [attachFill, fillHeight] = useFillHeight({ bottom: 64, min: narrow ? 1000 : 480 });
  const editorHandle = useRef<CodeEditorHandle | null>(null);
  // `?regel=12` (R5-2, bv. vanuit "Ook in de CSS"): eenmalig naar die regel zodra de editor er is.
  const [searchParams, setSearchParams] = useSearchParams();
  const startLine = Number.parseInt(searchParams.get("regel") ?? "", 10);
  const pendingLine = useRef<number | null>(null);
  const revealPendingLine = useCallback(() => {
    const line = pendingLine.current;
    const handle = editorHandle.current;
    if (!line || !handle) return;
    pendingLine.current = null;
    handle.revealCodePoint(line, 1);
    setSearchParams(
      (current) => {
        const next = new URLSearchParams(current);
        next.delete("regel");
        return next;
      },
      { replace: true },
    );
  }, [setSearchParams]);
  useEffect(() => {
    if (!Number.isFinite(startLine) || startLine < 1) return;
    pendingLine.current = startLine;
    revealPendingLine();
  }, [startLine, revealPendingLine]);
  const [cursor, setCursor] = useState<CursorPosition | null>(null);
  // Live editor: de regel onder de cursor licht op in de preview.
  const highlightSelector = useMemo(() => {
    if (!session || !cursor) return null;
    const rule = ruleAtCursor(session.getSnapshot().css, cursor.line, cursor.column);
    return rule ? previewSelector(rule.selector) : null;
  }, [session, cursor]);
  // Element aangeklikt in de preview: naar zijn regel, of een nieuwe regel onderaan.
  const pickElement = (pick: PickedElement) => {
    const handle = editorHandle.current;
    if (!handle || !session) return;
    const existing = findRule(session.getSnapshot().css, pick.selector);
    if (existing) {
      const css = session.getSnapshot().css;
      handle.reveal(lineOf(css, existing.open) + 1, 3);
      toast(t("editor.pickFound", { selector: pick.selector }));
      return;
    }
    handle.setContent(ruleForPick(pick), "append");
    const css = session.getSnapshot().css;
    const added = findRule(css, pick.selector);
    if (added) handle.reveal(lineOf(css, added.end - 1) - 1, 3);
    toast.ok(t("editor.pickAdded", { selector: pick.selector }));
  };
  const [dragging, setDragging] = useState(false);
  const [publishOpen, setPublishOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  // De conflictdialoog staat open zolang de sessie in conflict is, tot je hem voor díé
  // conflictmelding sluit; een nieuw conflict (of een klik op de statusbalk) opent hem weer.
  const conflict = useSessionValue(session, selectConflict, null);
  const [dismissedConflict, setDismissedConflict] = useState<SaveState | null>(null);
  const [overlayExplorerFor, setOverlayExplorerFor] = useState<string | null>(null);
  const conflictOpen = conflict !== null && conflict !== dismissedConflict;

  useShellCommand(theme?.slug ? `cssthema edit ${theme.slug}` : null);
  useDocumentTitle(theme?.name ? `${theme.name} · ${t("editor.title")}` : t("editor.title"));

  // Tab openen of bijwerken (naam/slug) zodra het thema geladen is. Tabs die boven het
  // maximum wegvallen, ruimen we op zoals bij sluiten; een tab met onbewaarde wijzigingen blijft
  // (review FE-9).
  const tabName = theme?.name;
  const tabSlug = theme?.slug;
  useEffect(() => {
    if (!tabName || !tabSlug) return;
    const dropped = openTab({ id: themeId, name: tabName, slug: tabSlug }, themeId, hasUnsavedWork);
    for (const id of dropped) releaseTab(id);
  }, [openTab, themeId, tabName, tabSlug]);

  // Wisselen van thema of de pagina verlaten: wachtende wijzigingen meteen opslaan.
  useEffect(() => () => void peekSession(themeId)?.flush(), [themeId]);

  // Meldingen van de sessie: hersteld uit de buffer, terug online, conflict.
  useEffect(() => {
    if (!session) return;
    return session.onEvent((event) => {
      if (event.type === "restored") toast.mid(translate("editor.restoredFromBuffer"));
      else if (event.type === "synced" && event.afterOffline)
        toast.ok(translate("editor.syncedAfterOffline"));
    });
  }, [session]);

  const openPublish = useCallback(() => {
    if (!session || !theme || theme.deleted_at) return;
    setPublishOpen(true);
    void session.flush();
  }, [session, theme]);

  const togglePreview = useCallback(
    () => setLayout({ previewOpen: !useEditorStore.getState().layout.previewOpen }),
    [setLayout],
  );

  // Ctrl+K / Ctrl+P (D8). De lijst wordt bij het openen gemaakt: de preview geeft haar eigen
  // commando's mee, met de toestand van dat moment.
  const [paletteItems, setPaletteItems] = useState<PaletteItem[] | null>(null);
  const [quickOpen, setQuickOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [colors, setColors] = useState<ThemeColor[] | null>(null);
  const [duplicates, setDuplicates] = useState<DuplicateSelector[] | null>(null);
  const [selectorPlaces, setSelectorPlaces] = useState<SelectorPlace[] | null>(null);
  const [unknown, setUnknown] = useState<UnknownToken[] | null>(null);
  const previewCommands = useRef<(() => PaletteItem[]) | null>(null);
  const editorCommands = useRef<() => PaletteItem[]>(() => []);

  const runShortcut = useCallback(
    (action: EditorShortcut) => {
      // Niet als er al een dialoog openstaat: de browseractie ("Pagina opslaan als") blijft
      // wel tegengehouden, maar een tweede Ctrl+S opent niets nieuws.
      if (document.querySelector("[role=dialog][aria-modal=true]")) return;
      if (action === "publish") openPublish();
      else if (action === "commandPalette") {
        setPaletteItems([...editorCommands.current(), ...(previewCommands.current?.() ?? [])]);
      } else if (action === "quickOpen") setQuickOpen(true);
      else togglePreview();
    },
    [openPublish, togglePreview],
  );

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const action = editorShortcut(event);
      if (!action) return;
      event.preventDefault();
      // Niet doorgeven aan Monaco: die ziet Ctrl+K anders als begin van een akkoord (Ctrl+K …)
      // en slikt de volgende toets in de editor in, bv. het eerste cijfer bij "Ga naar regel".
      event.stopPropagation();
      runShortcut(action);
    };
    window.addEventListener("keydown", onKeyDown, { capture: true });
    return () => window.removeEventListener("keydown", onKeyDown, { capture: true });
  }, [runShortcut]);

  // Een tab die gesloten wordt terwijl hij actief is, ruimen we pas op als de route gewisseld
  // is: de navigatie is een transition, dus de pagina rendert het thema eerst nog een keer.
  // Zou de sessie dan al weg zijn, dan maakte die render er een nieuwe met een oude lock.
  const closingRef = useRef(new Set<string>());
  useEffect(() => {
    const pending = closingRef.current;
    for (const id of pending) {
      if (id === themeId) continue;
      pending.delete(id);
      releaseTab(id);
    }
  }, [themeId]);
  useEffect(() => {
    const pending = closingRef.current;
    return () => {
      for (const id of pending) releaseTab(id);
      pending.clear();
    };
  }, []);

  const handleCloseTab = (id: string) => {
    const next = closeTab(id);
    if (id === themeId) {
      closingRef.current.add(id);
      navigate(next ? `/editor/${next}` : "/themes");
    } else {
      releaseTab(id);
    }
  };

  const onStatusAction = (state: SaveState) => {
    if (state.kind === "conflict") setDismissedConflict(null);
    else if (state.kind === "offline") session?.retryNow();
    // Login verlopen: opnieuw opslaan lukt pas na herladen (de tekst staat in de buffer).
    else if (state.kind === "error" && state.code === AUTH_EXPIRED) window.location.reload();
    else if (state.kind === "error") void session?.flush();
  };

  // De server telt kolommen in codepunten; de editor rekent zelf om naar UTF-16 (emoji e.d.).
  const selectIssue = (issue: LintIssue) =>
    editorHandle.current?.revealCodePoint(issue.line, issue.column);

  const download = (format: "css" | "bundle" | "userstyle") => {
    if (!theme) return;
    const extension = { css: ".css", bundle: ".cssthema.zip", userstyle: ".user.css" }[format];
    exportTheme.mutate(
      { themeId: theme.id, format, fallbackName: `${theme.slug}${extension}` },
      { onError: (error) => toast.err(errorText(error, i18n)) },
    );
  };

  const downloadDraft = () => {
    if (!theme || !session) return;
    const blob = new Blob([session.getSnapshot().css], { type: "text/css;charset=utf-8" });
    saveBlob(blob, `${theme.slug}.draft.css`);
  };

  const copyLink = async () => {
    if (!theme) return;
    if (await copyText(linkTag(theme.public_url))) toast.ok(t("editor.linkTagCopied"));
    else toast.err(t("editor.urlCopyFailed"));
  };

  const copyUrl = async () => {
    if (!theme) return;
    // copyText valt over http op een LAN-adres terug op execCommand (geen navigator.clipboard).
    if (await copyText(theme.public_url)) toast.ok(t("editor.urlCopied"));
    else toast.err(t("editor.urlCopyFailed"));
  };

  useLayoutEffect(() => {
    editorCommands.current = () => {
      if (!theme) return [];
      const editable = Boolean(session) && !theme.deleted_at;
      const { layout: current } = useEditorStore.getState();
      return [
        {
          id: "publish",
          label: t("editor.publish"),
          hint: "Ctrl+S",
          disabled: !editable,
          run: openPublish,
        },
        {
          id: "format",
          label: t("editor.format"),
          hint: "Shift+Alt+F",
          keywords: "format prettify opmaak inspringen",
          disabled: !editable,
          run: () => editorHandle.current?.format(),
        },
        {
          id: "word-wrap",
          label: current.wordWrap ? t("editor.wordWrapOff") : t("editor.wordWrapOn"),
          hint: "Alt+Z",
          keywords: "wrap terugloop regels lang",
          run: () => setLayout({ wordWrap: !current.wordWrap }),
        },
        {
          id: "font-bigger",
          label: t("editor.fontBigger", { size: nextFontSize(current.fontSize, "bigger") }),
          keywords: "lettergrootte groter zoom tekst font",
          run: () => setLayout({ fontSize: nextFontSize(current.fontSize, "bigger") }),
        },
        {
          id: "font-smaller",
          label: t("editor.fontSmaller", { size: nextFontSize(current.fontSize, "smaller") }),
          keywords: "lettergrootte kleiner zoom tekst font",
          run: () => setLayout({ fontSize: nextFontSize(current.fontSize, "smaller") }),
        },
        {
          id: "font-reset",
          label: t("editor.fontReset"),
          keywords: "lettergrootte standaard zoom tekst font",
          run: () => setLayout({ fontSize: nextFontSize(current.fontSize, "reset") }),
        },
        {
          id: "minimap",
          label: current.minimap ? t("editor.minimapOff") : t("editor.minimapOn"),
          keywords: "minimap overzicht kaart rechts",
          run: () => setLayout({ minimap: !current.minimap }),
        },
        {
          id: "go-to-line",
          label: t("editor.goToLine"),
          hint: "Ctrl+G",
          keywords: "regel lijn line nummer",
          // Pas na het sluiten van het palet: dat geeft de focus terug aan Monaco en zou het
          // "Ga naar regel"-venster meteen weer sluiten.
          run: () => window.setTimeout(() => editorHandle.current?.goToLine(), 50),
        },
        {
          id: "copy-css",
          label: t("editor.copyCss"),
          keywords: "kopieer kopiëren klembord css alles draft",
          run: () => {
            const css = session?.getSnapshot().css ?? "";
            void copyText(css).then((ok) =>
              ok
                ? toast.ok(i18n.tc("editor.copyCssDone", css.split("\n").length))
                : toast.err(t("editor.copyCssFailed")),
            );
          },
        },
        {
          id: "copy-selector",
          label: t("editor.copySelector"),
          keywords: "kopieer kopiëren klembord selector regel cursor",
          run: () => {
            // R14-3: de selector van de stijlregel onder de cursor.
            const css = session?.getSnapshot().css ?? "";
            const rule = cursor ? ruleAtCursor(css, cursor.line, cursor.column) : null;
            if (!rule) {
              toast.err(t("editor.copySelectorNone"));
              return;
            }
            void copyText(rule.selector).then((ok) =>
              ok
                ? toast.ok(t("editor.copySelectorDone", { selector: rule.selector }))
                : toast.err(t("editor.copyCssFailed")),
            );
          },
        },
        {
          id: "copy-palette-css",
          label: t("editor.copyPaletteCss"),
          keywords: "palet tokens root variabelen kopiëren klembord ct",
          run: () => {
            // R15-7: de tokens van het gekoppelde palet (of de standaard) als `:root { … }`.
            const css = paletteRootCss(palette?.tokens ?? DEFAULT_TOKENS);
            void copyText(css).then((ok) =>
              ok
                ? toast.ok(
                    palette
                      ? t("editor.copyPaletteCssDone", { name: palette.name })
                      : t("editor.copyPaletteCssDefault"),
                  )
                : toast.err(t("editor.copyCssFailed")),
            );
          },
        },
        {
          id: "colors-to-tokens",
          label: t("editor.colorsToTokens"),
          keywords: "kleuren palet tokens var ct vervangen vaste hex",
          run: () => {
            // R16-4: vaste kleuren die exact een token van het palet zijn → var(--ct-…).
            if (!session || !editable) return;
            if (!palette) {
              toast.err(t("editor.colorsToTokensNoPalette"));
              return;
            }
            const result = colorsToTokens(
              session.getSnapshot().css,
              orderedTokens(palette.tokens),
            );
            if (result.count === 0) {
              toast(t("editor.colorsToTokensNone", { name: palette.name }));
              return;
            }
            editorHandle.current?.setContent(result.css, "replace");
            toast.ok(
              i18n.tc("editor.colorsToTokensDone", result.count, {
                tokens: result.tokens.map((name) => `--ct-${name}`).join(", "),
              }),
            );
          },
        },
        {
          id: "remove-empty-rules",
          label: t("editor.emptyRules"),
          keywords: "leeg lege regels opruimen schoonmaken verwijderen",
          run: () => {
            if (!session || !editable) return;
            const result = removeEmptyRules(session.getSnapshot().css);
            if (result.removed === 0) {
              toast(t("editor.emptyRulesNone"));
              return;
            }
            editorHandle.current?.setContent(result.css, "replace");
            toast.ok(i18n.tc("editor.emptyRulesDone", result.removed));
          },
        },
        {
          id: "toggle-comment",
          label: t("editor.toggleComment"),
          hint: "Ctrl+/",
          keywords: "commentaar comment uitzetten regel selectie",
          // Na het sluiten van het palet: dan heeft Monaco de selectie en de focus terug.
          run: () => window.setTimeout(() => editorHandle.current?.toggleComment(), 50),
        },
        {
          id: "theme-colors",
          label: t("editor.colorsCmd"),
          keywords: "kleuren kleur colors palet hex rgb hsl",
          run: () => setColors(themeColors(session?.getSnapshot().css ?? "")),
        },
        {
          id: "go-to-selector",
          label: t("editor.goToSelector"),
          keywords: "naar selector regel springen zoeken outline overzicht",
          run: () => setSelectorPlaces(selectorList(session?.getSnapshot().css ?? "")),
        },
        {
          id: "duplicate-selectors",
          label: t("editor.duplicatesTitle"),
          keywords: "dubbel duplicaat selector herhaald opruimen",
          run: () => setDuplicates(duplicateSelectors(session?.getSnapshot().css ?? "")),
        },
        {
          id: "unknown-tokens",
          label: t("editor.unknownTokensTitle"),
          keywords: "palet token variabele ct onbekend tikfout var",
          run: () =>
            setUnknown(
              unknownTokens(session?.getSnapshot().css ?? "", Object.keys(palette?.tokens ?? {})),
            ),
        },
        {
          id: "quick-open",
          label: t("editor.quickOpenTitle"),
          hint: "Ctrl+P",
          keywords: "thema openen",
          run: () => setQuickOpen(true),
        },
        {
          id: "toggle-preview",
          label: current.previewOpen ? t("editor.cmdHidePreview") : t("editor.cmdShowPreview"),
          hint: "Ctrl+\\",
          run: togglePreview,
        },
        {
          id: "shortcuts",
          label: t("editor.shortcuts"),
          keywords: "sneltoetsen toetsen keyboard help",
          run: () => setShortcutsOpen(true),
        },
        {
          id: "toggle-problems",
          label: current.problemsOpen ? t("editor.cmdHideProblems") : t("editor.cmdShowProblems"),
          keywords: "lint fouten waarschuwingen",
          run: () => setLayout({ problemsOpen: !useEditorStore.getState().layout.problemsOpen }),
        },
        {
          id: "toggle-explorer",
          label: t("editor.toggleExplorer"),
          run: () => {
            if (narrow) setOverlayExplorerFor((open) => (open === themeId ? null : themeId));
            else setLayout({ explorerOpen: !useEditorStore.getState().layout.explorerOpen });
          },
        },
        {
          id: "diff",
          label: t("editor.diff"),
          keywords: "verschil live draft",
          run: () => void navigate(`/editor/${theme.id}/versions?from=live&to=draft`),
        },
        {
          id: "versions",
          label: t("editor.versions"),
          keywords: "geschiedenis rollback",
          run: () => void navigate(`/editor/${theme.id}/versions`),
        },
        {
          id: "settings",
          label: t("editor.settings"),
          disabled: !editable,
          run: () => setSettingsOpen(true),
        },
        {
          id: "download-draft",
          label: t("editor.downloadDraft"),
          disabled: !session,
          run: downloadDraft,
        },
      ];
    };
  });

  // --- weergave ---------------------------------------------------------------------------------

  if (themeQuery.isError || draftQuery.isError) {
    const error = themeQuery.error ?? draftQuery.error;
    const notFound = error?.status === 404;
    return (
      <div className="py-2">
        <EditorTabs tabs={tabs} activeId={themeId} onClose={handleCloseTab} />
        <Callout
          tone="err"
          title={notFound ? t("editor.notFoundTitle") : t("editor.loadFailedTitle")}
          actions={
            <>
              <ButtonLink to="/themes" size="sm">
                {t("editor.backToThemes")}
              </ButtonLink>
              {notFound ? (
                <Button variant="alt" size="sm" onClick={() => handleCloseTab(themeId)}>
                  {t("editor.closeTab")}
                </Button>
              ) : (
                <Button
                  variant="alt"
                  size="sm"
                  onClick={() => {
                    void themeQuery.refetch();
                    void draftQuery.refetch();
                  }}
                >
                  {t("editor.retry")}
                </Button>
              )}
            </>
          }
        >
          {notFound ? t("editor.notFoundText") : errorText(error, i18n)}
        </Callout>
      </div>
    );
  }

  if (!theme) return <Loading />;

  const readOnly = Boolean(theme.deleted_at);
  const tags = themeStatusTags(theme);
  // Smal scherm: de verkenner is een overlay, standaard dicht en per thema (sluit bij navigeren).
  const explorerVisible = narrow ? overlayExplorerFor === themeId : layout.explorerOpen;
  const setExplorerVisible = (open: boolean) => {
    if (narrow) setOverlayExplorerFor(open ? themeId : null);
    else setLayout({ explorerOpen: open });
  };
  const previewVisible = layout.previewOpen;

  const workSize = () => {
    const el = workRef.current;
    if (!el) return 1;
    return Math.max(1, previewPosition === "right" ? el.clientWidth : el.clientHeight);
  };

  return (
    <div ref={attachFill} className="flex min-w-0 flex-col" style={{ height: fillHeight }}>
      <div className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-2">
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-2">
          <Link to="/themes" className="text-[13px] text-muted no-underline hover:text-white">
            {t("editor.breadcrumbThemes")}
          </Link>
          <span aria-hidden className="text-dim">
            ▸
          </span>
          <CardTitle className="text-[19px]">{theme.name}</CardTitle>
          <span className="text-[12.5px] text-dim">{theme.slug}.css</span>
        </div>
        <ul
          className="m-0 flex list-none flex-wrap gap-1.5 p-0"
          aria-label={t("editor.statusTags")}
        >
          {tags.map((tag) => (
            <li key={tag.key}>
              <Tag tone={tag.tone}>{t(tag.key, tag.params)}</Tag>
            </li>
          ))}
        </ul>
        <div className="ml-auto flex flex-wrap items-center gap-1.5">
          <Button
            variant="mini"
            aria-pressed={explorerVisible}
            aria-controls={explorerId}
            onClick={() => setExplorerVisible(!explorerVisible)}
            title={t("editor.toggleExplorer")}
          >
            <span aria-hidden>☰</span> {t("editor.explorerTitleShort")}
          </Button>
          <Button
            variant="mini"
            aria-pressed={previewVisible}
            aria-controls={previewId}
            onClick={togglePreview}
            title={`${t("editor.togglePreview")} (Ctrl+\\)`}
          >
            <span aria-hidden>◨</span> {t("editor.previewTitleShort")}
          </Button>
          <ButtonLink
            to={`/editor/${theme.id}/versions?from=live&to=draft`}
            variant="alt"
            size="sm"
            title={t("editor.diffHint")}
          >
            {t("editor.diff")}
          </ButtonLink>
          <ButtonLink to={`/editor/${theme.id}/versions`} variant="alt" size="sm">
            {t("editor.versions")}
          </ButtonLink>
          <Button
            variant="alt"
            size="sm"
            onClick={() => setShortcutsOpen(true)}
            aria-label={t("editor.shortcuts")}
            title={t("editor.shortcuts")}
          >
            ?
          </Button>
          <Button
            variant="alt"
            size="sm"
            onClick={() => editorHandle.current?.format()}
            disabled={!session || readOnly}
            title={t("editor.formatHint")}
          >
            <span aria-hidden>{"{ }"}</span> {t("editor.format")}
          </Button>
          <Button
            variant="alt"
            size="sm"
            onClick={() => setSettingsOpen(true)}
            disabled={!session || readOnly}
            title={t("editor.settingsHint")}
          >
            {t("editor.settings")}
          </Button>
          <MenuButton
            label={<span aria-hidden>⤓</span>}
            ariaLabel={t("editor.downloadMenu")}
            title={t("editor.downloadMenu")}
            items={[
              {
                id: "live",
                label: t("editor.downloadLive"),
                hint: theme.published_version
                  ? t("editor.downloadLiveHint", { n: theme.published_version.version_number })
                  : t("editor.downloadLiveNone"),
                disabled: !theme.published_version,
                onSelect: () => download("css"),
              },
              {
                id: "draft",
                label: t("editor.downloadDraft"),
                hint: t("editor.downloadDraftHint"),
                disabled: !session,
                onSelect: downloadDraft,
              },
              {
                id: "bundle",
                label: t("editor.downloadBundle"),
                hint: t("editor.downloadBundleHint"),
                onSelect: () => download("bundle"),
              },
              {
                id: "userstyle",
                label: t("editor.downloadUserstyle"),
                hint: !theme.published_version
                  ? t("editor.downloadLiveNone")
                  : theme.service_id
                    ? t("editor.downloadUserstyleHint")
                    : t("editor.downloadUserstyleNoService"),
                disabled: !theme.published_version || !theme.service_id,
                onSelect: () => download("userstyle"),
              },
              {
                id: "url",
                label: t("editor.copyUrl"),
                hint: theme.public_url,
                onSelect: () => void copyUrl(),
              },
              {
                id: "link-tag",
                label: t("editor.copyLinkTag"),
                hint: t("editor.copyLinkTagHint"),
                onSelect: () => void copyLink(),
              },
            ]}
          />
          <Button
            size="sm"
            onClick={openPublish}
            disabled={!session || readOnly}
            title={`${t("editor.publish")} (Ctrl+S)`}
            aria-keyshortcuts="Control+S Meta+S"
          >
            {t("editor.publish")}
          </Button>
        </div>
      </div>

      {readOnly && (
        <Callout tone="err" className="mb-2">
          {t("editor.deletedReadOnly")}
        </Callout>
      )}
      {theme.shadowed_by_file && (
        <Callout tone="mid" className="mb-2">
          {t("editor.shadowedText", { slug: theme.slug })}
        </Callout>
      )}
      {theme.slug === GENERAL_THEME && moduleHosts ? (
        <Callout tone="mid" className="mb-2" title={t("editor.algemeenModulesTitle")}>
          {i18n.tc("editor.algemeenModulesText", moduleHosts)}
        </Callout>
      ) : null}

      <EditorTabs tabs={tabs} activeId={themeId} onClose={handleCloseTab} />

      <div
        data-dragging={dragging}
        className={cn(
          "relative flex min-h-0 flex-1 overflow-hidden rounded-b-[10px] rounded-tr-[10px] border border-line-strong bg-black/25",
          "data-[dragging=true]:select-none [&[data-dragging=true]_iframe]:pointer-events-none",
        )}
      >
        {explorerVisible && (
          <>
            <div
              className={cn(
                "min-h-0 flex-none",
                narrow &&
                  "absolute inset-y-0 left-0 z-20 w-[min(86%,300px)] border-r border-line-strong bg-[#121212] shadow-card",
              )}
              style={narrow ? undefined : { width: layout.explorerWidth }}
              onKeyDown={
                narrow
                  ? (event) => {
                      if (event.key === "Escape") setExplorerVisible(false);
                    }
                  : undefined
              }
            >
              <Explorer
                id={explorerId}
                currentTheme={theme}
                palette={palette}
                onInsert={(text) => editorHandle.current?.insert(text)}
                onClose={() => setExplorerVisible(false)}
              />
            </div>
            {!narrow && (
              <Splitter
                orientation="vertical"
                value={layout.explorerWidth}
                min={EXPLORER_WIDTH.min}
                max={EXPLORER_WIDTH.max}
                step={16}
                fromDelta={(start, delta) => start + delta}
                onChange={(explorerWidth) => setLayout({ explorerWidth })}
                onReset={() => setLayout({ explorerWidth: EXPLORER_WIDTH.default })}
                onDraggingChange={setDragging}
                label={t("editor.resizeExplorer")}
                controls={explorerId}
                valueText={`${layout.explorerWidth} px`}
              />
            )}
          </>
        )}

        <div
          ref={workRef}
          className={cn("flex min-h-0 min-w-0 flex-1", previewPosition === "bottom" && "flex-col")}
        >
          <div
            id={editorPanelId}
            className="flex min-h-0 min-w-0 flex-col"
            style={{ flex: previewVisible ? `${1 - layout.previewSize} 1 0` : "1 1 0" }}
          >
            <div className="relative min-h-0 flex-1">
              {!session ? (
                <Loading />
              ) : (
                <ErrorBoundary
                  fallback={(error, reset) => (
                    <Callout
                      tone="err"
                      className="m-3"
                      title={t("editor.monacoFailed")}
                      actions={
                        <Button variant="alt" size="sm" onClick={reset}>
                          {t("editor.retry")}
                        </Button>
                      }
                    >
                      {error.message}
                    </Callout>
                  )}
                >
                  <Suspense fallback={<Loading label={t("editor.monacoLoading")} />}>
                    <CodeEditor
                      themeId={themeId}
                      session={session}
                      palette={palette}
                      snapshot={snapshotCompletions}
                      lint={lintResult}
                      readOnly={readOnly}
                      compact={narrow}
                      ariaLabel={t("editor.editorLabel", { slug: theme.slug })}
                      onCursorChange={setCursor}
                      onReady={(handle) => {
                        editorHandle.current = handle;
                        revealPendingLine();
                      }}
                    />
                  </Suspense>
                </ErrorBoundary>
              )}
            </div>
            {layout.problemsOpen && (
              <ProblemsPanel
                id={problemsId}
                lint={lintResult}
                onSelect={selectIssue}
                onClose={() => setLayout({ problemsOpen: false })}
              />
            )}
          </div>

          {previewVisible && (
            <>
              <Splitter
                orientation={previewPosition === "right" ? "vertical" : "horizontal"}
                value={layout.previewSize}
                min={PREVIEW_SIZE.min}
                max={PREVIEW_SIZE.max}
                step={0.02}
                fromDelta={(start, delta) => start - delta / workSize()}
                reversed
                onChange={(previewSize) => setLayout({ previewSize })}
                onReset={() => setLayout({ previewSize: PREVIEW_SIZE.default })}
                onDraggingChange={setDragging}
                label={t("editor.resizePreview")}
                controls={previewId}
                valueText={`${Math.round(layout.previewSize * 100)} %`}
              />
              <div
                id={previewId}
                className="min-h-0 min-w-0"
                style={{ flex: `${layout.previewSize} 1 0` }}
              >
                <PreviewPane
                  session={session}
                  theme={theme}
                  paletteTokens={palette?.tokens}
                  onShortcut={runShortcut}
                  onTemplate={
                    readOnly
                      ? undefined
                      : (css, mode) => editorHandle.current?.setContent(css, mode)
                  }
                  onPick={readOnly ? undefined : pickElement}
                  highlightSelector={highlightSelector}
                  commandsRef={previewCommands}
                />
              </div>
            </>
          )}
        </div>
      </div>

      <CommandPalette
        open={paletteItems !== null}
        onClose={() => setPaletteItems(null)}
        title={t("editor.paletteTitle")}
        placeholder={t("editor.palettePlaceholder")}
        items={paletteItems ?? []}
        empty={t("editor.paletteEmpty")}
      />
      <QuickOpen open={quickOpen} onClose={() => setQuickOpen(false)} currentId={theme.id} />
      <ShortcutsDialog open={shortcutsOpen} onClose={() => setShortcutsOpen(false)} />
      <UnknownTokensDialog
        tokens={unknown}
        paletteName={palette?.name ?? null}
        onClose={() => setUnknown(null)}
        onPick={(token) => {
          setUnknown(null);
          window.setTimeout(() => editorHandle.current?.reveal(token.line, token.column), 50);
        }}
      />
      <GoToSelectorDialog
        places={selectorPlaces}
        onClose={() => setSelectorPlaces(null)}
        onPick={(place) => {
          setSelectorPlaces(null);
          window.setTimeout(() => editorHandle.current?.reveal(place.line, place.column), 50);
        }}
      />
      <DuplicateSelectorsDialog
        duplicates={duplicates}
        onClose={() => setDuplicates(null)}
        onPick={(place) => {
          setDuplicates(null);
          window.setTimeout(() => editorHandle.current?.reveal(place.line, place.column), 50);
        }}
      />
      <ThemeColorsDialog
        colors={colors}
        onClose={() => setColors(null)}
        onPick={(color) => {
          setColors(null);
          // Na het sluiten: de dialoog geeft de focus terug en zou de sprong anders overschrijven.
          window.setTimeout(() => editorHandle.current?.reveal(color.line, color.column), 50);
        }}
        readOnly={readOnly}
        onReplace={(color, to) => {
          if (!session) return;
          const result = replaceColor(session.getSnapshot().css, color.value, to);
          if (result.count === 0) return;
          editorHandle.current?.setContent(result.css, "replace");
          setColors(themeColors(result.css));
          toast.ok(t("editor.colorsReplaced", { from: color.value, to, count: result.count }));
        }}
      />

      <StatusBar
        session={session}
        lint={lintResult}
        lintPending={lint.isFetching}
        cursor={cursor}
        paletteName={palette?.name ?? null}
        usage={usage}
        problemsOpen={layout.problemsOpen}
        problemsId={problemsId}
        onToggleProblems={() => setLayout({ problemsOpen: !layout.problemsOpen })}
        onStatusAction={onStatusAction}
        onNextImportant={() => {
          const css = session?.getSnapshot().css ?? "";
          const next = nextImportant(importantPositions(css), cursor);
          if (next) editorHandle.current?.reveal(next.line, next.column);
        }}
        liveVersion={theme.published_version ?? null}
        onOpenVersions={() => void navigate(`/editor/${theme.id}/versions`)}
      />

      {session && (
        <>
          <PublishDialog
            open={publishOpen}
            onClose={() => setPublishOpen(false)}
            theme={theme}
            session={session}
          />
          <ThemeSettingsDialog
            open={settingsOpen}
            onClose={() => setSettingsOpen(false)}
            theme={theme}
            session={session}
          />
          <ConflictDialog
            open={conflictOpen}
            onClose={() => setDismissedConflict(conflict)}
            session={session}
            slug={theme.slug}
          />
        </>
      )}
    </div>
  );
}
