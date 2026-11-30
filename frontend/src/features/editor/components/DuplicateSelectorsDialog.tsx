import { Dialog } from "@/components/ui";
import { useI18n } from "@/lib/i18n";
import type { DuplicateSelector } from "../lib/duplicate-selectors";

/** "Dubbele selectors" (R12-3): elke dubbele selector met knoppen naar elke plek. */
export function DuplicateSelectorsDialog({
  duplicates,
  onClose,
  onPick,
}: {
  duplicates: DuplicateSelector[] | null;
  onClose: () => void;
  onPick: (place: { line: number; column: number }) => void;
}) {
  const { t, tc } = useI18n();
  return (
    <Dialog
      open={duplicates !== null}
      onClose={onClose}
      title={t("editor.duplicatesTitle")}
      description={tc("editor.duplicatesHint", duplicates?.length ?? 0)}
    >
      {duplicates && duplicates.length === 0 ? (
        <p className="m-0 text-[13px] text-white/70">{t("editor.duplicatesNone")}</p>
      ) : (
        <ul className="m-0 flex max-h-[60vh] list-none flex-col gap-2 overflow-y-auto p-0">
          {duplicates?.map((entry) => (
            <li key={`${entry.context}|${entry.selector}`} className="text-[13px]">
              <code className="font-mono text-[12px] break-all">{entry.selector}</code>
              {entry.context && <span className="ml-2 text-white/60">{entry.context}</span>}
              <span className="mt-1 flex flex-wrap gap-1">
                {entry.places.map((place) => (
                  <button
                    key={`${place.line}:${place.column}`}
                    type="button"
                    className="rounded border border-white/20 px-2 py-0.5 text-[12px] hover:bg-white/8"
                    onClick={() => onPick(place)}
                  >
                    {t("editor.duplicatesLine", { line: place.line })}
                  </button>
                ))}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Dialog>
  );
}
