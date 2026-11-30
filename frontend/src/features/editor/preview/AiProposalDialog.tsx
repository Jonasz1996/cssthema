import { useState } from "react";
import { useProposeCss } from "@/api/queries/ai";
import type { AiStyle } from "@/api/types";
import { Button, Callout, Dialog, Field, Pre, Select, Textarea } from "@/components/ui";
import { errorText } from "@/features/themes/lib/errors";
import { useI18n } from "@/lib/i18n";

const AI_STYLES: readonly AiStyle[] = [
  "huisstijl",
  "nord",
  "dracula",
  "catppuccin",
  "gruvbox",
  "solarized",
  "glassmorphism",
];

export interface AiProposalDialogProps {
  themeId: string;
  snapshotId: string;
  open: boolean;
  onClose: () => void;
  onUse: (css: string, mode: "replace" | "append") => void;
}

/**
 * AI-voorstel (stappenplan D6): Claude schrijft CSS voor de app op de snapshot in de preview,
 * op basis van de DOM-analyse, de herkende app en het palet. Niets wordt opgeslagen tot de
 * gebruiker het voorstel in de draft zet.
 */
export function AiProposalDialog({
  themeId,
  snapshotId,
  open,
  onClose,
  onUse,
}: AiProposalDialogProps) {
  const i18n = useI18n();
  const { t } = i18n;
  const [style, setStyle] = useState<AiStyle>("huisstijl");
  const [note, setNote] = useState("");
  const propose = useProposeCss(themeId);
  const proposal = propose.data;

  const close = () => {
    propose.reset();
    onClose();
  };
  const use = (mode: "replace" | "append") => {
    if (!proposal) return;
    onUse(proposal.css, mode);
    close();
  };

  return (
    <Dialog
      open={open}
      onClose={close}
      size="md"
      title={t("editor.aiTitle")}
      footer={
        proposal ? (
          <>
            <Button variant="alt" onClick={() => propose.reset()}>
              {t("editor.aiAgain")}
            </Button>
            <Button variant="alt" data-testid="ai-append" onClick={() => use("append")}>
              {t("editor.templateAppend")}
            </Button>
            <Button data-testid="ai-replace" onClick={() => use("replace")}>
              {t("editor.templateReplace")}
            </Button>
          </>
        ) : (
          <>
            <Button variant="alt" onClick={close}>
              {t("editor.templateCancel")}
            </Button>
            <Button
              data-testid="ai-run"
              disabled={propose.isPending}
              aria-busy={propose.isPending || undefined}
              onClick={() =>
                propose.mutate({ snapshot_id: snapshotId, style, note: note.trim() || null })
              }
            >
              ✨ {propose.isPending ? t("editor.aiBusy") : t("editor.aiRun")}
            </Button>
          </>
        )
      }
    >
      {proposal ? (
        <div data-ai-proposal="" className="flex flex-col gap-2 text-[12.5px] leading-[1.6]">
          <p className="m-0 whitespace-pre-line text-fg">{proposal.uitleg}</p>
          <Pre className="max-h-72 overflow-auto text-[11.5px]">{proposal.css}</Pre>
          <p className="m-0 text-dim">{t("editor.aiReview")}</p>
        </div>
      ) : (
        <div className="flex flex-col gap-2.5">
          <p className="m-0 text-[12.5px] leading-[1.6] text-muted">{t("editor.aiIntro")}</p>
          <Field label={t("editor.aiStyle")}>
            <Select
              value={style}
              onChange={(event) => setStyle(event.target.value as AiStyle)}
              data-testid="ai-style"
            >
              {AI_STYLES.map((key) => (
                <option key={key} value={key}>
                  {t(`editor.aiStyle_${key}`)}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t("editor.aiNote")} hint={t("editor.aiNoteHint")}>
            <Textarea
              value={note}
              maxLength={2000}
              rows={3}
              onChange={(event) => setNote(event.target.value)}
            />
          </Field>
          {propose.isError && (
            <Callout tone="err" title={t("editor.aiFailed")}>
              {errorText(propose.error, i18n)}
            </Callout>
          )}
        </div>
      )}
    </Dialog>
  );
}
