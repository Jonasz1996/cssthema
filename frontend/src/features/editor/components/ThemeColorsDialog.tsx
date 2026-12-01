import { useState } from "react";
import { Dialog } from "@/components/ui";
import { useI18n } from "@/lib/i18n";
import type { ThemeColor } from "../lib/theme-colors";

/**
 * "Kleuren in dit thema" (R11-4): elke kleur met staal en aantal; klik springt naar de regel.
 * Met ✎ vervang je een kleur overal in één keer (R12-2), ongedaan te maken met Ctrl+Z.
 */
export function ThemeColorsDialog({
  colors,
  onClose,
  onPick,
  onReplace,
  readOnly = false,
}: {
  colors: ThemeColor[] | null;
  onClose: () => void;
  onPick: (color: ThemeColor) => void;
  onReplace: (color: ThemeColor, to: string) => void;
  readOnly?: boolean;
}) {
  const { t, tc } = useI18n();
  const [editing, setEditing] = useState<string | null>(null);
  const [value, setValue] = useState("");

  const close = () => {
    setEditing(null);
    onClose();
  };
  const submit = (color: ThemeColor) => {
    const to = value.trim();
    if (!to || to.toLowerCase() === color.value) return;
    onReplace(color, to);
    setEditing(null);
  };

  return (
    <Dialog
      open={colors !== null}
      onClose={close}
      title={t("editor.colorsTitle")}
      description={tc("editor.colorsHint", colors?.length ?? 0)}
    >
      {colors && colors.length === 0 ? (
        <p className="m-0 text-[13px] text-white/70">{t("editor.colorsEmpty")}</p>
      ) : (
        <ul className="m-0 flex max-h-[60vh] list-none flex-col gap-1 overflow-y-auto p-0">
          {colors?.map((color) => (
            <li key={color.value} className="flex items-center gap-1">
              {editing === color.value ? (
                <form
                  className="flex flex-1 items-center gap-2 px-2 py-1"
                  onSubmit={(event) => {
                    event.preventDefault();
                    submit(color);
                  }}
                >
                  <span
                    aria-hidden="true"
                    className="h-4 w-4 shrink-0 rounded border border-white/30"
                    style={{ background: value.trim() || color.value }}
                  />
                  <input
                    autoFocus
                    value={value}
                    onChange={(event) => setValue(event.target.value)}
                    aria-label={t("editor.colorsReplaceWith", { color: color.value })}
                    className="min-w-0 flex-1 rounded border border-white/20 bg-black/40 px-2 py-0.5 font-mono text-[12px]"
                  />
                  <button
                    type="submit"
                    className="rounded border border-white/20 px-2 py-0.5 text-[12px] hover:bg-white/8"
                  >
                    {t("editor.colorsReplace")}
                  </button>
                  <button
                    type="button"
                    className="rounded px-2 py-0.5 text-[12px] text-white/70 hover:bg-white/8"
                    onClick={() => setEditing(null)}
                  >
                    {t("common.cancel")}
                  </button>
                </form>
              ) : (
                <>
                  <button
                    type="button"
                    className="flex flex-1 items-center gap-3 rounded px-2 py-1 text-left text-[13px] hover:bg-white/8 focus-visible:bg-white/8"
                    onClick={() => onPick(color)}
                    title={t("editor.colorsJump", { line: color.line })}
                  >
                    <span
                      aria-hidden="true"
                      className="h-4 w-4 shrink-0 rounded border border-white/30"
                      style={{ background: color.value }}
                    />
                    <code className="flex-1 truncate font-mono text-[12px]">{color.value}</code>
                    <span className="text-white/60">{tc("editor.colorsCount", color.count)}</span>
                  </button>
                  {!readOnly && (
                    <button
                      type="button"
                      className="rounded px-2 py-1 text-[13px] hover:bg-white/8"
                      aria-label={t("editor.colorsReplaceNamed", { color: color.value })}
                      title={t("editor.colorsReplaceNamed", { color: color.value })}
                      onClick={() => {
                        setValue(color.value);
                        setEditing(color.value);
                      }}
                    >
                      ✎
                    </button>
                  )}
                </>
              )}
            </li>
          ))}
        </ul>
      )}
    </Dialog>
  );
}
