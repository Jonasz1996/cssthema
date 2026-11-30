import { type ReactNode, useId, useMemo, useRef, useState } from "react";
import { Dialog, Input } from "@/components/ui";
import { cn } from "@/lib/utils";
import { matchesQuery } from "../lib/command-filter";

export interface PaletteItem {
  id: string;
  label: string;
  /** Kleine tekst rechts of eronder (bv. de sneltoets of de slug). */
  hint?: ReactNode;
  /** Extra zoekwoorden die niet getoond worden. */
  keywords?: string;
  disabled?: boolean;
  run: () => void;
}

export interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  title: string;
  placeholder: string;
  items: readonly PaletteItem[];
  /** Zelf filteren op label en zoekwoorden (standaard), of de lijst komt al gefilterd binnen. */
  filter?: boolean;
  /** Bij elke toets (bv. om op de server te zoeken). */
  onQuery?: (query: string) => void;
  empty: string;
  /** Laden van de lijst (bv. zoeken op de server). */
  busy?: boolean;
}

/**
 * Ctrl+K-commandopalet en Ctrl+P snel openen (D8): een zoekveld met een lijst, pijltjes om te
 * kiezen, Enter om uit te voeren. De dialoog sluit vóór het commando loopt, zodat een commando
 * zelf weer een dialoog kan openen.
 */
export function CommandPalette(props: CommandPaletteProps) {
  if (!props.open) return null;
  return <PalettePanel {...props} />;
}

function PalettePanel({
  onClose,
  title,
  placeholder,
  items,
  filter = true,
  onQuery,
  empty,
  busy,
}: CommandPaletteProps) {
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);
  const listId = useId();
  const shown = useMemo(
    () => (filter ? items.filter((item) => matchesQuery(query, item.label, item.keywords)) : items),
    [filter, items, query],
  );
  const current = Math.min(active, Math.max(0, shown.length - 1));

  const run = (item: PaletteItem | undefined) => {
    if (!item || item.disabled) return;
    onClose();
    item.run();
  };

  return (
    <Dialog open onClose={onClose} size="sm" title={title} initialFocus={inputRef}>
      <div className="flex flex-col gap-2" data-command-palette="">
        <Input
          ref={inputRef}
          value={query}
          placeholder={placeholder}
          autoComplete="off"
          spellCheck={false}
          role="combobox"
          aria-expanded
          aria-controls={listId}
          aria-activedescendant={shown[current] ? `${listId}-${current}` : undefined}
          aria-busy={busy || undefined}
          onChange={(event) => {
            setQuery(event.target.value);
            setActive(0);
            onQuery?.(event.target.value);
          }}
          onKeyDown={(event) => {
            if (event.key === "ArrowDown") {
              event.preventDefault();
              setActive((current + 1) % Math.max(1, shown.length));
            } else if (event.key === "ArrowUp") {
              event.preventDefault();
              setActive((current - 1 + shown.length) % Math.max(1, shown.length));
            } else if (event.key === "Enter") {
              event.preventDefault();
              run(shown[current]);
            }
          }}
        />
        <ul
          id={listId}
          role="listbox"
          aria-label={title}
          className="m-0 max-h-[50vh] list-none overflow-auto p-0"
        >
          {shown.map((item, index) => (
            <li
              key={item.id}
              id={`${listId}-${index}`}
              role="option"
              aria-selected={index === current}
              aria-disabled={item.disabled || undefined}
              className={cn(
                "flex cursor-pointer items-baseline justify-between gap-3 rounded px-2 py-1.5 text-[13px]",
                index === current ? "bg-white/10 text-heading" : "text-fg",
                item.disabled && "cursor-default opacity-50",
              )}
              onMouseEnter={() => setActive(index)}
              onClick={() => run(item)}
            >
              <span className="[overflow-wrap:anywhere]">{item.label}</span>
              {item.hint && (
                <span className="shrink-0 font-mono text-[11px] text-dim">{item.hint}</span>
              )}
            </li>
          ))}
        </ul>
        {!shown.length && <p className="m-0 text-[12.5px] text-dim">{busy ? "…" : empty}</p>}
      </div>
    </Dialog>
  );
}
