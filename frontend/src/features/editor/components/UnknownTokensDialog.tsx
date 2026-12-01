import { Dialog } from "@/components/ui";
import { useI18n } from "@/lib/i18n";
import type { UnknownToken } from "../lib/unknown-tokens";

/** "Onbekende paletvariabelen" (R12-6): klik springt naar het eerste gebruik. */
export function UnknownTokensDialog({
  tokens,
  paletteName,
  onClose,
  onPick,
}: {
  tokens: UnknownToken[] | null;
  paletteName: string | null;
  onClose: () => void;
  onPick: (token: UnknownToken) => void;
}) {
  const { t, tc } = useI18n();
  return (
    <Dialog
      open={tokens !== null}
      onClose={onClose}
      title={t("editor.unknownTokensTitle")}
      description={
        paletteName
          ? t("editor.unknownTokensHint", { palette: paletteName })
          : t("editor.unknownTokensNoPalette")
      }
    >
      {tokens && tokens.length === 0 ? (
        <p className="m-0 text-[13px] text-white/70">{t("editor.unknownTokensNone")}</p>
      ) : (
        <ul className="m-0 flex max-h-[60vh] list-none flex-col gap-1 overflow-y-auto p-0">
          {tokens?.map((token) => (
            <li key={token.variable}>
              <button
                type="button"
                className="flex w-full items-center gap-3 rounded px-2 py-1 text-left text-[13px] hover:bg-white/8 focus-visible:bg-white/8"
                onClick={() => onPick(token)}
              >
                <code className="flex-1 truncate font-mono text-[12px]">{token.variable}</code>
                <span className="text-white/60">
                  {tc("editor.colorsCount", token.count)} ·{" "}
                  {t("editor.duplicatesLine", { line: token.line })}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </Dialog>
  );
}
