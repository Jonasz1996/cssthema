import { type ReactNode, useMemo, useSyncExternalStore } from "react";
import { AUTH_EXPIRED } from "@/api/client";
import type { LintResult, ThemeUsage, VersionSummary } from "@/api/types";
import { Button } from "@/components/ui";
import { useMeta } from "@/features/themes/hooks/use-meta";
import { apiErrorText } from "@/features/themes/lib/errors";
import { formatDateTime, formatRelativeTime } from "@/features/themes/lib/format";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import type { DraftSession, SaveState } from "../autosave/draft-session";
import { useSessionValue } from "../autosave/sessions";
import { cssStats } from "../lib/css-stats";
import { createByteCounter, type SizeTone, sizeTone } from "../lib/css-size";
import { countImportant, IMPORTANT_WARN_FROM } from "../lib/important";
import { formatBytes } from "../lib/format";
import { type SaveStatusView, saveStatusView } from "../lib/save-status";
import { lintCounts } from "../lint-markers";
import type { CursorPosition } from "./CodeEditor";

/** Vaste waarde zolang er nog geen sessie is (stabiel voor `useSyncExternalStore`). */
const IDLE: SaveState = { kind: "saved", at: null };

const toneClass: Record<SaveStatusView["tone"], string> = {
  ok: "text-ok",
  mid: "text-mid",
  err: "text-err",
  busy: "text-muted",
};

/** Grootte: gewoon grijs, pas boven 90 % van de limiet gekleurd. */
const sizeToneClass: Record<SizeTone, string> = { ok: "", mid: "text-mid", err: "text-err" };

function Cell({
  children,
  className,
  title,
}: {
  children: ReactNode;
  className?: string;
  title?: string;
}) {
  return (
    <span
      title={title}
      className={cn("inline-flex items-center gap-1 px-2 whitespace-nowrap", className)}
    >
      {children}
    </span>
  );
}

export interface StatusBarProps {
  session: DraftSession | undefined;
  lint: LintResult | undefined;
  lintPending: boolean;
  cursor: CursorPosition | null;
  paletteName: string | null;
  /** Op welke hosts het thema live staat (R4-4); `undefined` zolang het laadt. */
  usage?: ThemeUsage | null;
  problemsOpen: boolean;
  problemsId: string;
  onToggleProblems: () => void;
  /** Klik op de status bij conflict/offline/fout. */
  onStatusAction: (state: SaveState) => void;
  /** Klik op de !important-teller: naar de volgende `!important` (R14-7). */
  onNextImportant?: () => void;
  /** De live versie van het thema (R15-5); `null` = nog nooit gepubliceerd. */
  liveVersion?: VersionSummary | null;
  /** Klik op "live vN": naar Versies. */
  onOpenVersions?: () => void;
}

/**
 * Statusbalk onder de editor (docs/04 § 3.2): autosave-toestand, fouten en waarschuwingen
 * (klik = probleempaneel), grootte t.o.v. de limiet van de server, cursorpositie, taal en gekoppeld palet.
 */
export function StatusBar({
  session,
  lint,
  lintPending,
  cursor,
  paletteName,
  usage,
  problemsOpen,
  problemsId,
  onToggleProblems,
  onStatusAction,
  onNextImportant,
  liveVersion,
  onOpenVersions,
}: StatusBarProps) {
  const i18n = useI18n();
  const { t, tc, locale } = i18n;
  const state = useSessionValue<SaveState>(session, (snapshot) => snapshot.state, IDLE);
  const counter = useMemo(() => createByteCounter(session), [session]);
  const bytes = useSyncExternalStore(counter.subscribe, counter.getBytes);
  const maxBytes = useMeta().data?.css_max_bytes;
  const important = useSessionValue(session, (snapshot) => countImportant(snapshot.css), 0);
  const rules = useSessionValue(session, (snapshot) => cssStats(snapshot.css).rules, 0);
  const selectors = useSessionValue(session, (snapshot) => cssStats(snapshot.css).selectors, 0);
  const lines = useSessionValue(session, (snapshot) => cssStats(snapshot.css).lines, 1);
  const view = saveStatusView(state, locale);
  const counts = lintCounts(lint);
  const actionKey =
    state.kind === "conflict" || state.kind === "offline" || state.kind === "error"
      ? (`editor.saveAction_${state.kind}` as const)
      : null;
  const label = t(view.key, view.params);
  const detail =
    state.kind !== "error"
      ? undefined
      : state.code === AUTH_EXPIRED
        ? t("editor.saveSessionExpiredHint")
        : apiErrorText(state, i18n);

  return (
    <div
      aria-label={t("editor.statusBarLabel")}
      role="group"
      className="flex min-h-8 flex-wrap items-center gap-y-1 border-t border-line bg-black/40 px-1 py-1 text-[12px] text-muted"
    >
      <span role="status" aria-live="polite" className="contents">
        {actionKey ? (
          <Button
            variant="mini"
            className={cn("mx-1 py-0.5", toneClass[view.tone])}
            onClick={() => onStatusAction(state)}
            title={detail ?? t(actionKey)}
          >
            <span aria-hidden>{view.icon}</span> {label}
          </Button>
        ) : (
          <Cell className={toneClass[view.tone]}>
            <span aria-hidden>{view.icon}</span> {label}
          </Cell>
        )}
      </span>
      <span aria-hidden className="text-line-strong">
        │
      </span>
      <Button
        variant="mini"
        className={cn("mx-1 py-0.5", counts.errors > 0 && "text-err")}
        aria-expanded={problemsOpen}
        aria-controls={problemsId}
        onClick={onToggleProblems}
        title={t("editor.problemsToggle")}
      >
        <span aria-hidden>✕</span> {tc("editor.errors", counts.errors)}
      </Button>
      <Button
        variant="mini"
        className={cn("mx-1 py-0.5", counts.warnings > 0 && "text-mid")}
        aria-expanded={problemsOpen}
        aria-controls={problemsId}
        onClick={onToggleProblems}
        title={t("editor.problemsToggle")}
      >
        <span aria-hidden>⚠</span> {tc("editor.warnings", counts.warnings)}
      </Button>
      {lintPending && (
        <Cell className="text-dim">
          <span className="sr-only">{t("editor.linting")}</span>
          <span aria-hidden>…</span>
        </Cell>
      )}
      <span aria-hidden className="text-line-strong">
        │
      </span>
      {maxBytes ? (
        <Cell
          className={sizeToneClass[sizeTone(bytes, maxBytes)]}
          title={t("editor.sizeTitle", {
            percent: Math.round((bytes / maxBytes) * 100),
            limit: formatBytes(maxBytes, locale),
          })}
        >
          {t("editor.sizeOfLimit", {
            size: formatBytes(bytes, locale),
            limit: formatBytes(maxBytes, locale),
          })}
        </Cell>
      ) : (
        <Cell>{formatBytes(bytes, locale)}</Cell>
      )}
      <Cell title={tc("editor.lines", lines)}>
        <span data-css-stats>
          {tc("editor.rules", rules)} · {tc("editor.selectors", selectors)}
        </span>
      </Cell>
      {important > 0 &&
        (onNextImportant ? (
          <Button
            variant="mini"
            className={cn("mx-1 py-0.5", important >= IMPORTANT_WARN_FROM && "text-mid")}
            onClick={onNextImportant}
            title={`${t("editor.importantTitle")} ${t("editor.importantNext")}`}
          >
            <span data-important-count>{tc("editor.important", important)}</span>
          </Button>
        ) : (
          <Cell
            className={important >= IMPORTANT_WARN_FROM ? "text-mid" : undefined}
            title={t("editor.importantTitle")}
          >
            <span data-important-count>{tc("editor.important", important)}</span>
          </Cell>
        ))}
      {cursor && (
        <Cell>{t("editor.cursorPosition", { line: cursor.line, column: cursor.column })}</Cell>
      )}
      <Cell>CSS</Cell>
      {liveVersion !== undefined && (
        <>
          <span aria-hidden className="text-line-strong">
            │
          </span>
          {liveVersion ? (
            <Button
              variant="mini"
              className="mx-1 py-0.5"
              onClick={onOpenVersions}
              disabled={!onOpenVersions}
              title={`${formatDateTime(liveVersion.created_at, locale)} · ${t("editor.liveVersionTitle")}`}
            >
              <span data-live-version>
                {t("editor.liveVersion", {
                  n: liveVersion.version_number,
                  ago: formatRelativeTime(liveVersion.created_at, locale),
                })}
              </span>
            </Button>
          ) : (
            <Cell className="text-dim">
              <span data-live-version>{t("editor.liveVersionNone")}</span>
            </Cell>
          )}
        </>
      )}
      {usage && (
        <Cell className="ml-auto" title={usage.hostnames.join(", ") || undefined}>
          <span data-theme-usage>
            {usage.default
              ? t("themes.usedByAll")
              : usage.hostnames.length
                ? tc("themes.usedBy", usage.hostnames.length)
                : t("themes.usedByNone")}
          </span>
        </Cell>
      )}
      <Cell className={usage ? undefined : "ml-auto"}>
        {paletteName ? t("editor.paletteName", { name: paletteName }) : t("editor.noPalette")}
      </Cell>
    </div>
  );
}
