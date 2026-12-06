import { type RefObject, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { isApiError } from "@/api/client";
import { usePluginOn } from "@/api/queries/plugins";
import { usePreviewStack, useVersion } from "@/api/queries/editor";
import { useRefetchSnapshot } from "@/api/queries/services";
import { useUpdateTheme } from "@/api/queries/themes";
import type { PreviewStack, Theme } from "@/api/types";
import { Button, Callout, Dialog, Input, Loading, Select, toast } from "@/components/ui";
import { ChangesDialog, type ChangesTarget } from "@/features/services/components/ChangesDialog";
import { PageUpload } from "@/features/services/components/PageUpload";
import { UrlImport } from "@/features/services/components/UrlImport";
import { errorText } from "@/features/themes/lib/errors";
import { formatDateTime, formatRelativeTime } from "@/features/themes/lib/format";
import { type I18n, useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import type { DraftSession } from "../autosave/draft-session";
import type { PaletteItem } from "../components/CommandPalette";
import type { PickedElement } from "../lib/rule-at-cursor";
import type { EditorShortcut } from "../lib/shortcuts";
import { paletteCss } from "../palette";
import {
  clamp,
  useEditorStore,
  VIEWPORT_LIMITS,
  VIEWPORTS,
  type ViewportPreset,
  viewportSize,
} from "../store";
import { useMeta } from "@/features/themes/hooks/use-meta";
import { AiProposalDialog } from "./AiProposalDialog";
import { AnalysisDialog } from "./AnalysisDialog";
import { ContrastDialog, type ContrastResult } from "./ContrastDialog";
import { PreviewChannel } from "./channel";
import { previewFrameHeight, previewScale } from "./scale";
import { formatBytes } from "../lib/format";
import { demoBodyHtml } from "./demo-page";
import { demoTexts } from "./demo-texts";
import { PreviewError, previewErrorText } from "./errors";
import { buildSnapshotDocument, type SnapshotStack } from "./snapshot-document";
import {
  changedSincePublish,
  otherVersion,
  DEMO_SOURCE,
  type PreviewSourceTheme,
  type SnapshotOption,
} from "./source";
import { buildPreviewDocument } from "./srcdoc";
import { templateFromDocument } from "../template/render";
import { useBridge } from "./use-bridge";
import { type PreviewSource, usePreviewSource } from "./use-preview-source";

const PRESETS: readonly ViewportPreset[] = ["desktop", "tablet", "mobile", "custom"];
/** Ruimte tussen draft en gepubliceerd naast elkaar, en voor hun bijschrift. */
const COMPARE_GAP = 12;
const CAPTION_HEIGHT = 22;

/** Het thema zoals de preview het nodig heeft; de rest alleen voor koppelen en vergelijken. */
export type PreviewPaneTheme = PreviewSourceTheme &
  Partial<Pick<Theme, "published_version" | "deleted_at">>;

export interface PreviewPaneProps {
  session: DraftSession | undefined;
  /** Tokens van het palet van het thema (`--ct-*` in de preview), of `null`. */
  paletteTokens: Readonly<Record<string, string>> | null | undefined;
  /** Ctrl/⌘+S of Ctrl+\ terwijl de preview de focus heeft (de iframe stuurt ze door). */
  onShortcut?: (action: EditorShortcut) => void;
  /**
   * Het thema: bepaalt de bron (demo-pagina of een snapshot van de app, zie `source.ts`) en
   * waar de keuze onthouden wordt. Zonder thema alleen de demo-pagina, zonder keuzelijst.
   */
  theme?: PreviewPaneTheme | null;
  /**
   * "CSS-template maken": de CSS die uit de pagina in de preview gemaakt is, vervangt de inhoud
   * van de editor of komt eronder. Zonder deze functie geen knop.
   */
  onTemplate?: (css: string, mode: "replace" | "append") => void;
  /**
   * Live editor: een element in de preview aangeklikt met de elementkiezer. Zonder deze functie
   * geen knop "Element kiezen".
   */
  onPick?: (pick: PickedElement) => void;
  /** De selector van de regel onder de cursor: licht kort op in de preview (`null`: niets). */
  highlightSelector?: string | null;
  /** De commando's van de preview voor het Ctrl+K-palet (de editor vraagt ze bij het openen). */
  commandsRef?: RefObject<(() => PaletteItem[]) | null>;
  className?: string;
}

type TemplateState =
  | { status: "idle" }
  | { status: "busy" }
  | { status: "choose"; css: string }
  | { status: "error"; message: string };

/** Tekst van een snapshot in de keuzelijst (de dienst staat in de `optgroup`). */
function snapshotLabel(snapshot: SnapshotOption): string {
  return snapshot.title && snapshot.title !== snapshot.page
    ? `${snapshot.page} · ${snapshot.title}`
    : snapshot.page;
}

/** De stapel zoals de srcdoc hem nodig heeft (onderdelen die niet gevonden zijn, vallen weg). */
function snapshotStack(stack: PreviewStack): SnapshotStack {
  const found = (parts: PreviewStack["before"]) =>
    parts.flatMap((part) => (part.css === null ? [] : [{ name: part.name, css: part.css }]));
  return { before: found(stack.before), after: found(stack.after) };
}

/** Foutmelding bij het laden van een snapshot-document. */
function snapshotErrorText(error: unknown, i18n: I18n): string {
  if (isApiError(error) && error.status === 404) return i18n.t("editor.snapshotNotFound");
  return errorText(error, i18n);
}

/**
 * Live preview (F-ED-06/07a/08): de demo-pagina of een vastgelegde pagina van de app (snapshot)
 * in een sandboxed iframe met het palet als `:root`-variabelen en de CSS uit de editor,
 * bijgewerkt per animatieframe. De viewport is instelbaar (desktop/tablet/mobiel/eigen maat) en
 * wordt geschaald tot hij in het paneel past.
 */
export function PreviewPane({
  session,
  paletteTokens,
  onShortcut,
  theme,
  onTemplate,
  onPick,
  highlightSelector = null,
  commandsRef,
  className,
}: PreviewPaneProps) {
  const i18n = useI18n();
  const { t, tc, locale } = i18n;
  const source = usePreviewSource(theme);
  const layout = useEditorStore((state) => state.layout);
  const setLayout = useEditorStore((state) => state.setLayout);
  const { state: bridgeState, retry } = useBridge();
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const channelRef = useRef<PreviewChannel | null>(null);
  const [frameKey, setFrameKey] = useState(0);
  const [uploadOpen, setUploadOpen] = useState(false);
  const [analysisOpen, setAnalysisOpen] = useState(false);
  const [changes, setChanges] = useState<ChangesTarget | null>(null);
  const [aiOpen, setAiOpen] = useState(false);
  const aiPluginOn = usePluginOn("ai");
  const contrastOn = usePluginOn("contrastcheck");
  const [contrast, setContrast] = useState<ContrastResult | null>(null);
  const aiEnabled = useMeta().data?.ai_enabled === true && aiPluginOn;
  // Draft en gepubliceerde versie naast elkaar, op dezelfde pagina.
  const [compare, setCompare] = useState(false);
  // Voor/na (D8): de pagina even zonder het thema (het palet blijft, dat stijlt zelf niets).
  const [bare, setBare] = useState(false);
  // Het publiceervenster vraagt "naast elkaar bekijken" via de store.
  const compareRequest = useEditorStore((state) => state.compareRequest);
  const seenCompareRequest = useRef(compareRequest);
  useEffect(() => {
    if (compareRequest === seenCompareRequest.current) return;
    seenCompareRequest.current = compareRequest;
    setBare(false);
    setCompare(true);
  }, [compareRequest]);
  const publishedNumber = theme?.published_version?.version_number ?? null;
  const published = useVersion(compare ? theme?.id : null, publishedNumber);
  const updateTheme = useUpdateTheme();
  const [template, setTemplate] = useState<TemplateState>({ status: "idle" });
  const [available, setAvailable] = useState(0);
  const [availableHeight, setAvailableHeight] = useState(0);

  // Het document van de gekozen snapshot (alleen als het bij die snapshot hoort).
  const snapshotDocument =
    source.snapshotId && source.document.data?.id === source.snapshotId
      ? source.document.data
      : null;
  // De rest van wat de host krijgt (bv. alg-kern en de modules), vóór en na de live draft. Laadt
  // samen met het document; lukt het niet, dan de snapshot zonder stapel (met een melding).
  const stackHost = source.snapshotId
    ? (source.selected?.group.hostname ?? snapshotDocument?.hostname ?? null)
    : null;
  const stackQuery = usePreviewStack(stackHost, theme?.slug);
  const stack = stackHost && stackQuery.data ? stackQuery.data : null;
  const stackPending = stackHost !== null && Boolean(theme) && stackQuery.isPending;
  const docStack = useMemo(() => (stack ? snapshotStack(stack) : null), [stack]);
  const frameTitle = snapshotDocument
    ? t("editor.previewFrameTitleSnapshot", {
        name: source.selected
          ? `${snapshotDocument.hostname} · ${source.selected.snapshot.page}`
          : snapshotDocument.hostname,
      })
    : t("editor.previewFrameTitle");

  const built = useMemo((): { doc: string } | { error: unknown } | null => {
    if (bridgeState.status !== "ready" || source.value === null) return null;
    try {
      if (source.snapshotId) {
        if (!snapshotDocument || stackPending) return null;
        return {
          doc: buildSnapshotDocument({
            bridgeSource: bridgeState.bridge.source,
            bridgeHash: bridgeState.bridge.hash,
            // Vast per document: de dienstenlijst die later binnenkomt, herlaadt de iframe niet.
            title: snapshotDocument.title ?? snapshotDocument.hostname,
            html: snapshotDocument.html,
            stylesheets: snapshotDocument.stylesheets,
            stack: docStack,
          }),
        };
      }
      return {
        doc: buildPreviewDocument({
          bridgeSource: bridgeState.bridge.source,
          bridgeHash: bridgeState.bridge.hash,
          lang: locale,
          title: t("editor.previewFrameTitle"),
          bodyHtml: demoBodyHtml(demoTexts(t)),
        }),
      };
    } catch (error) {
      return { error };
    }
  }, [
    bridgeState,
    locale,
    t,
    source.value,
    source.snapshotId,
    snapshotDocument,
    stackPending,
    docStack,
  ]);
  const srcdoc = built && "doc" in built ? built.doc : null;

  // Het template komt uit de pagina zelf: een snapshot zonder de stapel van de host (die zou de
  // kleuren van het huidige thema geven), de demo-pagina zoals hij is.
  const makeTemplate = async () => {
    if (bridgeState.status !== "ready" || !srcdoc) return;
    setTemplate({ status: "busy" });
    try {
      const doc = snapshotDocument
        ? buildSnapshotDocument({
            bridgeSource: bridgeState.bridge.source,
            bridgeHash: bridgeState.bridge.hash,
            title: snapshotDocument.title ?? snapshotDocument.hostname,
            html: snapshotDocument.html,
            stylesheets: snapshotDocument.stylesheets,
            stack: null,
          })
        : srcdoc;
      const name = snapshotDocument
        ? source.selected
          ? `${snapshotDocument.hostname} · ${snapshotLabel(source.selected.snapshot)}`
          : snapshotDocument.hostname
        : t("editor.previewSourceDemo");
      const css = await templateFromDocument(doc, name);
      const current = session?.getSnapshot().css ?? "";
      if (current.trim()) setTemplate({ status: "choose", css });
      else {
        onTemplate?.(css, "replace");
        setTemplate({ status: "idle" });
      }
    } catch (error) {
      setTemplate({
        status: "error",
        message: error instanceof Error ? error.message : String(error),
      });
    }
  };
  const buildError = built && "error" in built ? built.error : null;
  const failure =
    bridgeState.status === "error"
      ? previewErrorText(bridgeState.error, t)
      : buildError !== null
        ? previewErrorText(buildError, t)
        : null;
  // Een snapshot die niet lukt (te groot): terug naar de demo helpt, opnieuw proberen niet.
  const snapshotFailed =
    source.snapshotId !== null &&
    buildError instanceof PreviewError &&
    buildError.code === "snapshotTooLarge";
  const documentError = source.snapshotId && source.document.isError ? source.document.error : null;
  const sourceLoading =
    bridgeState.status !== "loading" &&
    (source.value === null ||
      (source.snapshotId !== null && (source.document.isPending || stackPending)));
  const stackError = source.snapshotId && stackHost && stackQuery.isError ? stackQuery.error : null;

  // Welk document de iframe toont; "klaar" geldt per document (verbergt de ongestijlde flits).
  const documentKey = `${frameKey}:${locale}:${bridgeState.status}:${source.value ?? ""}`;
  const documentKeyRef = useRef(documentKey);
  const [appliedKey, setAppliedKey] = useState<string | null>(null);
  // De bridge weigerde de CSS (te groot): melding tonen en de iframe toch zichtbaar maken.
  const [tooLarge, setTooLarge] = useState<{ key: string; max: number | null } | null>(null);
  const tooLargeMax = tooLarge?.key === documentKey ? tooLarge : null;
  const ready = appliedKey === documentKey || tooLargeMax !== null;

  const onShortcutRef = useRef(onShortcut);
  const onPickRef = useRef(onPick);
  useLayoutEffect(() => {
    onShortcutRef.current = onShortcut;
    onPickRef.current = onPick;
  });
  // Aan voor één document: een nieuw document (herladen, andere snapshot) zet de kiezer uit.
  const [inspectingKey, setInspectingKey] = useState<string | null>(null);
  const [matches, setMatches] = useState<{ selector: string; count: number } | null>(null);

  useEffect(() => {
    const channel = new PreviewChannel({
      getTarget: () => iframeRef.current?.contentWindow ?? null,
      onApplied: () => {
        setAppliedKey(documentKeyRef.current);
        setTooLarge(null);
      },
      onTooLarge: (_kind, max) => setTooLarge({ key: documentKeyRef.current, max }),
      onShortcut: (action) => onShortcutRef.current?.(action),
      onPicked: (pick) => onPickRef.current?.(pick),
      onInspectEnd: () => setInspectingKey(null),
      onHighlighted: (selector, count) => setMatches({ selector, count }),
      onContrast: (checked, low) => setContrast({ checked, low }),
    });
    channelRef.current = channel;
    const onMessage = (event: MessageEvent) => channel.handleMessage(event);
    window.addEventListener("message", onMessage);
    return () => {
      window.removeEventListener("message", onMessage);
      channel.dispose();
      channelRef.current = null;
    };
  }, []);

  // Nieuw document (andere taal, herladen): wachten op `ready` van de bridge.
  useLayoutEffect(() => {
    documentKeyRef.current = documentKey;
    channelRef.current?.reset();
  }, [documentKey, srcdoc]);

  // Live editor: de regel onder de cursor kort oplichten (pas als de bridge klaar is).
  useEffect(() => {
    if (!ready) return;
    channelRef.current?.highlight(highlightSelector);
  }, [highlightSelector, ready]);

  const inspecting = inspectingKey !== null && inspectingKey === documentKey;
  const toggleInspect = () => {
    const next = !inspecting;
    setInspectingKey(next ? documentKey : null);
    channelRef.current?.setInspect(next);
  };
  const matchCount = matches && matches.selector === highlightSelector ? matches.count : null;

  // Ctrl+K: dezelfde knoppen als in de werkbalk, met dezelfde voorwaarden.
  useLayoutEffect(() => {
    if (!commandsRef) return;
    commandsRef.current = () => {
      const items: PaletteItem[] = [
        {
          id: "preview-bare",
          label: bare ? t("editor.bareOff") : t("editor.bareOn"),
          keywords: "voor na before after thema",
          run: () => setBare((value) => !value),
        },
      ];
      if (onPick) {
        items.push({
          id: "preview-pick",
          label: t("editor.pick"),
          keywords: "inspector element selector",
          disabled: !ready,
          run: () => {
            setInspectingKey(documentKey);
            channelRef.current?.setInspect(true);
          },
        });
      }
      if (theme) {
        items.push(
          {
            id: "preview-import",
            label: t("editor.previewUpload"),
            keywords: "url upload snapshot pagina",
            run: () => setUploadOpen(true),
          },
          {
            id: "preview-compare",
            label: t("editor.previewCompare"),
            keywords: "gepubliceerd published",
            run: () => setCompare((value) => !value),
          },
        );
      }
      if (theme && onTemplate) {
        items.push({
          id: "preview-template",
          label: t("editor.template"),
          disabled: !srcdoc || !session || template.status === "busy",
          run: () => void makeTemplate(),
        });
      }
      if (theme && source.snapshotId) {
        items.push({
          id: "preview-analysis",
          label: t("editor.previewAnalysis"),
          keywords: "classes ids componenten",
          run: () => setAnalysisOpen(true),
        });
      }
      if (theme && onTemplate && source.snapshotId && aiEnabled && !theme.deleted_at) {
        items.push({
          id: "preview-ai",
          label: t("editor.aiButton"),
          keywords: "claude ai voorstel",
          run: () => setAiOpen(true),
        });
      }
      return items;
    };
  });

  // CSS rechtstreeks uit de sessie, zonder de component bij elke toets te renderen.
  useEffect(() => {
    const channel = channelRef.current;
    if (!session || !channel) return;
    const send = () => channel.setCss(bare ? "" : session.getSnapshot().css);
    send();
    return session.subscribe(send);
  }, [session, bare]);

  const palette = useMemo(() => paletteCss(paletteTokens), [paletteTokens]);
  useEffect(() => channelRef.current?.setPalette(palette), [palette]);

  useLayoutEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    // p-2: 8 px binnenmarge aan elke kant.
    const measure = () => {
      setAvailable(stage.clientWidth - 16);
      setAvailableHeight(stage.clientHeight - 16);
    };
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(stage);
    return () => observer.disconnect();
  }, []);

  const size = viewportSize(layout);
  const scale = previewScale(
    compare ? Math.max(0, (available - COMPARE_GAP) / 2) : available,
    size.width,
  );
  const percent = Math.round(scale * 100);
  const frameHeight = previewFrameHeight(
    size.height,
    compare ? Math.max(0, availableHeight - CAPTION_HEIGHT) : availableHeight,
    scale,
    layout.viewport !== "custom",
  );

  // De dienst van de gekozen snapshot aan het thema koppelen (`service_id`): de editor kiest
  // dan standaard haar nieuwste snapshot, ook in een andere browser.
  const linkHost = source.selected?.group.hostname ?? null;
  // De vorige versie van deze pagina (na een app-update), of terug naar de huidige.
  const versionSwitch = source.selected
    ? otherVersion(source.selected.group, source.selected.snapshot)
    : null;
  const linkedHere = Boolean(
    theme?.service_id && source.selected && source.selected.group.serviceId === theme.service_id,
  );
  const refetch = useRefetchSnapshot();
  const canRefetch = Boolean(
    theme && session && !theme.deleted_at && source.selected?.snapshot.refetchable,
  );
  const refetchPage = async (): Promise<void> => {
    const target = source.selected;
    if (!target || refetch.isPending) return;
    try {
      const result = await refetch.mutateAsync(target.snapshot.id);
      toast.ok(
        t(result.login_page ? "editor.previewRefetchLogin" : "editor.previewRefetchDone", {
          host: result.hostname,
        }),
      );
    } catch (error) {
      toast.err(errorText(error, i18n));
    }
  };

  const linkService = async (retried = false): Promise<void> => {
    const target = source.selected;
    if (!theme || !session || !target || updateTheme.isPending) return;
    try {
      await session.flush();
      const { data } = await updateTheme.mutateAsync({
        themeId: theme.id,
        lockVersion: session.getSnapshot().lockVersion,
        patch: { service_id: target.group.serviceId },
      });
      session.setLockVersion(data.lock_version);
      toast.ok(t("editor.previewLinkDone", { host: target.group.hostname }));
    } catch (error) {
      if (isApiError(error) && error.status === 412 && !retried && (await session.refreshLock()))
        return linkService(true);
      toast.err(errorText(error, i18n));
    }
  };

  const setCustom = (dimension: "width" | "height", value: number) =>
    setLayout({ customViewport: { ...layout.customViewport, [dimension]: value } });

  return (
    <section
      aria-label={t("editor.previewLabel")}
      className={cn("flex h-full min-h-0 min-w-0 flex-col bg-black/30", className)}
    >
      <div className="flex flex-wrap items-center gap-1.5 border-b border-line px-2.5 py-1.5">
        <span className="mr-1 text-[11px] tracking-[.08em] text-muted uppercase">
          {t("editor.previewTitle")}
        </span>
        {theme && (
          <SourcePicker source={source} publishedAt={theme.published_version?.created_at ?? null} />
        )}
        {theme && (
          <Button
            variant="mini"
            onClick={() => setUploadOpen(true)}
            title={t("editor.previewUploadHint")}
            data-testid="preview-upload"
          >
            📄 {t("editor.previewUpload")}
          </Button>
        )}
        {theme && onTemplate && (
          <Button
            variant="mini"
            onClick={() => void makeTemplate()}
            disabled={!srcdoc || !session || template.status === "busy"}
            title={t("editor.templateHint")}
            data-testid="preview-template"
          >
            🎨 {template.status === "busy" ? t("editor.templateBusy") : t("editor.template")}
          </Button>
        )}
        {theme && source.selected && session && !theme.deleted_at && (
          <Button
            variant="mini"
            aria-pressed={linkedHere}
            disabled={linkedHere || updateTheme.isPending}
            onClick={() => void linkService()}
            title={
              linkedHere
                ? t("editor.previewLinkedHint")
                : t("editor.previewLinkHint", { host: linkHost ?? "" })
            }
            data-testid="preview-link"
          >
            🔗{" "}
            {linkedHere
              ? t("editor.previewLinked", { host: linkHost ?? "" })
              : t("editor.previewLink")}
          </Button>
        )}
        <Button
          variant="mini"
          aria-pressed={bare}
          onClick={() => setBare((value) => !value)}
          title={t("editor.bareHint")}
          data-testid="preview-bare"
        >
          ◐ {t("editor.bare")}
        </Button>
        {onPick && (
          <Button
            variant="mini"
            aria-pressed={inspecting}
            disabled={!ready}
            onClick={toggleInspect}
            title={t("editor.pickHint")}
            data-testid="preview-pick"
          >
            🎯 {inspecting ? t("editor.pickActive") : t("editor.pick")}
          </Button>
        )}
        {highlightSelector && matchCount !== null && (
          <span
            className="text-[11.5px] text-muted [overflow-wrap:anywhere]"
            data-testid="preview-matches"
            title={highlightSelector}
          >
            {matchCount < 0 ? t("editor.matchInvalid") : tc("editor.matchCount", matchCount)}
          </span>
        )}
        {contrastOn && (
          <Button
            variant="mini"
            disabled={!ready}
            onClick={() => channelRef.current?.contrast()}
            title={t("editor.contrastHint")}
            data-testid="preview-contrast"
          >
            ◑ {t("editor.contrast")}
          </Button>
        )}
        {theme && source.snapshotId && (
          <Button
            variant="mini"
            onClick={() => setAnalysisOpen(true)}
            title={t("editor.previewAnalysisHint")}
            data-testid="preview-analysis"
          >
            🔍 {t("editor.previewAnalysis")}
          </Button>
        )}
        {canRefetch && (
          <Button
            variant="mini"
            disabled={refetch.isPending}
            onClick={() => void refetchPage()}
            title={t("editor.previewRefetchHint")}
            data-testid="preview-refetch"
          >
            ↻ {refetch.isPending ? t("editor.previewRefetchBusy") : t("editor.previewRefetch")}
          </Button>
        )}
        {theme && onTemplate && source.snapshotId && aiEnabled && !theme.deleted_at && (
          <Button
            variant="mini"
            onClick={() => setAiOpen(true)}
            title={t("editor.aiHint")}
            data-testid="preview-ai"
          >
            ✨ {t("editor.aiButton")}
          </Button>
        )}
        {theme && (
          <Button
            variant="mini"
            aria-pressed={compare}
            onClick={() => setCompare((value) => !value)}
            title={t("editor.previewCompareHint")}
            data-testid="preview-compare"
          >
            ⇆ {t("editor.previewCompare")}
          </Button>
        )}
        {source.snapshotId && stack && <StackInfo stack={stack} />}
        <div role="group" aria-label={t("editor.viewportLabel")} className="flex flex-wrap gap-1">
          {PRESETS.map((preset) => (
            <Button
              key={preset}
              variant="mini"
              aria-pressed={layout.viewport === preset}
              onClick={() => setLayout({ viewport: preset })}
              title={
                preset === "custom"
                  ? t("editor.viewport_custom")
                  : `${t(`editor.viewport_${preset}`)} · ${VIEWPORTS[preset].width}×${VIEWPORTS[preset].height}`
              }
            >
              {t(`editor.viewport_${preset}`)}
            </Button>
          ))}
        </div>
        {layout.viewport === "custom" && (
          <div className="flex items-center gap-1 text-[12px] text-muted">
            <ViewportInput
              label={t("editor.viewportWidth")}
              value={layout.customViewport.width}
              onCommit={(value) => setCustom("width", value)}
            />
            ×
            <ViewportInput
              label={t("editor.viewportHeight")}
              value={layout.customViewport.height}
              onCommit={(value) => setCustom("height", value)}
            />
          </div>
        )}
        <span className="ml-auto text-[11.5px] text-dim" title={t("editor.previewScale")}>
          {size.width}×{frameHeight} · {percent} %
        </span>
        <Button
          variant="mini"
          size="icon"
          aria-label={t("editor.previewReload")}
          title={t("editor.previewReload")}
          onClick={() => setFrameKey((key) => key + 1)}
        >
          ⟳
        </Button>
        <Button
          variant="mini"
          size="icon"
          aria-label={
            layout.previewPosition === "right"
              ? t("editor.previewMoveBottom")
              : t("editor.previewMoveRight")
          }
          title={
            layout.previewPosition === "right"
              ? t("editor.previewMoveBottom")
              : t("editor.previewMoveRight")
          }
          onClick={() =>
            setLayout({ previewPosition: layout.previewPosition === "right" ? "bottom" : "right" })
          }
        >
          {layout.previewPosition === "right" ? "⬓" : "◨"}
        </Button>
        <Button
          variant="mini"
          size="icon"
          tone="danger"
          aria-label={t("editor.previewHide")}
          title={`${t("editor.previewHide")} (Ctrl+\\)`}
          onClick={() => setLayout({ previewOpen: false })}
        >
          ✕
        </Button>
      </div>

      {/* Scrollt (brede viewports): met tabIndex ook met het toetsenbord (axe, R6-8). */}
      <div
        ref={stageRef}
        tabIndex={0}
        role="region"
        aria-label={t("editor.previewStage")}
        className="min-h-0 flex-1 overflow-auto p-2 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-white"
      >
        {bridgeState.status === "loading" && <Loading />}
        {sourceLoading && (
          <Loading label={source.snapshotId ? t("editor.snapshotLoading") : undefined} />
        )}
        {failure !== null && (
          <Callout
            tone="err"
            title={t("editor.previewUnavailable")}
            actions={
              snapshotFailed ? (
                <Button variant="alt" size="sm" onClick={() => source.select(DEMO_SOURCE)}>
                  {t("editor.snapshotShowDemo")}
                </Button>
              ) : (
                <Button variant="alt" size="sm" onClick={retry}>
                  {t("editor.retry")}
                </Button>
              )
            }
          >
            {failure}
          </Callout>
        )}
        {documentError !== null && (
          <Callout
            tone="err"
            title={t("editor.snapshotUnavailable")}
            actions={
              <>
                <Button variant="alt" size="sm" onClick={() => void source.document.refetch()}>
                  {t("editor.retry")}
                </Button>
                <Button variant="alt" size="sm" onClick={() => source.select(DEMO_SOURCE)}>
                  {t("editor.snapshotShowDemo")}
                </Button>
              </>
            }
          >
            {snapshotErrorText(documentError, i18n)}
          </Callout>
        )}
        {stackError !== null && srcdoc && (
          <Callout
            tone="mid"
            className="mb-2"
            title={t("editor.previewStackFailed")}
            actions={
              <Button variant="alt" size="sm" onClick={() => void stackQuery.refetch()}>
                {t("editor.retry")}
              </Button>
            }
          >
            {errorText(stackError, i18n)}
          </Callout>
        )}
        {srcdoc &&
          source.selected &&
          theme?.published_version &&
          changedSincePublish(source.selected.snapshot, theme.published_version.created_at) && (
            <Callout
              tone="mid"
              role="status"
              className="mb-2"
              data-testid="page-changed"
              title={t("editor.pageChangedTitle")}
              actions={
                <Button
                  variant="alt"
                  size="sm"
                  data-testid="page-changed-diff"
                  onClick={() =>
                    source.selected &&
                    setChanges({
                      snapshotId: source.selected.snapshot.id,
                      name: source.selected.group.hostname,
                      page: source.selected.snapshot.page,
                    })
                  }
                >
                  ± {t("services.changes")}
                </Button>
              }
            >
              {t("editor.pageChangedBody", {
                changed: formatRelativeTime(source.selected.snapshot.changedAt ?? "", locale),
                published: formatDateTime(theme.published_version.created_at, locale),
                n: theme.published_version.version_number,
              })}
            </Callout>
          )}
        {srcdoc && versionSwitch && (
          <div className="mb-2 flex flex-wrap items-center gap-2 text-[12px] text-muted">
            {versionSwitch.previous ? null : (
              <span data-testid="viewing-previous">{t("editor.viewingPrevious")}</span>
            )}
            <Button
              variant="mini"
              data-testid="version-switch"
              onClick={() => source.select(versionSwitch.snapshot.id)}
            >
              {versionSwitch.previous ? t("editor.showPrevious") : t("editor.showCurrent")}
            </Button>
          </div>
        )}
        {srcdoc && tooLargeMax && (
          <Callout tone="mid" role="status" title={t("editor.previewTooLarge")}>
            {t("editor.previewTooLargeBody", {
              // De bridge telt tekens; voor de melding volstaat dat als grootte.
              max: tooLargeMax.max ? formatBytes(tooLargeMax.max, locale) : "?",
            })}
          </Callout>
        )}
        {srcdoc && (
          <div
            className={cn(compare && "flex items-start justify-center")}
            style={compare ? { gap: COMPARE_GAP } : undefined}
          >
            <figure className="m-0">
              {compare && (
                <figcaption
                  className="truncate text-[11.5px] text-muted"
                  style={{ height: CAPTION_HEIGHT, maxWidth: size.width * scale }}
                >
                  {t("editor.previewCompareDraft")}
                </figcaption>
              )}
              <div
                className="relative mx-auto overflow-hidden rounded-md border border-line-strong bg-white shadow-card"
                style={{ width: size.width * scale, height: frameHeight * scale }}
              >
                <iframe
                  key={frameKey}
                  ref={iframeRef}
                  title={frameTitle}
                  sandbox="allow-scripts"
                  referrerPolicy="no-referrer"
                  srcDoc={srcdoc}
                  data-ready={ready}
                  className="absolute top-0 left-0 origin-top-left border-0 bg-white transition-opacity duration-150 data-[ready=false]:opacity-0"
                  style={{
                    width: size.width,
                    height: frameHeight,
                    transform: scale === 1 ? undefined : `scale(${scale})`,
                  }}
                />
              </div>
            </figure>
            {compare && (
              <figure className="m-0" data-preview-published="">
                <figcaption
                  className="truncate text-[11.5px] text-muted"
                  style={{ height: CAPTION_HEIGHT, maxWidth: size.width * scale }}
                >
                  {publishedNumber === null
                    ? t("editor.previewCompareNone")
                    : t("editor.previewComparePublished", { version: publishedNumber })}
                </figcaption>
                <ComparisonFrame
                  srcdoc={srcdoc}
                  css={
                    publishedNumber === null
                      ? ""
                      : published.data?.version_number === publishedNumber
                        ? published.data.css_compiled
                        : null
                  }
                  palette={palette}
                  title={`${frameTitle} · ${t("editor.previewCompare")}`}
                  width={size.width}
                  height={frameHeight}
                  scale={scale}
                  loadingLabel={t("editor.previewCompareLoading")}
                />
              </figure>
            )}
          </div>
        )}
      </div>
      <Dialog
        open={template.status === "choose" || template.status === "error"}
        onClose={() => setTemplate({ status: "idle" })}
        size="sm"
        title={t("editor.templateTitle")}
        footer={
          template.status === "choose" ? (
            <>
              <Button variant="alt" onClick={() => setTemplate({ status: "idle" })}>
                {t("editor.templateCancel")}
              </Button>
              <Button
                variant="alt"
                data-testid="template-append"
                onClick={() => {
                  onTemplate?.(template.css, "append");
                  setTemplate({ status: "idle" });
                }}
              >
                {t("editor.templateAppend")}
              </Button>
              <Button
                data-testid="template-replace"
                onClick={() => {
                  onTemplate?.(template.css, "replace");
                  setTemplate({ status: "idle" });
                }}
              >
                {t("editor.templateReplace")}
              </Button>
            </>
          ) : undefined
        }
      >
        {template.status === "error" ? (
          <Callout tone="err" title={t("editor.templateFailed")}>
            {template.message}
          </Callout>
        ) : (
          <p className="text-[13px] text-muted">{t("editor.templateChoose")}</p>
        )}
      </Dialog>
      <Dialog
        open={uploadOpen}
        onClose={() => setUploadOpen(false)}
        size="md"
        title={t("editor.previewImportTitle")}
        command="cssthema pages upload"
      >
        <div className="flex flex-col gap-4">
          <section>
            <h3 className="m-0 mb-2 text-[12.5px] font-bold text-heading">
              {t("editor.previewImportUrl")}
            </h3>
            <UrlImport
              onImported={(result) => {
                source.select(result.snapshot_id);
                setUploadOpen(false);
              }}
            />
          </section>
          <section className="border-t border-line pt-3">
            <h3 className="m-0 mb-2 text-[12.5px] font-bold text-heading">
              {t("editor.previewImportFile")}
            </h3>
            <PageUpload
              onUploaded={(result) => {
                source.select(result.snapshot_id);
                setUploadOpen(false);
              }}
            />
          </section>
        </div>
      </Dialog>
      <AnalysisDialog
        snapshotId={source.snapshotId}
        name={snapshotDocument?.hostname ?? ""}
        open={analysisOpen}
        onClose={() => setAnalysisOpen(false)}
      />
      {contrastOn && (
        <ContrastDialog
          result={contrast}
          onClose={() => setContrast(null)}
          onShow={(selector) => {
            setContrast(null);
            channelRef.current?.highlight(selector);
          }}
        />
      )}
      {changes && <ChangesDialog target={changes} onClose={() => setChanges(null)} />}
      {theme && onTemplate && source.snapshotId && (
        <AiProposalDialog
          themeId={theme.id}
          snapshotId={source.snapshotId}
          open={aiOpen}
          onClose={() => setAiOpen(false)}
          onUse={onTemplate}
        />
      )}
    </section>
  );
}

/**
 * Tweede iframe met hetzelfde document en de gepubliceerde CSS (vast, niet live). Een eigen
 * kanaal naar de bridge; `css === null` zolang de versie laadt.
 */
function ComparisonFrame({
  srcdoc,
  css,
  palette,
  title,
  width,
  height,
  scale,
  loadingLabel,
}: {
  srcdoc: string;
  css: string | null;
  palette: string;
  title: string;
  width: number;
  height: number;
  scale: number;
  loadingLabel: string;
}) {
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const channelRef = useRef<PreviewChannel | null>(null);
  const [applied, setApplied] = useState<string | null>(null);
  const srcdocRef = useRef(srcdoc);

  useEffect(() => {
    const channel = new PreviewChannel({
      getTarget: () => iframeRef.current?.contentWindow ?? null,
      onApplied: () => setApplied(srcdocRef.current),
    });
    channelRef.current = channel;
    const onMessage = (event: MessageEvent) => channel.handleMessage(event);
    window.addEventListener("message", onMessage);
    return () => {
      window.removeEventListener("message", onMessage);
      channel.dispose();
      channelRef.current = null;
    };
  }, []);

  useLayoutEffect(() => {
    srcdocRef.current = srcdoc;
    channelRef.current?.reset();
  }, [srcdoc]);
  useEffect(() => {
    if (css !== null) channelRef.current?.setCss(css);
  }, [css, srcdoc]);
  useEffect(() => channelRef.current?.setPalette(palette), [palette, srcdoc]);

  const ready = css !== null && applied === srcdoc;
  return (
    <div
      className="relative overflow-hidden rounded-md border border-line-strong bg-white shadow-card"
      style={{ width: width * scale, height: height * scale }}
    >
      {!ready && (
        <div className="absolute inset-0 grid place-items-center">
          <Loading label={loadingLabel} />
        </div>
      )}
      <iframe
        title={title}
        ref={iframeRef}
        sandbox="allow-scripts"
        referrerPolicy="no-referrer"
        srcDoc={srcdoc}
        data-ready={ready}
        className="absolute top-0 left-0 origin-top-left border-0 bg-white transition-opacity duration-150 data-[ready=false]:opacity-0"
        style={{ width, height, transform: scale === 1 ? undefined : `scale(${scale})` }}
      />
    </div>
  );
}

/**
 * Keuze van de bron: de demo-pagina of een snapshot, gegroepeerd per dienst (hostnaam). Een
 * gewone `<select>`: typen springt naar de eerste passende optie.
 */
function SourcePicker({
  source,
  publishedAt,
}: {
  source: PreviewSource;
  /** Publicatie van het thema: pagina's die daarna veranderden, krijgen een markering. */
  publishedAt: string | null;
}) {
  const { t } = useI18n();
  const known = source.snapshotId === null || source.selected !== null;
  return (
    <Select
      aria-label={t("editor.previewSource")}
      title={t("editor.previewSource")}
      value={source.value ?? ""}
      disabled={source.value === null}
      onChange={(event) => source.select(event.target.value)}
      className="w-auto max-w-[min(260px,60vw)] py-1 pr-7 pl-2 text-[12px]"
    >
      {source.value === null && <option value="">{t("common.loading")}</option>}
      <option value={DEMO_SOURCE}>{t("editor.previewSourceDemo")}</option>
      {!known && source.snapshotId && (
        // Bewaarde keuze terwijl de lijst (nog) niet geladen is.
        <option value={source.snapshotId}>
          {source.document.data?.hostname ?? t("editor.previewSourceSnapshot")}
        </option>
      )}
      {source.groups.map((group) => (
        <optgroup
          key={group.serviceId}
          label={
            group.fromAgent
              ? t("editor.previewSourceAgent", { host: group.hostname })
              : group.hostname
          }
        >
          {group.snapshots.map((snapshot) => (
            <option key={snapshot.id} value={snapshot.id}>
              {changedSincePublish(snapshot, publishedAt)
                ? t("editor.previewSourceChanged", { label: snapshotLabel(snapshot) })
                : snapshotLabel(snapshot)}
            </option>
          ))}
        </optgroup>
      ))}
      {source.servicesLoaded && source.groups.length === 0 && (
        <option value="" disabled>
          {t("editor.previewSourceNone")}
        </option>
      )}
    </Select>
  );
}

/**
 * Welke stapel de snapshot krijgt: "+ 4 onderdelen van de host", met de volgorde in de tooltip
 * (het bewerkte thema op zijn plek). Ook als de koppeling uit staat of het thema er niet in zit.
 */
function StackInfo({ stack }: { stack: PreviewStack }) {
  const { t, tc } = useI18n();
  const parts = [...stack.before, ...stack.after];
  const names = [
    ...stack.before.map((part) => part.name),
    `▸ ${t("editor.previewStackThis")}`,
    ...stack.after.map((part) => part.name),
  ];
  const binding = stack.binding ?? t("editor.previewStackNoBinding");
  const title = stack.excluded
    ? t("editor.previewStackExcluded")
    : !stack.enabled
      ? t("editor.previewStackOff", { binding })
      : [
          t("editor.previewStackBinding", { binding }),
          names.join(" → "),
          stack.contains_theme ? null : t("editor.previewStackNotIn"),
        ]
          .filter(Boolean)
          .join("\n");
  return (
    <span
      data-preview-stack=""
      className={cn("text-[11.5px] text-dim", !stack.contains_theme && "text-mid")}
      title={title}
    >
      {stack.excluded
        ? t("editor.previewStackExcludedShort")
        : !stack.enabled
          ? t("editor.previewStackOffShort")
          : parts.length
            ? tc("editor.previewStackParts", parts.length)
            : t("editor.previewStackEmpty")}
    </span>
  );
}

/**
 * Breedte of hoogte van de eigen viewport. Het veld toont wat je typt; bij Enter of verlaten
 * wordt de waarde binnen de grenzen gehouden en toont het veld wat de preview echt gebruikt
 * (bv. 100 → 240), zodat veld en preview nooit verschillende maten tonen.
 */
function ViewportInput({
  label,
  value,
  onCommit,
}: {
  label: string;
  value: number;
  onCommit: (value: number) => void;
}) {
  const [text, setText] = useState(String(value));
  const [shown, setShown] = useState(value);
  if (value !== shown) {
    setShown(value);
    setText(String(value));
  }
  const commit = () => {
    const parsed = Number.parseInt(text, 10);
    const next = Number.isFinite(parsed)
      ? clamp(parsed, VIEWPORT_LIMITS.min, VIEWPORT_LIMITS.max)
      : value;
    setText(String(next));
    if (next !== value) onCommit(next);
  };
  return (
    <Input
      type="number"
      inputMode="numeric"
      min={VIEWPORT_LIMITS.min}
      max={VIEWPORT_LIMITS.max}
      aria-label={label}
      value={text}
      onChange={(event) => setText(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === "Enter") commit();
      }}
      className="w-[74px] px-2 py-1 text-[12px]"
    />
  );
}
