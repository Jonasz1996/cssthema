import { useState } from "react";
import { Dialog, Input } from "@/components/ui";
import { useI18n } from "@/lib/i18n";
import { filterSelectors, type SelectorPlace } from "../lib/selector-list";

const MAX_SHOWN = 200;

/** "Naar selector…" (R15-4): typ om te filteren, Enter of klik springt naar de regel. */
export function GoToSelectorDialog({
  places,
  onClose,
  onPick,
}: {
  places: SelectorPlace[] | null;
  onClose: () => void;
  onPick: (place: SelectorPlace) => void;
}) {
  const { t, tc } = useI18n();
  const [query, setQuery] = useState("");
  const shown = places ? filterSelectors(places, query) : [];
  const close = () => {
    setQuery("");
    onClose();
  };
  const pick = (place: SelectorPlace) => {
    setQuery("");
    onPick(place);
  };
  return (
    <Dialog
      open={places !== null}
      onClose={close}
      title={t("editor.goToSelector")}
      description={tc("editor.goToSelectorHint", places?.length ?? 0)}
    >
      <Input
        autoFocus
        value={query}
        aria-label={t("editor.goToSelectorFilter")}
        placeholder={t("editor.goToSelectorFilter")}
        onChange={(event) => setQuery(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && shown[0]) {
            event.preventDefault();
            pick(shown[0]);
          }
        }}
      />
      {shown.length === 0 ? (
        <p className="mt-3 mb-0 text-[13px] text-white/70">{t("editor.goToSelectorNone")}</p>
      ) : (
        <ul className="m-0 mt-3 flex max-h-[55vh] list-none flex-col gap-1 overflow-y-auto p-0">
          {shown.slice(0, MAX_SHOWN).map((place) => (
            <li key={`${place.line}:${place.column}`}>
              <button
                type="button"
                className="flex w-full cursor-pointer items-baseline gap-2 rounded border-0 bg-transparent px-2 py-1 text-left text-[13px] hover:bg-white/8 focus-visible:outline-2 focus-visible:outline-white"
                onClick={() => pick(place)}
              >
                <code className="min-w-0 flex-1 font-mono text-[12px] break-all">
                  {place.selector}
                </code>
                <span className="text-[12px] text-white/60">
                  {t("editor.duplicatesLine", { line: place.line })}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </Dialog>
  );
}
