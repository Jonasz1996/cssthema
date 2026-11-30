import { Dialog } from "@/components/ui";
import { useI18n } from "@/lib/i18n";
import type { ThemeColor } from "../lib/theme-colors";

/** "Kleuren in dit thema" (R11-4): elke kleur met staal en aantal; klik springt naar de regel. */
export function ThemeColorsDialog({
  colors,
  onClose,
  onPick,
}: {
  colors: ThemeColor[] | null;
  onClose: () => void;
  onPick: (color: ThemeColor) => void;
}) {
  const { t } = useI18n();
  return (
    <Dialog
      open={colors !== null}
      onClose={onClose}
      title={t("editor.colorsTitle")}
      description={t("editor.colorsHint", { count: colors?.length ?? 0 })}
    >
      {colors && colors.length === 0 ? (
        <p className="m-0 text-[13px] text-white/70">{t("editor.colorsEmpty")}</p>
      ) : (
        <ul className="m-0 flex max-h-[60vh] list-none flex-col gap-1 overflow-y-auto p-0">
          {colors?.map((color) => (
            <li key={color.value}>
              <button
                type="button"
                className="flex w-full items-center gap-3 rounded px-2 py-1 text-left text-[13px] hover:bg-white/8 focus-visible:bg-white/8"
                onClick={() => onPick(color)}
                title={t("editor.colorsJump", { line: color.line })}
              >
                <span
                  aria-hidden="true"
                  className="h-4 w-4 shrink-0 rounded border border-white/30"
                  style={{ background: color.value }}
                />
                <code className="flex-1 truncate font-mono text-[12px]">{color.value}</code>
                <span className="text-white/60">
                  {t("editor.colorsCount", { count: color.count })}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </Dialog>
  );
}
