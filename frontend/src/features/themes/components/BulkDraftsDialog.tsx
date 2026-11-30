import { useEffect, useRef, useState } from "react";
import { useBulkDrafts } from "@/api/queries/themes";
import type { BulkDraftAction, BulkDraftItem, BulkDraftResult } from "@/api/types";
import { Button, Callout, Details, Dialog, Loading, Tag, toast } from "@/components/ui";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";
import { errorText } from "../lib/errors";

/** Welke thema's: een selectie (met de lock_version die de gebruiker zag) of alle drafts. */
export type BulkScope = { id: string; lock_version: number }[] | null;

export interface BulkDraftsDialogProps {
  open: boolean;
  /** `null` = alle actieve thema's met een gewijzigde draft. */
  scope: BulkScope;
  onClose: () => void;
  /** Na een echte run (bv. de selectie wissen). */
  onDone?: (result: BulkDraftResult) => void;
}

const ACTIONS: readonly BulkDraftAction[] = ["publish", "discard"];

function ItemList({ items, tone }: { items: BulkDraftItem[]; tone?: "err" }) {
  return (
    <ul className="m-0 mt-1 max-h-48 list-none overflow-auto p-0 text-[12.5px]">
      {items.map((item) => (
        <li key={item.theme_id} className="border-b border-white/6 py-1 last:border-0">
          <span className="font-semibold text-heading">{item.name || item.theme_id}</span>
          {item.slug && <span className="ml-1.5 text-code">/{item.slug}.css</span>}
          {item.reason && (
            <span className={cn("block", tone === "err" ? "text-err" : "text-muted")}>
              {item.reason}
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}

/**
 * Drafts in bulk publiceren of opruimen. Bij openen (en bij een andere keuze) eerst een droge
 * run: die toont hoeveel thema's geraakt worden en welke overgeslagen worden (met reden). Pas
 * na "bevestigen" gebeurt het echt, alleen voor de thema's uit die droge run en alleen als hun
 * draft intussen niet veranderde.
 */
export function BulkDraftsDialog({ open, scope, onClose, onDone }: BulkDraftsDialogProps) {
  const i18n = useI18n();
  const { t, tc } = i18n;
  const [action, setAction] = useState<BulkDraftAction>("publish");
  const preview = useBulkDrafts();
  const apply = useBulkDrafts();
  const cancelRef = useRef<HTMLButtonElement>(null);

  const { mutate: runPreview, reset: resetPreview } = preview;
  const { reset: resetApply } = apply;
  const scopeKey = scope === null ? "all" : scope.map((target) => target.id).join(",");
  useEffect(() => {
    if (!open) return;
    resetApply();
    runPreview({ action, themes: scope, dry_run: true });
    // scopeKey staat voor `scope` (een nieuwe array bij elke render).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, action, scopeKey, runPreview, resetApply]);

  const close = () => {
    if (apply.isPending) return;
    resetPreview();
    resetApply();
    onClose();
  };

  const planned = preview.data;
  const ready = planned?.items.filter((item) => item.outcome === "ready") ?? [];
  const skipped = planned?.items.filter((item) => item.outcome === "skipped") ?? [];
  const failed = planned?.items.filter((item) => item.outcome === "failed") ?? [];
  const result = apply.data;

  const confirm = () => {
    if (ready.length === 0) return;
    apply.mutate(
      {
        action,
        dry_run: false,
        themes: ready.map((item) => ({
          id: item.theme_id,
          lock_version: item.lock_version ?? null,
        })),
      },
      {
        onSuccess: (done) => {
          const key = action === "publish" ? "themes.bulkPublished" : "themes.bulkDiscarded";
          if (done.failed || done.skipped) {
            toast.mid(
              `${tc(key, done.done)} · ${tc("themes.bulkNotDone", done.failed + done.skipped)}`,
            );
          } else {
            toast.ok(tc(key, done.done));
          }
          onDone?.(done);
        },
      },
    );
  };

  const verb = action === "publish" ? "publish" : "discard";
  const command = `cssthema drafts --${verb}${scope === null ? " --alle" : ` (${scope.length})`}`;

  let body;
  if (result) {
    const notDone = result.items.filter(
      (item) => item.outcome === "failed" || item.outcome === "skipped",
    );
    body = (
      <div className="grid gap-2.5" data-testid="bulk-result">
        <Callout tone={notDone.length ? "mid" : "ok"} title={t("themes.bulkDoneTitle")}>
          {tc(action === "publish" ? "themes.bulkPublished" : "themes.bulkDiscarded", result.done)}
          {notDone.length > 0 && ` · ${tc("themes.bulkNotDone", notDone.length)}`}
        </Callout>
        {notDone.length > 0 && <ItemList items={notDone} tone="err" />}
      </div>
    );
  } else if (preview.isPending || (!planned && !preview.isError)) {
    body = <Loading label={t("themes.bulkChecking")} />;
  } else if (preview.isError) {
    body = (
      <Callout tone="err" title={t("themes.bulkError")}>
        {errorText(preview.error, i18n)}
      </Callout>
    );
  } else {
    body = (
      <div className="grid gap-2.5">
        <p className="m-0 text-[13px]" data-testid="bulk-summary">
          {ready.length === 0
            ? t("themes.bulkNothing")
            : tc(
                action === "publish" ? "themes.bulkWillPublish" : "themes.bulkWillDiscard",
                ready.length,
              )}
        </p>
        <p className="m-0 text-[12.5px] text-muted">
          {action === "publish" ? t("themes.bulkPublishText") : t("themes.bulkDiscardText")}
        </p>
        {ready.length > 0 && (
          <Details summary={tc("themes.bulkShowReady", ready.length)}>
            <ItemList items={ready} />
          </Details>
        )}
        {failed.length > 0 && (
          <div>
            <Tag tone="err">{tc("themes.bulkFailed", failed.length)}</Tag>
            <ItemList items={failed} tone="err" />
          </div>
        )}
        {skipped.length > 0 && (
          <Details summary={tc("themes.bulkSkipped", skipped.length)}>
            <ItemList items={skipped} />
          </Details>
        )}
      </div>
    );
  }

  const confirmKey =
    action === "publish" ? "themes.bulkConfirmPublish" : "themes.bulkConfirmDiscard";

  return (
    <Dialog
      open={open}
      onClose={close}
      title={t("themes.bulkTitle")}
      command={command}
      size="md"
      dismissible={!apply.isPending}
      initialFocus={cancelRef}
      description={
        scope === null ? t("themes.bulkScopeAll") : tc("themes.bulkScopeSelected", scope.length)
      }
      footer={
        result ? (
          <Button ref={cancelRef} variant="alt" onClick={close}>
            {t("themes.bulkClose")}
          </Button>
        ) : (
          <>
            <Button
              variant={action === "discard" ? "danger" : "primary"}
              onClick={confirm}
              disabled={ready.length === 0 || preview.isPending || apply.isPending}
              aria-busy={apply.isPending || undefined}
            >
              {apply.isPending ? t("themes.bulkBusy") : tc(confirmKey, ready.length)}
            </Button>
            <Button ref={cancelRef} variant="alt" onClick={close} disabled={apply.isPending}>
              {t("common.cancel")}
            </Button>
          </>
        )
      }
    >
      {!result && (
        <div
          role="radiogroup"
          aria-label={t("themes.bulkActionLabel")}
          className="mb-3 flex flex-wrap gap-2"
        >
          {ACTIONS.map((option) => (
            <Button
              key={option}
              role="radio"
              aria-checked={action === option}
              variant={action === option ? "primary" : "alt"}
              size="sm"
              disabled={apply.isPending}
              onClick={() => setAction(option)}
            >
              {option === "publish"
                ? `⬆ ${t("themes.bulkPublish")}`
                : `🧹 ${t("themes.bulkDiscard")}`}
            </Button>
          ))}
        </div>
      )}
      {apply.isError && (
        <Callout tone="err" title={t("themes.bulkError")} className="mb-2.5">
          {errorText(apply.error, i18n)}
        </Callout>
      )}
      {body}
    </Dialog>
  );
}
